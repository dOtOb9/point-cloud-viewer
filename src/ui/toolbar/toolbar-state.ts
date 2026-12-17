import type { LayerSelection } from "../../app/layer-operations";
import { toolSourceLayers } from "../../state/layer-selection";
import { isMeasureLayer, isProvisionalLayer, type ViewerLayer } from "../../state/layers";
import { hasPointCloudLayer } from "../../app/view";

export function hasPointCloud(selection: LayerSelection): boolean {
  return hasPointCloudLayer(selection.layers);
}

export function selectedPointCloudCount(selection: LayerSelection): number {
  return toolSourceLayers(selection.layers, selection.selectedLayerIds).length;
}

export function selectedPointCloudLayer(selection: LayerSelection): ViewerLayer | null {
  const layer = selection.selectedLayer;
  return layer && !isMeasureLayer(layer) ? layer : null;
}

export const PREVIEW_BLOCKS_TOOL_TITLE = "変換が終わるまで使えません";

export function isPreviewSelected(selection: Pick<LayerSelection, "layers" | "selectedLayerIds">): boolean {
  return selection.layers.some((layer) => isProvisionalLayer(layer) && selection.selectedLayerIds.includes(layer.id));
}
