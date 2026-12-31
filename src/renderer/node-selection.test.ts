import { describe, expect, it } from "vitest";
import { frustumPlanes } from "./frustum";
import { lookAt, multiply, perspective, type Mat4 } from "./mat4";
import { selectNodesForFrame, type NodeSelectionCache, type NodeSelectionResult } from "./node-selection";
import type { HierarchyNodeInfo } from "../datasource/api/DataSource";
import type { CachedNode } from "./node-cache";
import type { PointCell } from "./point-cells";

const CANVAS_WIDTH = 800;
const CANVAS_HEIGHT = 600;
const PLENTY = 1_000_000;

function testViewProj(): Mat4 {
  const proj = perspective(Math.PI / 3, CANVAS_WIDTH / CANVAS_HEIGHT, 0.1, 1000);
  return multiply(proj, lookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]));
}

function box(key: string, pointCount: number, center: readonly [number, number, number], size = 1): HierarchyNodeInfo {
  const half = size / 2;
  return {
    key,
    pointCount,
    boundsMin: [center[0] - half, center[1] - half, center[2] - half],
    boundsMax: [center[0] + half, center[1] + half, center[2] + half],
  };
}

function cachedNodeOf({ key, pointCount, boundsMin, boundsMax }: HierarchyNodeInfo): CachedNode {
  return {
    key,
    origin: [0, 0, 0],
    pointCount,
    cells: [{ firstPoint: 0, pointCount, boundsMin: [...boundsMin], boundsMax: [...boundsMax] }],
    occupiedArea: (boundsMax[0] - boundsMin[0]) * (boundsMax[1] - boundsMin[1]),
    pointBuffer: {} as GPUBuffer,
    uniformBuffer: {} as GPUBuffer,
    bindGroup: {} as GPUBindGroup,
    firstDrawnAtMs: null,
  };
}

function cacheOf(nodes: readonly HierarchyNodeInfo[]): NodeSelectionCache {
  const byKey = new Map(nodes.map((node) => [node.key, cachedNodeOf(node)]));
  return { get: (key) => byKey.get(key), peek: (key) => byKey.get(key) };
}

interface Limits {
  pointBudget?: number;
  loadBudget?: number;
  cached?: readonly HierarchyNodeInfo[];
  centerStrength?: number;
}

function select(hierarchy: readonly HierarchyNodeInfo[], limits: Limits = {}): NodeSelectionResult {
  const viewProj = testViewProj();
  const { pointBudget = PLENTY, loadBudget = PLENTY, cached = [], centerStrength = 0 } = limits;
  return selectNodesForFrame(
    hierarchy,
    frustumPlanes(viewProj),
    viewProj,
    CANVAS_WIDTH,
    CANVAS_HEIGHT,
    pointBudget,
    loadBudget,
    cacheOf(cached),
    centerStrength,
  );
}

function drawnPoints(result: NodeSelectionResult): number {
  return [...result.portions.values()].reduce((sum, portion) => sum + portion.drawnPoints, 0);
}

function wantedByPriority(result: NodeSelectionResult): string[] {
  return [...result.wanted].sort((a, b) => b.priority - a.priority).map((node) => node.key);
}

const COARSE = box("0-0-0-0", 1000, [0, 0, 0], 4);
const FINE = [
  box("1-0-0-0", 1000, [-1, -1, -1], 2),
  box("1-1-0-0", 1000, [1, -1, -1], 2),
  box("1-0-1-0", 1000, [-1, 1, -1], 2),
  box("1-1-1-0", 1000, [1, 1, -1], 2),
];
const TREE = [COARSE, ...FINE];

