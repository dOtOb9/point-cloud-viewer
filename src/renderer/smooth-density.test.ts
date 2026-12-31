import { describe, expect, it } from "vitest";
import { NODE_POINT_STRIDE } from "../datasource/api/node-format";
import { frustumPlanes } from "./frustum";
import { lookAt, multiply, perspective, transformPoint } from "./mat4";
import type { CachedNode } from "./node-cache";
import { selectNodesForFrame, type LayerHierarchyNode } from "./node-selection";
import { arrangePointsInCells, RANK_LEVELS } from "./point-cells";

const WIDTH = 800;
const HEIGHT = 600;
const PLANE_SIZE = 64;
const DEEPEST = 3;
const POINTS_PER_SIDE = 100;
const WORDS_PER_POINT = NODE_POINT_STRIDE / 4;
const PATCH_SIZE = 4;
const PATCH_SIZE_FOR_FEW_POINTS = 8;
const GROUND_HEIGHT = 3;

interface LoadedNode {
  info: LayerHierarchyNode;
  cached: CachedNode;
  positions: Float32Array;
  words: Uint32Array;
}

type Position = [number, number, number];

function loadedNode(key: string, size: number, points: readonly Position[]): LoadedNode {
  const [, x, y, z] = key.split("-").map(Number);
  const origin: Position = [x * size, y * size, z * size];
  const source = new Float32Array(points.length * WORDS_PER_POINT);
  points.forEach((point, index) => source.set(point.map((value, axis) => value - origin[axis]), index * WORDS_PER_POINT));
  const { words, cells, occupiedArea } = arrangePointsInCells(new Uint8Array(source.buffer), origin);
  const info: LayerHierarchyNode = { key, pointCount: points.length, boundsMin: origin, boundsMax: [origin[0] + size, origin[1] + size, origin[2] + size] };
  const cached = { key, origin, pointCount: points.length, cells, occupiedArea, firstDrawnAtMs: null } as unknown as CachedNode;
  return { info, cached, positions: new Float32Array(words.buffer), words };
}

function treeOfPlane(slope: number): Map<string, LoadedNode> {
  const nodes = new Map<string, LoadedNode>();
  for (let depth = 0; depth <= DEEPEST; depth++) {
    const size = PLANE_SIZE / 2 ** depth;
    const pointsByKey = new Map<string, Position[]>();
    const step = size / POINTS_PER_SIDE;
    for (let x = step / 2; x < PLANE_SIZE; x += step) {
      for (let y = step / 2; y < PLANE_SIZE; y += step) {
        const point: Position = [x, y, GROUND_HEIGHT + slope * x];
        const key = [depth, ...point.map((value) => Math.floor(value / size))].join("-");
        const points = pointsByKey.get(key);
        if (points) points.push(point);
        else pointsByKey.set(key, [point]);
      }
    }
    for (const [key, points] of pointsByKey) nodes.set(key, loadedNode(key, size, points));
  }
  return nodes;
}

const VIEW_PROJ = multiply(
  perspective(Math.PI / 3, WIDTH / HEIGHT, 0.1, 1000),
  lookAt([32, -20, 40], [32, 32, 0], [0, 0, 1]),
);

interface PlanePoint {
  x: number;
  y: number;
  depth: number;
  inView: boolean;
  sentToGpu: boolean;
  passesShader: boolean;
}

function drawPlane(tree: Map<string, LoadedNode>, pointBudget: number, visit: (point: PlanePoint) => void): void {
  const cachedNode = (key: string) => tree.get(key)?.cached;
  const { toDraw, portions } = selectNodesForFrame(
    [...tree.values()].map((node) => node.info),
    frustumPlanes(VIEW_PROJ),
    VIEW_PROJ,
    WIDTH,
    HEIGHT,
    pointBudget,
    1e9,
    { get: cachedNode, peek: cachedNode },
  );
  for (const { key, origin, pointCount } of toDraw) {
    const { positions, words } = tree.get(key)!;
    const { runs, shareAtUnitDepth, shareCoveredByAncestors } = portions.get(key)!;
    const sent = new Uint8Array(pointCount);
    for (const run of runs) sent.fill(1, run.firstPoint, run.firstPoint + run.pointCount);
    for (let point = 0; point < pointCount; point++) {
      const at = point * WORDS_PER_POINT;
      const position: Position = [positions[at] + origin[0], positions[at + 1] + origin[1], positions[at + 2] + origin[2]];
      const depth = transformPoint(VIEW_PROJ, position)[3];
      const share = shareAtUnitDepth / depth ** 2 - shareCoveredByAncestors;
      const passesShader = (words[at + 4] >>> 24) + 1 <= share * RANK_LEVELS;
      visit({ x: position[0], y: position[1], depth, inView: isInView(position), sentToGpu: sent[point] === 1, passesShader });
    }
  }
}

function isInView(position: Position): boolean {
  const [x, y, , w] = transformPoint(VIEW_PROJ, position);
  return w > 0 && Math.abs(x) < w && Math.abs(y) < w;
}

function screenDensityPerPatch(slope: number, pointBudget: number, patchSize: number): number[] {
  const patchesPerSide = PLANE_SIZE / patchSize;
  const shown = new Float64Array(patchesPerSide ** 2);
  drawPlane(treeOfPlane(slope), pointBudget, ({ x, y, depth, sentToGpu, passesShader }) => {
    if (sentToGpu && passesShader) shown[Math.floor(x / patchSize) * patchesPerSide + Math.floor(y / patchSize)] += depth ** 2;
  });
  const isWhollyInView = (patchX: number, patchY: number): boolean =>
    [0, patchSize].every((dx) => [0, patchSize].every((dy) => isInView([patchX * patchSize + dx, patchY * patchSize + dy, GROUND_HEIGHT + slope * (patchX * patchSize + dx)])));
  return [...shown].filter((_, patch) => isWhollyInView(Math.floor(patch / patchesPerSide), patch % patchesPerSide));
}

describe("point density across node borders", () => {
  it.each([0, 0.1, 0.3, 1].flatMap((slope) => [
      { slope, pointBudget: 30_000, patchSize: PATCH_SIZE_FOR_FEW_POINTS },
      { slope, pointBudget: 80_000, patchSize: PATCH_SIZE },
      { slope, pointBudget: 150_000, patchSize: PATCH_SIZE },
    ]))(
    "is the same everywhere on the screen for a plane with slope $slope and a budget of $pointBudget",
    ({ slope, pointBudget, patchSize }) => {
      const densities = screenDensityPerPatch(slope, pointBudget, patchSize);
      expect(densities.length).toBeGreaterThanOrEqual(25);
      const mean = densities.reduce((sum, density) => sum + density, 0) / densities.length;
      expect(Math.min(...densities)).toBeGreaterThan(mean * 0.75);
      expect(Math.max(...densities)).toBeLessThan(mean * 1.25);
    },
  );

  it("sends the GPU every point in view that the shader would show", () => {
    let missed = 0;
    drawPlane(treeOfPlane(0.3), 80_000, ({ inView, sentToGpu, passesShader }) => {
      if (inView && passesShader && !sentToGpu) missed++;
    });
    expect(missed).toBe(0);
  });
});
