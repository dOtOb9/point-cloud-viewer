import { describe, expect, it } from "vitest";
import { groundUnderClouds, mapAreasIn3d, overlaps, seesGroundFromAbove } from "./map-ground";

const cloud = (min: [number, number, number], max: [number, number, number]) => ({ boundsMin: min, boundsMax: max });

describe("the ground the map lies on in 3D", () => {
  it("is at the lowest point of all clouds and reaches one cloud size beyond them", () => {
    const ground = groundUnderClouds([cloud([0, 0, 12], [100, 50, 80]), cloud([100, 0, 7], [200, 50, 20])]);
    expect(ground).toEqual({ height: 7, around: { minX: -200, minY: -200, maxX: 400, maxY: 250 } });
  });

  it("does not exist without a cloud", () => {
    expect(groundUnderClouds([])).toBeNull();
  });

  it("is seen only from above", () => {
    expect(seesGroundFromAbove("perspective", [0, 0, 8], [0, 0, 20], 7)).toBe(true);
    expect(seesGroundFromAbove("perspective", [0, 0, 6], [0, 0, 20], 7)).toBe(false);
    expect(seesGroundFromAbove("orthographic", [0, 0, 5], [0, 0, 1], 7)).toBe(true);
    expect(seesGroundFromAbove("orthographic", [0, 0, 9], [0, 0, 10], 7)).toBe(false);
  });
});

describe("the areas whose tiles are wanted in 3D", () => {
  const around = { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 };

  it("are the coarse surroundings, then the finer part near the point looked at", () => {
    const [surroundings, nearby] = mapAreasIn3d(around, [950, 0, 0], 100, 0.25);
    expect(surroundings).toEqual({ ...around, unitsPerPixel: 2000 / 1024 });
    expect(nearby).toEqual({ minX: 800, minY: -150, maxX: 1000, maxY: 150, unitsPerPixel: 0.25 });
  });

  it("stay within the surroundings however far away the camera is or looks", () => {
    expect(mapAreasIn3d(around, [0, 0, 0], 1e6, 2000)).toHaveLength(1);
    expect(mapAreasIn3d(around, [9000, 0, 0], 100, 0.25)).toHaveLength(1);
  });

  it("overlap only when they share ground", () => {
    expect(overlaps(around, { minX: 900, minY: 900, maxX: 2000, maxY: 2000 })).toBe(true);
    expect(overlaps(around, { minX: 1000, minY: 0, maxX: 2000, maxY: 10 })).toBe(false);
  });
});