describe("which nodes are drawn and which are requested", () => {
  it("leaves out nodes outside the view", () => {
    const result = select([box("inside", 1000, [0, 0, 0]), box("outside", 1000, [100_000, 0, 0])]);
    expect(result.wanted.map((node) => node.key)).toEqual(["inside"]);
  });

  it("draws loaded nodes and requests the missing ones", () => {
    const loaded = box("loaded", 100, [0, 0, 0]);
    const result = select([loaded, box("missing", 100, [1, 0, 1])], { cached: [loaded] });
    expect(result.toDraw.map((node) => node.key)).toEqual(["loaded"]);
    expect(result.wanted.map((node) => node.key)).toEqual(["missing"]);
  });

  it("does not request a node without points, but looks at its children", () => {
    const empty = { ...COARSE, pointCount: 0 };
    expect(select([empty, FINE[0]]).wanted.map((node) => node.key)).toEqual([FINE[0].key]);
  });
});

describe("the point budget", () => {
  it("draws every point when the budget has room", () => {
    expect(drawnPoints(select(TREE, { cached: TREE }))).toBe(5000);
  });

  it.each([1, 700, 1000, 1500, 3000, 4999])("never draws more than %i points", (pointBudget) => {
    const drawn = drawnPoints(select(TREE, { pointBudget, cached: TREE }));
    expect(drawn).toBeLessThanOrEqual(pointBudget);
  });

  it("uses most of the budget", () => {
    expect(drawnPoints(select(TREE, { pointBudget: 3000, cached: TREE }))).toBeGreaterThan(2900);
  });

  it("thins all fine nodes at the same depth alike instead of dropping some of them", () => {
    const { portions } = select(TREE, { pointBudget: 3000, cached: TREE });
    expect(portions.get(COARSE.key)?.drawnPoints).toBe(1000);
    const fine = FINE.map((node) => portions.get(node.key)?.drawnPoints ?? 0);
    expect(Math.min(...fine)).toBeGreaterThan(400);
    expect(Math.max(...fine)).toBe(Math.min(...fine));
  });
});

describe("how densely nodes are drawn", () => {
  it("counts nodes that are not loaded yet, so the picture does not thin out when they arrive", () => {
    const loaded = box("loaded", 1000, [-1, 0, 0]);
    const result = select([loaded, box("missing", 1000, [1, 0, 0])], { pointBudget: 1000, cached: [loaded] });
    expect(drawnPoints(result)).toBeLessThanOrEqual(500);
  });

  it("does not draw a fine node whose neighbours do not fit in the load budget", () => {
    const { toDraw } = select(TREE, { loadBudget: 2500, cached: TREE });
    expect(toDraw.map((node) => node.key)).toEqual([COARSE.key]);
  });

  it("leaves out the cells outside the view", () => {
    const inside = { firstPoint: 0, pointCount: 600, boundsMin: [-1, -1, -1], boundsMax: [1, 1, 1] } as PointCell;
    const outside = { firstPoint: 600, pointCount: 400, boundsMin: [500, -1, -1], boundsMax: [502, 1, 1] } as PointCell;
    const wide = box("wide", 1000, [0, 0, 0], 1004);
    const node = { ...cachedNodeOf(wide), cells: [inside, outside] };
    const viewProj = testViewProj();
    const cache = { get: () => node, peek: () => node };
    const { portions } = selectNodesForFrame([wide], frustumPlanes(viewProj), viewProj, CANVAS_WIDTH, CANVAS_HEIGHT, PLENTY, PLENTY, cache);
    expect(portions.get("wide")?.runs).toEqual([{ firstPoint: 0, pointCount: 600 }]);
  });

  it("treats a node around the camera as close, not as far as its part behind the camera", () => {
    const around = box("around", 1000, [0, 0, 10], 30);
    const { portions } = select([around], { pointBudget: 500, cached: [around] });
    expect(portions.get("around")?.shareAtUnitDepth).toBeLessThanOrEqual(0.5);
  });

  it("gives a node with points in half of its box the same density as a full one", () => {
    const full = box("full", 1000, [-2, 0, 0], 2);
    const half = box("half", 500, [2, 0, 0], 2);
    const halfLoaded = { ...cachedNodeOf(half), occupiedArea: 2 };
    const cached = new Map([["full", cachedNodeOf(full)], ["half", halfLoaded]]);
    const viewProj = testViewProj();
    const cache = { get: (key: string) => cached.get(key), peek: (key: string) => cached.get(key) };
    const { portions } = selectNodesForFrame([full, half], frustumPlanes(viewProj), viewProj, CANVAS_WIDTH, CANVAS_HEIGHT, 700, PLENTY, cache);
    expect(portions.get("half")?.shareAtUnitDepth).toBeCloseTo(portions.get("full")!.shareAtUnitDepth);
  });
});

