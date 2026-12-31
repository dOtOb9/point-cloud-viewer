import { describe, expect, it } from "vitest";
import { frustumPlanes } from "./frustum";
import { lookAt, multiply, perspective, type Mat4 } from "./mat4";
import type { CachedNode } from "./node-cache";
import {
  selectNodesForFrame,
  selectNodesForLayers,
  type LayerHierarchyNode,
  type NodeSelectionCache,
} from "./node-selection";

const W = 800;
const H = 600;
const STOP_AT_ROOTS_SPACING_PIXELS = 1e9;

function viewProj(): Mat4 {
  const proj = perspective(Math.PI / 3, W / H, 0.1, 1000);
  return multiply(proj, lookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]));
}

function box(key: string, pointCount: number, positionKey?: string): LayerHierarchyNode {
  return {
    key,
    pointCount,
    boundsMin: [-1, -1, -1],
    boundsMax: [1, 1, 1],
    ...(positionKey === undefined ? {} : { positionKey }),
  };
}

function cachedNode(key: string, pointCount: number): CachedNode {
  return {
    key,
    origin: [0, 0, 0],
    pointCount,
    cells: [{ firstPoint: 0, pointCount, boundsMin: [-1, -1, -1], boundsMax: [1, 1, 1] }],
    occupiedArea: 4,
    pointBuffer: {} as GPUBuffer,
    uniformBuffer: {} as GPUBuffer,
    bindGroup: {} as GPUBindGroup,
    firstDrawnAtMs: null,
  };
}

function cacheOf(keys: string[], pointCount = 100): NodeSelectionCache {
  const map = new Map(keys.map((k) => [k, cachedNode(k, pointCount)]));
  return { get: (key) => map.get(key), peek: (key) => map.get(key) };
}

const EMPTY_CACHE: NodeSelectionCache = { get: () => undefined, peek: () => undefined };

function selectedKeys(hierarchy: LayerHierarchyNode[], minSpacingPixels?: number, cache = EMPTY_CACHE): string[] {
  const vp = viewProj();
  const result = selectNodesForFrame(hierarchy, frustumPlanes(vp), vp, W, H, 1e9, 1e9, cache, 0, undefined, minSpacingPixels);
  return [...result.toDraw.map((n) => n.key), ...result.wanted.map((w) => w.key)];
}

