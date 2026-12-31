import type { SelectedLayer } from "../plugin-api";
import { findLayer, isMeasureLayer, isProvisionalLayer, type LayersState, type ViewerLayer } from "../state/layers";
import { exportPointCloudLayer } from "./export-point-cloud";
import type { PointCloudToolsContext } from "./point-cloud-tools";
import type { Store } from "./store";

type LayersStore = Pick<Store<LayersState>, "get" | "subscribe">;

export interface PluginLayers {
  state: LayersStore;
  exportSupported: boolean;
  exportPointCloud(layerId: string): void;
}

export function pluginLayersOf(tools: PointCloudToolsContext, state: LayersStore, exportSupported: boolean): PluginLayers {
  return { state, exportSupported, exportPointCloud: (layerId) => void exportPointCloudLayer(tools, layerId) };
}

function kindOf(layer: ViewerLayer): SelectedLayer["kind"] {
  if (isMeasureLayer(layer)) return "measurement";
  return isProvisionalLayer(layer) ? "preview" : "pointCloud";
}

export function selectedLayerOf({ layers, selectedLayerId }: LayersState): SelectedLayer | null {
  const layer = findLayer(layers, selectedLayerId);
  return layer ? { id: layer.id, name: layer.name, kind: kindOf(layer) } : null;
}

function isSameSelection(a: SelectedLayer | null, b: SelectedLayer | null): boolean {
  return a?.id === b?.id && a?.name === b?.name && a?.kind === b?.kind;
}

export function onSelectedLayerChange(state: LayersStore, listener: () => void): () => void {
  let seen = selectedLayerOf(state.get());
  return state.subscribe(() => {
    const selected = selectedLayerOf(state.get());
    if (isSameSelection(seen, selected)) return;
    seen = selected;
    listener();
  });
}
