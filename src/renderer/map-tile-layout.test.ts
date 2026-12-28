import { describe, expect, it } from "vitest";
import { inDrawOrder, keysToDrop, tileVertices, type MapTileQuad } from "./map-tile-layout";

const area = { centerX: 1000, centerY: 2000, halfWidth: 100, halfHeight: 50 };

describe("the position of a map tile on the screen", () => {
  it("puts east on the right, north at the top, and the top of the picture in the north", () => {
    const vertices = tileVertices([1000, 2050, 1100, 2050, 1100, 2000, 1000, 2000], area);
    expect(vertices.slice(0, 4)).toEqual([0, 1, 0, 0]);
    expect(vertices.slice(4, 8)).toEqual([1, 1, 1, 0]);
    expect(vertices.slice(8, 12)).toEqual([1, 0, 1, 1]);
    expect(vertices.slice(20, 24)).toEqual([0, 0, 0, 1]);
  });

  it("keeps centimetres at UTM coordinates, where 32-bit floats would not", () => {
    const north = 3_947_000.01;
    const [, y] = tileVertices([380_000, north, 0, 0, 0, 0, 0, 0], { centerX: 380_000, centerY: 3_947_000, halfWidth: 1, halfHeight: 1 });
    expect(y).toBeCloseTo(0.01, 6);
  });
});

describe("which map tiles are kept and drawn", () => {
  const tile = (key: string, zoom: number): MapTileQuad => ({ key, zoom, corners: [] });

  it("draws the tiles of this view last, over the coarser and finer ones left from before", () => {
    const stored = [tile("now", 16), tile("fine", 17), tile("coarse", 12)];
    expect(inDrawOrder(stored, new Set(["now"])).map((t) => t.key)).toEqual(["coarse", "fine", "now"]);
  });

  it("drops the oldest tiles over the limit, but never a tile of this view", () => {
    expect(keysToDrop(["a", "b", "c", "d"], new Set(["a"]), 2)).toEqual(["b", "c"]);
    expect(keysToDrop(["a", "b"], new Set(), 2)).toEqual([]);
    expect(keysToDrop(["a", "b"], new Set(["a", "b"]), 1)).toEqual([]);
  });
});
