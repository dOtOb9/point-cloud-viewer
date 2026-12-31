import { describe, expect, it } from "vitest";
import { NODE_POINT_STRIDE } from "../datasource/api/node-format";
import { arrangePointsInCells, CELLS_PER_AXIS, pointsShownAtShare, RANK_LEVELS } from "./point-cells";
import pointsWgsl from "./shaders/points.wgsl?raw";

const ORIGIN = [1000, 2000, 30] as const;
const WORDS_PER_POINT = NODE_POINT_STRIDE / 4;
const CLASSIFICATION = 7;

function rowByRowPlane(side: number): Uint8Array {
  const words = new Uint32Array(side * side * WORDS_PER_POINT);
  const floats = new Float32Array(words.buffer);
  for (let point = 0; point < side * side; point++) {
    const at = point * WORDS_PER_POINT;
    floats[at] = (point % side) / side;
    floats[at + 1] = Math.floor(point / side) / side;
    words[at + 3] = point;
    words[at + 4] = (CLASSIFICATION << 16) | (point % 65536);
  }
  return new Uint8Array(words.buffer);
}

describe("arrangePointsInCells", () => {
  it("keeps every point once with its attributes", () => {
    const { words } = arrangePointsInCells(rowByRowPlane(100), ORIGIN);
    const ids = new Set<number>();
    for (let point = 0; point < 10_000; point++) {
      const id = words[point * WORDS_PER_POINT + 3];
      ids.add(id);
      expect(words[point * WORDS_PER_POINT + 4] & 0xffffff).toBe((CLASSIFICATION << 16) | (id % 65536));
    }
    expect(ids.size).toBe(10_000);
  });

  it("splits the node into cells that follow each other and hold their points", () => {
    const { words, cells } = arrangePointsInCells(rowByRowPlane(100), ORIGIN);
    const floats = new Float32Array(words.buffer);
    expect(cells).toHaveLength(CELLS_PER_AXIS ** 2);
    let next = 0;
    for (const { firstPoint, pointCount, boundsMin, boundsMax } of cells) {
      expect(firstPoint).toBe(next);
      next += pointCount;
      for (let point = firstPoint; point < next; point++) {
        for (const axis of [0, 1, 2]) {
          const position = ORIGIN[axis] + floats[point * WORDS_PER_POINT + axis];
          expect(position).toBeGreaterThanOrEqual(boundsMin[axis] - 1e-3);
          expect(position).toBeLessThanOrEqual(boundsMax[axis] + 1e-3);
        }
      }
    }
    expect(next).toBe(10_000);
  });

  it("spreads the first tenth of a cell over the whole cell", () => {
    const { words, cells } = arrangePointsInCells(rowByRowPlane(200), ORIGIN);
    const floats = new Float32Array(words.buffer);
    for (const { firstPoint, pointCount, boundsMin, boundsMax } of cells) {
      const visited = new Set<number>();
      for (let point = firstPoint; point < firstPoint + pointCount / 10; point++) {
        const along = (axis: number) => {
          const position = ORIGIN[axis] + floats[point * WORDS_PER_POINT + axis];
          return Math.min(4, Math.floor(((position - boundsMin[axis]) / (boundsMax[axis] - boundsMin[axis])) * 5));
        };
        visited.add(along(0) * 5 + along(1));
      }
      expect(visited.size).toBe(25);
    }
  });

  it.each([0, 1, 2, 3])("handles a node of %i points", (pointCount) => {
    const bytes = rowByRowPlane(2).slice(0, pointCount * NODE_POINT_STRIDE);
    const { words, cells } = arrangePointsInCells(bytes, ORIGIN);
    expect(words).toHaveLength(pointCount * WORDS_PER_POINT);
    expect(cells.reduce((sum, cell) => sum + cell.pointCount, 0)).toBe(pointCount);
  });

  it("handles points that all share one position", () => {
    const { cells } = arrangePointsInCells(new Uint8Array(500 * NODE_POINT_STRIDE), ORIGIN);
    expect(cells.map((cell) => cell.pointCount)).toEqual([500]);
  });
});

describe("the area covered by the points", () => {
  function areaOf(points: readonly (readonly [number, number, number])[]): number {
    const floats = new Float32Array(points.length * WORDS_PER_POINT);
    points.forEach((position, point) => floats.set(position, point * WORDS_PER_POINT));
    return arrangePointsInCells(new Uint8Array(floats.buffer), ORIGIN).occupiedArea;
  }

  const GRID = Array.from({ length: 100 * 100 }, (_, i) => [(i % 100) / 10, Math.floor(i / 100) / 10] as const);

  it("is the whole square for a full plane, standing or lying", () => {
    expect(areaOf(GRID.map(([a, b]) => [a, b, 0]))).toBeCloseTo(9.9 ** 2);
    expect(areaOf(GRID.map(([a, b]) => [a, 0, b]))).toBeCloseTo(9.9 ** 2);
    expect(areaOf(GRID.map(([a, b]) => [0, a, b]))).toBeCloseTo(9.9 ** 2);
  });

  it("does not shrink when the same square holds only a few points", () => {
    const fewPoints = GRID.filter(([a, b]) => Number.isInteger(a) && Number.isInteger(b)).map(([a, b]) => [a, b, 0] as const);
    expect(fewPoints).toHaveLength(100);
    expect(areaOf(fewPoints)).toBeCloseTo(9 ** 2);
  });

  it("is about half for a plane that fills half of the square", () => {
    const half = areaOf(GRID.filter(([a]) => a < 5).map(([a, b]) => [a, b, 0]));
    expect(half / 9.9 ** 2).toBeGreaterThan(0.45);
    expect(half / 9.9 ** 2).toBeLessThan(0.55);
  });
});

describe("pointsShownAtShare", () => {
  it.each([1, 7, 255, 256, 257, 6250])("counts exactly the points whose rank the shader shows, for a cell of %i", (count) => {
    const inOneCell = new Uint8Array(count * NODE_POINT_STRIDE);
    const { words } = arrangePointsInCells(inOneCell, ORIGIN);
    for (const share of [-1, 0, 0.001, 0.1, 0.5, 0.77, 0.999, 1, 3]) {
      const shown = pointsShownAtShare(count, share);
      for (let point = 0; point < count; point++) {
        const rank = words[point * WORDS_PER_POINT + 4] >>> 24;
        const shaderShows = rank + 1 <= share * RANK_LEVELS;
        expect(shaderShows).toBe(point < shown);
      }
    }
  });

  it("points.wgsl compares the rank in the same way", () => {
    expect(pointsWgsl).toContain(`const RANK_LEVELS = ${RANK_LEVELS}.0;`);
    expect(pointsWgsl).toContain("return f32(rank + 1u) <= share * RANK_LEVELS;");
    expect(pointsWgsl).toContain("let share = u.shareAtUnitDepth / (depth * depth) - u.shareCoveredByAncestors;");
  });
});
