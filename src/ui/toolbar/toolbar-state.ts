import type { CopcViewerState } from "../../state/useCopcViewer";
import { toolSourceLayers } from "../../state/layer-selection";
import { isMeasureLayer, isProvisionalLayer, type ViewerLayer } from "../../state/layers";
import { hasPointCloudLayer } from "../../app/view";

export function hasPointCloud(viewer: CopcViewerState): boolean {
  return hasPointCloudLayer(viewer.layers);
}

export function selectedPointCloudCount(viewer: CopcViewerState): number {
  return toolSourceLayers(viewer.layers, viewer.selectedLayerIds).length;
}

export function selectedPointCloudLayer(viewer: CopcViewerState): ViewerLayer | null {
  const layer = viewer.selectedLayer;
  return layer && !isMeasureLayer(layer) ? layer : null;
}

export const PREVIEW_BLOCKS_TOOL_TITLE = "変換が終わるまで使えません";

export function isPreviewSelected(viewer: Pick<CopcViewerState, "layers" | "selectedLayerIds">): boolean {
  return viewer.layers.some((layer) => isProvisionalLayer(layer) && viewer.selectedLayerIds.includes(layer.id));
}

export function isToolRunning(viewer: CopcViewerState): boolean {
  return viewer.toolProgress !== null;
}
