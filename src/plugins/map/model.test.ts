import { describe, expect, it } from "vitest";
import { initialMapModel, updateMap, type MapEffects } from "./model";

const effects: MapEffects = { openMap: () => {}, closeMap: () => {} };

describe("the map plugin's update", () => {
  it("the button opens the map only while there is a point cloud", () => {
    expect(updateMap(initialMapModel(true, false), { type: "buttonClicked" }, effects)[1]).toEqual([effects.openMap]);
    expect(updateMap(initialMapModel(false, false), { type: "buttonClicked" }, effects)[1]).toEqual([]);
  });

  it("the button closes an open map even without a point cloud", () => {
    expect(updateMap(initialMapModel(false, true), { type: "buttonClicked" }, effects)[1]).toEqual([effects.closeMap]);
  });

  it("follows the host: the model changes only when the host says so", () => {
    const model = initialMapModel(true, false);
    expect(updateMap(model, { type: "buttonClicked" }, effects)[0]).toBe(model);
    expect(updateMap(model, { type: "mapChanged", open: true }, effects)[0].open).toBe(true);
    expect(updateMap(model, { type: "layersChanged", pointCloud: true }, effects)[0]).toBe(model);
  });
});
