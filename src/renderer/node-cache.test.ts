import { describe, expect, it } from "vitest";
import { NodeCache, type CachedNode } from "./node-cache";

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

function fakeNode(key: string, pointCount: number): CachedNode {
  return {
    key,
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

function isDestroyed(buffer: GPUBuffer): boolean {
  return (buffer as unknown as FakeBuffer).destroyed;
}

describe("NodeCache.remove", () => {
  it("drops only the given key, destroys its buffers and subtracts its points", () => {
    const cache = new NodeCache(1000);
    const a = fakeNode("1:a", 10);
    const b = fakeNode("1:b", 20);
    cache.set(a);
    cache.set(b);

    cache.remove("1:a");

    expect(cache.has("1:a")).toBe(false);
    expect(cache.has("1:b")).toBe(true);
    expect(cache.totalCachedPoints()).toBe(20);
    expect(isDestroyed(a.pointBuffer)).toBe(true);
    expect(isDestroyed(a.uniformBuffer)).toBe(true);
    expect(isDestroyed(b.pointBuffer)).toBe(false);
  });

  it("does nothing for a key that is not cached", () => {
    const cache = new NodeCache(1000);
    cache.set(fakeNode("1:a", 10));

    cache.remove("1:missing");

    expect(cache.size).toBe(1);
    expect(cache.totalCachedPoints()).toBe(10);
  });

  it("keeps the point total equal to the sum of the cached nodes after many set and remove calls", () => {
    const cache = new NodeCache(1_000_000);
    for (let round = 0; round < 50; round++) {
      cache.set(fakeNode(`1:n${round % 7}`, round + 1));
      if (round % 3 === 0) cache.remove(`1:n${(round + 2) % 7}`);
    }
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += cache.peek(`1:n${i}`)?.pointCount ?? 0;
    expect(cache.totalCachedPoints()).toBe(sum);
  });
});

describe("NodeCache.peek", () => {
  it("returns the entry without making it the most recently used", () => {
    const cache = new NodeCache(30);
    const a = fakeNode("1:a", 10);
    cache.set(a);
    cache.set(fakeNode("1:b", 10));
    cache.set(fakeNode("1:c", 10));

    expect(cache.peek("1:a")).toBe(a);
    cache.set(fakeNode("1:d", 10));

    expect(cache.has("1:a")).toBe(false);
  });
});
