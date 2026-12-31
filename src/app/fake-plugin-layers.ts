import { EMPTY_LAYERS, type LayersState, type ViewerLayer } from "../state/layers";
import { createStore, type Store } from "./store";
import type { PluginLayers } from "./plugin-layers";

export function selectFakeCloud(layers: { state: Store<LayersState> }): void {
  const cloud = { id: "layer-1", name: "site.laz" } as ViewerLayer;
  layers.state.set({ layers: [cloud], selectedLayerId: cloud.id });
}

type FakeLayers = PluginLayers & { state: Store<LayersState>; extraSelectedIds: Store<readonly string[]> };

export function fakePluginLayers(changes: Partial<Pick<PluginLayers, "exportPointCloud">> = {}): FakeLayers {
  return {
    state: createStore<LayersState>(EMPTY_LAYERS),
    extraSelectedIds: createStore<readonly string[]>([]),
    exportPointCloud: () => {
      throw new Error("exportPointCloud was not expected in this test");
    },
    ...changes,
  };
}
