import { describe, expect, it } from "vitest";
import { NODE_POINT_STRIDE } from "../datasource/node-format";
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

interface LoadedNode {
  info: LayerHierarchyNode;
  cached: CachedNode;
  positions: Float32Array;
  ranks: Uint32Array;
}

function flatNode(depth: number, x: number, y: number): LoadedNode {
  const size = PLANE_SIZE / 2 ** depth;
  const origin: [number, number, number] = [x * size, y * size, 0];
  const pointCount = POINTS_PER_SIDE ** 2;
  const source = new Float32Array(pointCount * WORDS_PER_POINT);
  for (let point = 0; point < pointCount; point++) {
    source[point * WORDS_PER_POINT] = (((point % POINTS_PER_SIDE) + 0.5) / POINTS_PER_SIDE) * size;
    source[point * WORDS_PER_POINT + 1] = ((Math.floor(point / POINTS_PER_SIDE) + 0.5) / POINTS_PER_SIDE) * size;
  }
  const { words, cells } = arrangePointsInCells(new Uint8Array(source.buffer), origin);
  const key = `${depth}-${x}-${y}-0`;
  const info = { key, pointCount, boundsMin: origin, boundsMax: [origin[0] + size, origin[1] + size, size] } as LayerHierarchyNode;
  const cached = { key, origin, pointCount, cells, firstDrawnAtMs: null } as unknown as CachedNode;
  return { info, cached, positions: new Float32Array(words.buffer), ranks: words };
}

function flatTree(): LoadedNode[] {
  const nodes: LoadedNode[] = [];
  for (let depth = 0; depth <= DEEPEST; depth++) {
    for (let x = 0; x < 2 ** depth; x++) for (let y = 0; y < 2 ** depth; y++) nodes.push(flatNode(depth, x, y));
  }
  return nodes;
}

const TREE = flatTree();
const BY_KEY = new Map(TREE.map((node) => [node.info.key, node]));
const VIEW_PROJ = multiply(
  perspective(Math.PI / 3, WIDTH / HEIGHT, 0.1, 1000),
  lookAt([32, -20, 40], [32, 32, 0], [0, 0, 1]),
);

function screenDensityPerPatch(pointBudget: number): number[] {
  const cache = { get: (key: string) => BY_KEY.get(key)?.cached };
  const { toDraw, portions } = selectNodesForFrame(
    TREE.map((node) => node.info),
    frustumPlanes(VIEW_PROJ),
    VIEW_PROJ,
    WIDTH,
    HEIGHT,
    pointBudget,
    1e9,
    cache,
  );
  const patchesPerSide = PLANE_SIZE / PATCH_SIZE;
  const shown = new Float64Array(patchesPerSide ** 2);
  for (const { key } of toDraw) {
    const { cached, positions, ranks } = BY_KEY.get(key)!;
    const { runs, shareAtUnitDepth, shareCoveredByAncestors } = portions.get(key)!;
    for (const { firstPoint, pointCount } of runs) {
      for (let point = firstPoint; point < firstPoint + pointCount; point++) {
        const at = point * WORDS_PER_POINT;
        const x = positions[at] + cached.origin[0];
        const y = positions[at + 1] + cached.origin[1];
        const depth = transformPoint(VIEW_PROJ, [x, y, 0])[3];
        const share = shareAtUnitDepth / depth ** 2 - shareCoveredByAncestors;
        if ((ranks[at + 4] >>> 24) + 1 > share * RANK_LEVELS) continue;
        shown[Math.floor(x / PATCH_SIZE) * patchesPerSide + Math.floor(y / PATCH_SIZE)] += depth ** 2;
      }
    }
  }
  return [...shown].filter((_, patch) => isWhollyInView(Math.floor(patch / patchesPerSide), patch % patchesPerSide));
}

function isWhollyInView(patchX: number, patchY: number): boolean {
  return [0, 1].every((dx) =>
    [0, 1].every((dy) => {
      const [x, y, , w] = transformPoint(VIEW_PROJ, [(patchX + dx) * PATCH_SIZE, (patchY + dy) * PATCH_SIZE, 0]);
      return w > 0 && Math.abs(x) < w && Math.abs(y) < w;
    }),
  );
}

describe("point density across node borders", () => {
  it.each([30_000, 80_000, 150_000])("is the same everywhere on the screen for a flat plane with a budget of %i", (pointBudget) => {
    const densities = screenDensityPerPatch(pointBudget);
    expect(densities.length).toBeGreaterThan(50);
    const mean = densities.reduce((sum, density) => sum + density, 0) / densities.length;
    expect(Math.min(...densities)).toBeGreaterThan(mean * 0.75);
    expect(Math.max(...densities)).toBeLessThan(mean * 1.25);
  });
});