describe("a node whose points cover more than one face of its box", () => {
  it("is not treated as sparser than a node covering one face", () => {
    const node = box("node", 1000, [0, 0, 0], 2);
    const shareWithArea = (occupiedArea: number) => {
      const loaded = { ...cachedNodeOf(node), occupiedArea };
      const viewProj = testViewProj();
      const cache = { get: () => loaded, peek: () => loaded };
      const { portions } = selectNodesForFrame([node], frustumPlanes(viewProj), viewProj, CANVAS_WIDTH, CANVAS_HEIGHT, PLENTY, PLENTY, cache);
      return portions.get("node")?.shareAtUnitDepth;
    };
    expect(shareWithArea(100)).toBe(shareWithArea(4));
  });
});

describe("the load budget", () => {
  it("requests a distant coarse node before a near fine one", () => {
    const farRoot = box("far", 1000, [0, 0, -30], 4);
    const wanted = select([COARSE, box("1-0-0-0", 1000, [-1, -1, 1], 2), farRoot], { loadBudget: 2000 }).wanted;
    expect(wanted.map((node) => node.key).sort()).toEqual([COARSE.key, "far"]);
  });

  it.each([10, 12, 20, 22, 24, 34, 36, 40])("requests a dense node around the camera that fits only in part, in a box of %i", (size) => {
    const root = box("0-0-0-0", 1000, [0, 0, 10], size);
    const dense = box("1-0-0-0", 1000, [0, 0, 10], size / 2);
    const { wanted } = select([root, dense], { pointBudget: 1020, cached: [root] });
    expect(wanted.map((node) => node.key)).toEqual([dense.key]);
  });

  it("does not request fine nodes when the point budget is spent on the coarse one", () => {
    expect(select(TREE, { pointBudget: 500 }).wanted.map((node) => node.key)).toEqual([COARSE.key]);
  });

  it.each([1000, 2500, 4000])("requests at most %i points in total, coarse nodes first", (loadBudget) => {
    const wanted = select(TREE, { loadBudget }).wanted.map((node) => node.key);
    expect(wanted.length * 1000).toBeLessThanOrEqual(loadBudget);
    expect(wanted).toContain(COARSE.key);
  });

  it("skips a root that alone exceeds the budget and still requests the others", () => {
    const wanted = select([box("huge", 9000, [0, 0, 0]), box("small", 10, [1, 0, 0])], { loadBudget: 1000 }).wanted;
    expect(wanted.map((node) => node.key)).toEqual(["small"]);
  });
});

describe("the order of requests", () => {
  const center = box("center", 100, [0, 0, 0]);
  const edge = box("edge", 100, [5, 0, 0]);

  it("puts the middle of the screen first when center priority is on", () => {
    expect(wantedByPriority(select([edge, center], { centerStrength: 4 }))).toEqual(["center", "edge"]);
  });

  it("treats the middle and the edge alike when center priority is off", () => {
    const priorities = select([edge, center]).wanted.map((node) => node.priority);
    expect(priorities[0]).toBe(priorities[1]);
  });

  it("puts a coarse node at the edge before a fine node in the middle", () => {
    const coarseAtEdge = box("edge", 100, [5, 0, 0]);
    const fineInMiddle = box("1-0-0-0", 1000, [0, 0, 0], 0.5);
    const order = wantedByPriority(select([box("0-0-0-0", 100, [0, 0, 0]), coarseAtEdge, fineInMiddle], { centerStrength: 1000 }));
    expect(order[order.length - 1]).toBe("1-0-0-0");
  });
});
