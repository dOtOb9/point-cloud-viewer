import { describe, expect, it } from "vitest";
import { frustumPlanes } from "./frustum";
import { layerNodesOf, replaceLayerNodes, stillCached, storeLoadedNode, type LayerNodes } from "./layer-nodes";
import { lookAt, multiply, perspective } from "./mat4";
import { NodeCache, type CachedNode } from "./node-cache";
import { selectNodesForLayers, type LayerHierarchyNode } from "./node-selection";

const PREFIX = "3:";
const W = 800;
const H = 600;

interface FakeBuffer {
  destroyed: boolean;
  destroy(): void;
}

function fakeBuffer(): FakeBuffer {
  return {
    destroyed: false,
    destroy() {
      this.destroyed = true;
    },
  };
}

function cachedNode(nodeKey: string, pointCount = 100): CachedNode {
  return {
    key: PREFIX + nodeKey,
    origin: [0, 0, 0],
    pointCount,
    cells: [{ firstPoint: 0, pointCount, boundsMin: [-1, -1, -1], boundsMax: [1, 1, 1] }],
    occupiedArea: 4,
    pointBuffer: fakeBuffer() as unknown as GPUBuffer,
    uniformBuffer: fakeBuffer() as unknown as GPUBuffer,
    bindGroup: {} as GPUBindGroup,
    firstDrawnAtMs: null,
  };
}

function isDestroyed(node: CachedNode): boolean {
  return (node.pointBuffer as unknown as FakeBuffer).destroyed;
}

function cell(key: string, positionKey?: string, min = -1, max = 1, pointCount = 100): LayerHierarchyNode {
  return {
    key,
    pointCount,
    boundsMin: [min, min, min],
    boundsMax: [max, max, max],
    ...(positionKey === undefined ? {} : { positionKey }),
  };
}

function layerOf(hierarchy: LayerHierarchyNode[]): LayerNodes {
  return { keyPrefix: PREFIX, ...layerNodesOf(hierarchy) };
}

class RecordingLoader {
  readonly cancelled: string[] = [];
  cancel(key: string): void {
    this.cancelled.push(key);
  }
}

function load(layer: LayerNodes, cache: NodeCache, nodeKey: string): CachedNode | null {
  return storeLoadedNode(layer, nodeKey, cache, () => cachedNode(nodeKey));
}

function loadLikeTheLoader(layer: LayerNodes, cache: NodeCache, nodeKey: string): void {
  if (!cache.has(PREFIX + nodeKey)) load(layer, cache, nodeKey);
}

function select(layer: LayerNodes, cache: NodeCache, minSpacingPixels = 0) {
  const proj = perspective(Math.PI / 3, W / H, 0.1, 1000);
  const vp = multiply(proj, lookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]));
  const result = selectNodesForLayers(
    [{ keyPrefix: layer.keyPrefix, hierarchy: layer.hierarchy }],
    frustumPlanes(vp),
    vp,
    W,
    H,
    1e9,
    1e9,
    cache,
    0,
    undefined,
    minSpacingPixels,
  );
  return { drawn: result.toDraw.map((n) => n.key), wanted: result.wanted.map((w) => w.key) };
}

function keysOf(layer: LayerNodes): string[] {
  return layer.hierarchy.map((n) => n.key).sort();
}

describe("replaceLayerNodes: the hierarchy and its index (AC-1)", () => {
  it("swaps the hierarchy, the key index and the scene bounds for the new ones", () => {
    const layer = layerOf([cell("a", undefined, -1, 1)]);
    const cache = new NodeCache(1e9);

    replaceLayerNodes(layer, [cell("b", undefined, -5, 5), cell("c", undefined, 0, 9)], [], cache, null);

    expect(keysOf(layer)).toEqual(["b", "c"]);
    expect([...layer.hierarchyByKey.keys()].sort()).toEqual(["b", "c"]);
    expect(layer.sceneBounds?.min).toEqual([-5, -5, -5]);
    expect(layer.sceneBounds?.max).toEqual([9, 9, 9]);
  });

  it("keeps the key prefix of the layer", () => {
    const layer = layerOf([cell("a")]);

    replaceLayerNodes(layer, [cell("b")], [], new NodeCache(1e9), null);

    expect(layer.keyPrefix).toBe(PREFIX);
  });
});