describe("generation keys in the hierarchy tree (positionKey)", () => {
  it("keeps a generation-keyed child under its parent, so stopping at the roots does not select the child", () => {
    const hierarchy = [box("0-0-0-0@g2", 1000, "0-0-0-0"), box("1-0-0-0@g1", 1000, "1-0-0-0")];

    expect(selectedKeys(hierarchy, STOP_AT_ROOTS_SPACING_PIXELS)).toEqual(["0-0-0-0@g2"]);
  });

  it("would cut the child loose without positionKey (the shape the tree reads it for)", () => {
    const hierarchy = [box("0-0-0-0@g2", 1000), box("1-0-0-0@g1", 1000)];

    expect(selectedKeys(hierarchy, STOP_AT_ROOTS_SPACING_PIXELS).sort()).toEqual(["0-0-0-0@g2", "1-0-0-0@g1"]);
  });

  it("selects each node once when generation keys and plain keys are mixed", () => {
    const hierarchy = [
      box("0-0-0-0", 1000),
      box("1-0-0-0@g3", 500, "1-0-0-0"),
      box("1-1-0-0", 500),
      box("2-0-0-0@g1", 100, "2-0-0-0"),
      box("2-2-0-0", 100),
    ];

    const keys = selectedKeys(hierarchy, 0);

    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.sort()).toEqual(hierarchy.map((n) => n.key).sort());
  });

  it("hangs the children on the newer generation when the old and new generation of a position are both present", () => {
    const oldOutOfView = { ...box("1-0-0-0@g1", 500, "1-0-0-0"), boundsMin: [-1, -1, 50], boundsMax: [1, 1, 52] } as const;
    const newInView = box("1-0-0-0@g2", 500, "1-0-0-0");
    const hierarchy = [box("0-0-0-0", 1000), oldOutOfView, newInView, box("2-0-0-0", 100)];

    expect(selectedKeys(hierarchy, 0).sort()).toEqual(["0-0-0-0", "1-0-0-0@g2", "2-0-0-0"]);
  });

  it("drops the child with the generation it hangs on, so the child is not under the old generation", () => {
    const oldInView = box("1-0-0-0@g1", 500, "1-0-0-0");
    const newOutOfView = { ...box("1-0-0-0@g2", 500, "1-0-0-0"), boundsMin: [-1, -1, 50], boundsMax: [1, 1, 52] } as const;
    const hierarchy = [box("0-0-0-0", 1000), oldInView, newOutOfView, box("2-0-0-0", 100)];

    expect(selectedKeys(hierarchy, 0).sort()).toEqual(["0-0-0-0", "1-0-0-0@g1"]);
  });

  it("keeps the previous selection for a COPC hierarchy without positionKey", () => {
    const plain = [box("0-0-0-0", 1000), box("1-0-0-0", 500), box("1-1-1-1", 500), box("2-3-3-3", 100)];
    const withPositionKeys = plain.map((n) => ({ ...n, positionKey: n.key }));

    expect(selectedKeys(withPositionKeys, 0)).toEqual(selectedKeys(plain, 0));
    expect(selectedKeys(withPositionKeys, STOP_AT_ROOTS_SPACING_PIXELS)).toEqual(
      selectedKeys(plain, STOP_AT_ROOTS_SPACING_PIXELS),
    );
  });
});

describe("a flat hierarchy (ADR-0024, fragile point 1 (1))", () => {
  const CELLS_PER_SIDE = 16;

  function flatCells(): LayerHierarchyNode[] {
    const cells: LayerHierarchyNode[] = [];
    for (let ix = 0; ix < CELLS_PER_SIDE; ix++) {
      for (let iy = 0; iy < CELLS_PER_SIDE; iy++) {
        const x0 = -2 + (4 * ix) / CELLS_PER_SIDE;
        const y0 = -2 + (4 * iy) / CELLS_PER_SIDE;
        cells.push({
          key: `cell-${ix}-${iy}`,
          pointCount: 100,
          boundsMin: [x0, y0, -0.5],
          boundsMax: [x0 + 4 / CELLS_PER_SIDE, y0 + 4 / CELLS_PER_SIDE, 0.5],
        });
      }
    }
    return cells;
  }

  it("selects every one of the 16x16 cells as a root and puts the cached ones in toDraw", () => {
    const cells = flatCells();
    const vp = viewProj();

    const result = selectNodesForLayers(
      [{ keyPrefix: "7:", hierarchy: cells }],
      frustumPlanes(vp),
      vp,
      W,
      H,
      1e9,
      1e9,
      cacheOf(cells.map((c) => "7:" + c.key)),
    );

    expect(result.wanted).toEqual([]);
    expect(result.toDraw.map((n) => n.key).sort()).toEqual(cells.map((c) => "7:" + c.key).sort());
  });

  it("selects every cell even when refinement would stop at the roots", () => {
    const cells = flatCells();

    expect(selectedKeys(cells, STOP_AT_ROOTS_SPACING_PIXELS)).toHaveLength(CELLS_PER_SIDE * CELLS_PER_SIDE);
  });

  it("also treats flat cells with generation keys and non d-x-y-z position keys as roots", () => {
    const cells = flatCells().map((c, i) => ({ ...c, key: `${c.key}@g${i % 3}`, positionKey: c.key }));

    expect(selectedKeys(cells, STOP_AT_ROOTS_SPACING_PIXELS)).toHaveLength(CELLS_PER_SIDE * CELLS_PER_SIDE);
  });
});
