import { describe, expect, it, vi } from "vitest";
import { createStore } from "./store";
import { onSelectedLayerChange, pluginLayersOf, selectedLayerOf, selectionIncludesPreview } from "./plugin-layers";
import type { PointCloudToolsContext } from "./point-cloud-tools";
import { makeMeasureLayer, type LayersState, type ViewerLayer } from "../state/layers";

const measure = makeMeasureLayer("layer-2", "距離 1", { kind: "distance", points: [[0, 0, 0]], up: [0, 0, 1] }, null);
const cloud: ViewerLayer = { ...measure, id: "layer-1", name: "site.laz", measurement: undefined, sourcePath: "site.laz" };
const preview: ViewerLayer = { ...cloud, id: "preview-1", provisional: true };
const layers = [cloud, measure, preview];

describe("pluginLayersOf", () => {
  it("hands the export of a layer to the tools of the viewer", () => {
    const getSource = vi.fn(() => null);
    const state = createStore<LayersState>({ layers, selectedLayerId: "layer-1" });
    const access = pluginLayersOf({ getSource } as unknown as PointCloudToolsContext, state, createStore<readonly string[]>([]));

    access.exportPointCloud("layer-1");

    expect(getSource).toHaveBeenCalledTimes(1);
    expect(access.state).toBe(state);
  });
});

describe("selectedLayerOf", () => {
  it.each([
    ["layer-1", { id: "layer-1", name: "site.laz", kind: "pointCloud" }],
    ["layer-2", { id: "layer-2", name: "距離 1", kind: "measurement" }],
    ["preview-1", { id: "preview-1", name: "site.laz", kind: "preview" }],
  ])("tells what kind of layer %s is", (selectedLayerId, summary) => {
    expect(selectedLayerOf({ layers, selectedLayerId })).toEqual(summary);
  });

  it("is null when nothing is selected", () => {
    expect(selectedLayerOf({ layers, selectedLayerId: null })).toBeNull();
  });
});

describe("onSelectedLayerChange", () => {
  it("is called when another layer is selected or the selected one is renamed, and for nothing else", () => {
    const state = createStore<LayersState>({ layers, selectedLayerId: "layer-1" });
    const listener = vi.fn();
    const stop = onSelectedLayerChange({ state, extraSelectedIds: createStore<readonly string[]>([]) }, listener);

    state.set({ layers: [{ ...cloud, visible: false }, measure, preview], selectedLayerId: "layer-1" });
    expect(listener).not.toHaveBeenCalled();
    state.set({ layers, selectedLayerId: "layer-2" });
    expect(listener).toHaveBeenCalledTimes(1);
    state.set({ layers: [cloud, { ...measure, name: "b" }, preview], selectedLayerId: "layer-2" });
    expect(listener).toHaveBeenCalledTimes(2);
    state.set({ layers: [], selectedLayerId: null });
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
    state.set({ layers, selectedLayerId: "layer-1" });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("is called when a preview joins or leaves the selection", () => {
    const state = createStore<LayersState>({ layers, selectedLayerId: "layer-1" });
    const extraSelectedIds = createStore<readonly string[]>([]);
    const listener = vi.fn();
    const stop = onSelectedLayerChange({ state, extraSelectedIds }, listener);

    extraSelectedIds.set(["layer-1", "preview-1"]);
    expect(selectionIncludesPreview({ state, extraSelectedIds })).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    extraSelectedIds.set(["layer-1"]);
    expect(selectionIncludesPreview({ state, extraSelectedIds })).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    extraSelectedIds.set(["layer-1", "preview-1"]);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