describe("replaceLayerNodes: no flicker for replaced nodes (AC-2)", () => {
  it("keeps drawing the old key until the new key is loaded", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    load(layer, cache, "c5@g1");

    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);

    expect(select(layer, cache)).toEqual({ drawn: [PREFIX + "c5@g1"], wanted: [PREFIX + "c5@g2"] });
  });

  it("keeps both generations in the key index while the new one is loading", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    load(layer, cache, "c5@g1");

    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);

    expect(layer.hierarchyByKey.has("c5@g1")).toBe(true);
    expect(layer.hierarchyByKey.has("c5@g2")).toBe(true);
  });

  it("hands the first-drawn time to the new key, destroys the old buffers and drops the old key once the new key is loaded", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    const old = load(layer, cache, "c5@g1");
    if (!old) throw new Error("old node was not stored");
    old.firstDrawnAtMs = 1234;
    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);

    const successor = load(layer, cache, "c5@g2");

    expect(successor?.firstDrawnAtMs).toBe(1234);
    expect(isDestroyed(old)).toBe(true);
    expect(cache.has(PREFIX + "c5@g1")).toBe(false);
    expect(keysOf(layer)).toEqual(["c5@g2"]);
    expect(layer.hierarchyByKey.has("c5@g1")).toBe(false);
    expect(select(layer, cache)).toEqual({ drawn: [PREFIX + "c5@g2"], wanted: [] });
  });

  it("leaves the old key drawn while the new key keeps failing to load", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    load(layer, cache, "c5@g1");
    const next = [cell("c5@g1", "c5"), cell("c5@g2", "c5")];
    replaceLayerNodes(layer, next, [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);

    replaceLayerNodes(layer, [cell("c5@g2", "c5")], [], cache, null);

    expect(select(layer, cache).drawn).toEqual([PREFIX + "c5@g1"]);
    expect(cache.has(PREFIX + "c5@g1")).toBe(true);
  });

  it("drops an old key at once when it was never loaded, so it is not requested again", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    const loader = new RecordingLoader();

    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, loader);

    expect(keysOf(layer)).toEqual(["c5@g2"]);
    expect(loader.cancelled).toEqual([PREFIX + "c5@g1"]);
    expect(select(layer, cache).wanted).toEqual([PREFIX + "c5@g2"]);
  });

  it("retires the old key at once when the new key is already loaded", () => {
    const layer = layerOf([cell("c5@g1", "c5"), cell("c5@g2", "c5")]);
    const cache = new NodeCache(1e9);
    const old = load(layer, cache, "c5@g1");
    if (!old) throw new Error("old node was not stored");
    old.firstDrawnAtMs = 50;
    const successor = load(layer, cache, "c5@g2");

    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);

    expect(keysOf(layer)).toEqual(["c5@g2"]);
    expect(isDestroyed(old)).toBe(true);
    expect(successor?.firstDrawnAtMs).toBe(50);
  });

  it("keeps showing the oldest loaded generation when a still-loading generation is replaced again", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    const loader = new RecordingLoader();
    const first = load(layer, cache, "c5@g1");
    if (!first) throw new Error("first node was not stored");
    first.firstDrawnAtMs = 7;
    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, loader);

    replaceLayerNodes(layer, [cell("c5@g2", "c5"), cell("c5@g3", "c5")], [{ oldKey: "c5@g2", newKey: "c5@g3" }], cache, loader);

    expect(keysOf(layer)).toEqual(["c5@g1", "c5@g3"]);
    expect([...layer.predecessorByKey]).toEqual([["c5@g3", "c5@g1"]]);
    expect(loader.cancelled).toContain(PREFIX + "c5@g2");
    expect(select(layer, cache)).toEqual({ drawn: [PREFIX + "c5@g1"], wanted: [PREFIX + "c5@g3"] });

    const third = load(layer, cache, "c5@g3");
    expect(third?.firstDrawnAtMs).toBe(7);
    expect(isDestroyed(first)).toBe(true);
    expect(keysOf(layer)).toEqual(["c5@g3"]);
    expect(layer.predecessorByKey.size).toBe(0);
  });

  it("drops a waiting pair, and the old key with it, when the new key leaves the hierarchy", () => {
    const layer = layerOf([cell("c5@g1", "c5"), cell("c6")]);
    const cache = new NodeCache(1e9);
    const old = load(layer, cache, "c5@g1");
    if (!old) throw new Error("old node was not stored");
    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5"), cell("c6")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);

    replaceLayerNodes(layer, [cell("c6")], [], cache, null);

    expect(keysOf(layer)).toEqual(["c6"]);
    expect(layer.predecessorByKey.size).toBe(0);
    expect(isDestroyed(old)).toBe(true);
  });

  it("keeps the old key and the pair when the GPU could not make the new node", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    load(layer, cache, "c5@g1");
    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);

    const stored = storeLoadedNode(layer, "c5@g2", cache, () => null);

    expect(stored).toBeNull();
    expect(cache.size).toBe(1);
    expect(select(layer, cache).drawn).toEqual([PREFIX + "c5@g1"]);
    expect([...layer.predecessorByKey]).toEqual([["c5@g2", "c5@g1"]]);
  });

  it("keeps the same hierarchy array when a node without a predecessor is loaded, so the tree is not rebuilt", () => {
    const layer = layerOf([cell("a"), cell("b")]);
    const cache = new NodeCache(1e9);
    const hierarchy = layer.hierarchy;

    load(layer, cache, "a");

    expect(layer.hierarchy).toBe(hierarchy);
  });

  it("hangs the children on the new generation even when the caller lists the new one before the old one", () => {
    const layer = layerOf([cell("0-0-0-0"), cell("1-0-0-0@g1", "1-0-0-0", 50, 52), cell("2-0-0-0")]);
    const cache = new NodeCache(1e9);
    load(layer, cache, "1-0-0-0@g1");

    replaceLayerNodes(
      layer,
      [cell("0-0-0-0"), cell("1-0-0-0@g2", "1-0-0-0"), cell("1-0-0-0@g1", "1-0-0-0", 50, 52), cell("2-0-0-0")],
      [{ oldKey: "1-0-0-0@g1", newKey: "1-0-0-0@g2" }],
      cache,
      null,
    );

    expect(select(layer, cache).wanted.sort()).toEqual([PREFIX + "0-0-0-0", PREFIX + "1-0-0-0@g2", PREFIX + "2-0-0-0"]);
  });
});

