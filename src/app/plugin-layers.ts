import type { SelectedLayer } from "../plugin-api";
import { effectiveSelectedIds } from "../state/layer-selection";
import { findLayer, isMeasureLayer, isProvisionalLayer, type LayersState, type ViewerLayer } from "../state/layers";
import { exportPointCloudLayer } from "./export-point-cloud";
import type { PointCloudToolsContext } from "./point-cloud-tools";
import type { Store } from "./store";

type LayersStore = Pick<Store<LayersState>, "get" | "subscribe">;

type ExtraSelectionStore = Pick<Store<readonly string[]>, "get" | "subscribe">;

export interface PluginLayers {
  state: LayersStore;
  extraSelectedIds: ExtraSelectionStore;
  exportPointCloud(layerId: string): void;
}

export function pluginLayersOf(tools: PointCloudToolsContext, state: LayersStore, extraSelectedIds: ExtraSelectionStore): PluginLayers {
  return { state, extraSelectedIds, exportPointCloud: (layerId) => void exportPointCloudLayer(tools, layerId) };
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

export function selectionIncludesPreview({ state, extraSelectedIds }: Pick<PluginLayers, "state" | "extraSelectedIds">): boolean {
  const { layers, selectedLayerId } = state.get();
  const selectedIds = effectiveSelectedIds(layers, selectedLayerId, extraSelectedIds.get());
  return layers.some((layer) => isProvisionalLayer(layer) && selectedIds.includes(layer.id));
}

export function onSelectedLayerChange(layers: Pick<PluginLayers, "state" | "extraSelectedIds">, listener: () => void): () => void {
  const read = () => ({ selected: selectedLayerOf(layers.state.get()), preview: selectionIncludesPreview(layers) });
  let seen = read();
  const follow = () => {
    const now = read();
    if (isSameSelection(seen.selected, now.selected) && seen.preview === now.preview) return;
    seen = now;
    listener();
  };
  const stopFollowingState = layers.state.subscribe(follow);
  const stopFollowingExtraSelection = layers.extraSelectedIds.subscribe(follow);
  return () => {
    stopFollowingState();
    stopFollowingExtraSelection();
  };
}
