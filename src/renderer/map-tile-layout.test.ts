import { describe, expect, it } from "vitest";
import { keysToDrop, mipLevelCount, tilesToDraw, tileVertices, type MapTileQuad } from "./map-tile-layout";
import { lookAt, multiply } from "./mat4";
import { buildProjection } from "./projection";

const NORTH_UP = [0, 1, 0] as const;

function fromAbove(x: number, y: number, distance: number) {
  return multiply(buildProjection("orthographic", 2, distance, 100).matrix, lookAt([x, y, distance], [x, y, 0], NORTH_UP));
}

function onScreen(vertex: number[]): number[] {
  const [x, y, , w, u, v] = vertex;
  return [Math.sign(Math.round((x / w) * 1e6)), Math.sign(Math.round((y / w) * 1e6)), u, v];
}

describe("the position of a map tile on the screen", () => {
  it("puts east on the right, north at the top, and the top of the picture in the north", () => {
    const vertices = tileVertices([999, 2001, 1001, 2001, 1001, 1999, 999, 1999], 0, fromAbove(1000, 2000, 10));
    expect(onScreen(vertices.slice(0, 6))).toEqual([-1, 1, 0, 0]);
    expect(onScreen(vertices.slice(6, 12))).toEqual([1, 1, 1, 0]);
    expect(onScreen(vertices.slice(12, 18))).toEqual([1, -1, 1, 1]);
    expect(onScreen(vertices.slice(30, 36))).toEqual([-1, -1, 0, 1]);
  });

  it("keeps centimetres at UTM coordinates, where 32-bit floats would not", () => {
    const vertices = tileVertices([380_000, 3_947_000.01, 0, 0, 0, 0, 0, 0], 0, fromAbove(380_000, 3_947_000, Math.sqrt(3)));
    expect(vertices[1] / vertices[3]).toBeCloseTo(0.01, 6);
  });

  it("is never cut by the near and far planes, and lies where the points of the same height are drawn", () => {
    const viewProj = multiply(buildProjection("perspective", 1, 10, 100).matrix, lookAt([0, -10, 10], [0, 0, 0], [0, 0, 1]));
    const vertices = tileVertices([-1, 1, 1, 1, 1, -1, -1, -1], 0, viewProj);
    expect(vertices[2]).toBe(vertices[3] / 2);
    expect(vertices[1] / vertices[3]).toBeGreaterThan(vertices[13] / vertices[15]);
  });
});

describe("which map tiles are kept and drawn", () => {
  const tile = (key: string, zoom: number): MapTileQuad => ({ key, zoom, corners: [] });

  it("draws the tiles of this view last, over the coarser and finer ones left from before", () => {
    const stored = [tile("now", 16), tile("fine", 17), tile("coarse", 12)];
    expect(tilesToDraw(stored, new Set(["now"]), null).map((t) => t.key)).toEqual(["coarse", "fine", "now"]);
  });

  it("draws the finer tiles of this view over the coarser ones, whichever arrived first", () => {
    const stored = [tile("near", 17), tile("around", 13)];
    expect(tilesToDraw(stored, new Set(["near", "around"]), null).map((t) => t.key)).toEqual(["around", "near"]);
  });

  it("leaves out old tiles outside the ground shown in 3D", () => {
    const at = (key: string, x: number): MapTileQuad => ({ key, zoom: 12, corners: [x, 1, x + 1, 1, x + 1, 0, x, 0] });
    const within = { minX: 0, minY: 0, maxX: 5, maxY: 5 };
    expect(tilesToDraw([at("inside", 2), at("outside", 9)], new Set(), within).map((t) => t.key)).toEqual(["inside"]);
  });

  it("has smaller copies of a picture down to one pixel", () => {
    expect([mipLevelCount(256, 256), mipLevelCount(1, 1)]).toEqual([9, 1]);
  });

  it("drops the oldest tiles over the limit, but never a tile of this view", () => {
    expect(keysToDrop(["a", "b", "c", "d"], new Set(["a"]), 2)).toEqual(["b", "c"]);
    expect(keysToDrop(["a", "b"], new Set(), 2)).toEqual([]);
    expect(keysToDrop(["a", "b"], new Set(["a", "b"]), 1)).toEqual([]);
  });
});
