import { EMPTY_LAYERS, type LayersState, type ViewerLayer } from "../state/layers";
import { createStore, type Store } from "./store";
import type { PluginLayers } from "./plugin-layers";

export function selectFakeCloud(layers: { state: Store<LayersState> }): void {
  const cloud = { id: "layer-1", name: "site.laz" } as ViewerLayer;
  layers.state.set({ layers: [cloud], selectedLayerId: cloud.id });
}

export function fakePluginLayers(changes: Partial<Omit<PluginLayers, "state">> = {}): PluginLayers & { state: Store<LayersState> } {
  return {
    state: createStore<LayersState>(EMPTY_LAYERS),
    exportSupported: true,
    exportPointCloud: () => {
      throw new Error("exportPointCloud was not expected in this test");
    },
    ...changes,
  };
}
