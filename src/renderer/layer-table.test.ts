import { describe, expect, it } from "vitest";
import type { LayerInput } from "./layer-input";
import { dropLayer, layerOfNodeKey, newLayerTable, newRendererLayer, putLayer, visibleCloudBounds, visibleFitBounds, visibleLayersOf } from "./layer-table";

function layer(id: string, serial: number, min: [number, number, number], max: [number, number, number], visible = true) {
  const input: LayerInput = {
    hierarchy: [],
    readNode: () => Promise.reject(new Error("not read here")),
    boundsMin: min,
    boundsMax: max,
    colorMode: "rgb",
    visible,
  };
  return newRendererLayer(id, serial, input, "round", null);
}

describe("layer table", () => {
  it("finds the layer of a node key by its serial, and not after the layer is dropped", () => {
    const table = newLayerTable();
    const a = layer("a", 7, [0, 0, 0], [1, 1, 1]);
    putLayer(table, a);
    const key = `${a.keyPrefix}0-0-0-0`;
    expect(layerOfNodeKey(table, key)).toEqual({ layer: a, nodeKey: "0-0-0-0" });
    dropLayer(table, a);
    expect(layerOfNodeKey(table, key)).toBeNull();
    expect(layerOfNodeKey(table, "no serial")).toBeNull();
  });

  it("merges the bounds of the visible layers only", () => {
    const table = newLayerTable();
    expect(visibleCloudBounds(table)).toBeNull();
    expect(visibleFitBounds(table)).toBeNull();
    putLayer(table, layer("a", 1, [0, 0, 0], [1, 1, 1]));
    putLayer(table, layer("b", 2, [-5, 2, 0], [0, 3, 9]));
    putLayer(table, layer("hidden", 3, [-99, -99, -99], [99, 99, 99], false));
    expect(visibleLayersOf(table).map((l) => l.id)).toEqual(["a", "b"]);
    expect(visibleCloudBounds(table)).toEqual({ boundsMin: [-5, 0, 0], boundsMax: [1, 3, 9] });
    expect(visibleFitBounds(table)?.center).toEqual([-2, 1.5, 4.5]);
  });
});