describe("replaceLayerNodes: stale results are dropped (AC-3)", () => {
  it("cancels the loads of keys that left the hierarchy and evicts them from the cache", () => {
    const layer = layerOf([cell("a"), cell("b"), cell("c")]);
    const cache = new NodeCache(1e9);
    const loader = new RecordingLoader();
    const a = load(layer, cache, "a");
    if (!a) throw new Error("a was not stored");

    replaceLayerNodes(layer, [cell("c"), cell("d")], [], cache, loader);

    expect(loader.cancelled.sort()).toEqual([PREFIX + "a", PREFIX + "b"]);
    expect(cache.has(PREFIX + "a")).toBe(false);
    expect(isDestroyed(a)).toBe(true);
  });

  it("does not put a result for a key outside the current hierarchy into the cache", () => {
    const layer = layerOf([cell("a"), cell("b")]);
    const cache = new NodeCache(1e9);
    replaceLayerNodes(layer, [cell("b")], [], cache, null);
    let created = 0;

    const stored = storeLoadedNode(layer, "a", cache, () => {
      created++;
      return cachedNode("a");
    });

    expect(stored).toBeNull();
    expect(created).toBe(0);
    expect(cache.has(PREFIX + "a")).toBe(false);
    expect(cache.size).toBe(0);
  });

  it("drops a late result for an old generation that was retired", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    load(layer, cache, "c5@g1");
    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);
    load(layer, cache, "c5@g2");

    expect(load(layer, cache, "c5@g1")).toBeNull();
    expect(cache.has(PREFIX + "c5@g1")).toBe(false);
  });
});

describe("replaceLayerNodes: many rounds of replacement", () => {
  function seededRandom(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
  }

  it("never leaves a cached key outside the hierarchy, draws each cell once after settling, and keeps the first-drawn time", () => {
    const random = seededRandom(42);
    const cells = ["c0", "c1", "c2", "c3"];
    const generation = new Map(cells.map((c) => [c, 1]));
    const keyOf = (c: string) => `${c}@g${generation.get(c)}`;
    const layer = layerOf(cells.map((c) => cell(keyOf(c), c)));
    const cache = new NodeCache(1e9);
    const loader = new RecordingLoader();
    for (const c of cells) {
      const node = load(layer, cache, keyOf(c));
      if (node) node.firstDrawnAtMs = 1000 + cells.indexOf(c);
    }

    for (let round = 0; round < 60; round++) {
      const replaced = cells.filter(() => random() < 0.5);
      const replacements = replaced.map((c) => {
        const oldKey = keyOf(c);
        generation.set(c, (generation.get(c) ?? 0) + 1);
        return { oldKey, newKey: keyOf(c) };
      });
      const next = [
        ...replacements.map((r, i) => cell(r.oldKey, replaced[i])),
        ...cells.map((c) => cell(keyOf(c), c)),
      ];
      replaceLayerNodes(layer, next, replacements, cache, loader);

      for (const c of cells) if (random() < 0.4) loadLikeTheLoader(layer, cache, keyOf(c));

      const hierarchyKeys = new Set(layer.hierarchy.map((n) => PREFIX + n.key));
      for (const c of cells) {
        for (let g = 1; g <= (generation.get(c) ?? 0); g++) {
          const key = `${PREFIX}${c}@g${g}`;
          if (cache.has(key)) expect(hierarchyKeys.has(key)).toBe(true);
        }
      }
      const drawn = select(layer, cache).drawn;
      const drawnCells = drawn.map((k) => k.slice(PREFIX.length).split("@")[0]);
      expect(new Set(drawnCells).size).toBe(drawnCells.length);
      expect([...new Set(drawnCells)].sort()).toEqual(cells);
    }

    for (const c of cells) loadLikeTheLoader(layer, cache, keyOf(c));

    expect(keysOf(layer)).toEqual(cells.map(keyOf).sort());
    expect(cache.size).toBe(cells.length);
    expect(cache.totalCachedPoints()).toBe(cells.length * 100);
    for (const c of cells) expect(cache.peek(PREFIX + keyOf(c))?.firstDrawnAtMs).toBe(1000 + cells.indexOf(c));
  });
});

describe("stillCached", () => {
  it("leaves out nodes whose buffers were destroyed by a replacement after the frame was drawn", () => {
    const layer = layerOf([cell("c5@g1", "c5")]);
    const cache = new NodeCache(1e9);
    const old = load(layer, cache, "c5@g1");
    if (!old) throw new Error("old node was not stored");
    replaceLayerNodes(layer, [cell("c5@g1", "c5"), cell("c5@g2", "c5")], [{ oldKey: "c5@g1", newKey: "c5@g2" }], cache, null);
    const lastDrawn = [old];

    load(layer, cache, "c5@g2");

    expect(stillCached(lastDrawn, cache)).toEqual([]);
  });

  it("keeps nodes that are still the cached entry for their key", () => {
    const cache = new NodeCache(1e9);
    const node = cachedNode("a");
    cache.set(node);
    const replacedEntry = cachedNode("b");
    cache.set(replacedEntry);
    cache.set(cachedNode("b"));

    expect(stillCached([node, replacedEntry], cache)).toEqual([node]);
  });
});
