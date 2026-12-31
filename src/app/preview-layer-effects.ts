import type { ConversionPreview, DataSource } from "../datasource/api/DataSource";
import type { PointCloudRenderer } from "../renderer/point-cloud-renderer";
import type { GpuErrorSource } from "../renderer/gpu-error-log";
import type { PointShape } from "../renderer/device-profile";
import { DEFAULT_POINT_SIZE_PX } from "../renderer/layer-focus";
import { initialColorModeFor, type ViewerLayer } from "../state/layers";
import { removeLayer, type LayerContext } from "./layer-operations";
import { createProgram, type Program } from "./tea";
import { INITIAL_PREVIEW_MODEL, isPreviewLayer, updatePreview, type PreviewEffects, type PreviewModel, type PreviewMsg } from "./preview-layer";

export type PreviewProgram = Program<PreviewModel, PreviewMsg>;

export interface PreviewLayerContext {
  getRenderer: () => PointCloudRenderer | null;
  getSource: () => DataSource | null;
  addLayerToList: (layer: ViewerLayer) => void;
  removeLayer: (layerId: string) => void;
  reportError: (message: string, source?: GpuErrorSource) => void;
  pointShape: PointShape;
}

export function previewViewerLayer(layerId: string, name: string, preview: ConversionPreview, pointShape: PointShape): ViewerLayer {
  const info = {
    pointCount: preview.totalPoints,
    min: preview.boundsMin,
    max: preview.boundsMax,
    scale: [1, 1, 1] as const,
    offset: [0, 0, 0] as const,
    hasColor: preview.hasColor,
    crs: { name: "", kind: "none" as const },
  };
  return {
    id: layerId,
    name,
    info,
    nodeCount: preview.nodes.length,
    visible: true,
    colorMode: initialColorModeFor(info),
    pointShape,
    pointSize: DEFAULT_POINT_SIZE_PX,
    cloudId: -1,
    conversionBreakdownText: null,
    download: null,
    provisional: true,
  };
}

function previewFailureMessage(error: unknown): string {
  return `下見を扱えませんでした: ${String(error)}`;
}

export function createPreviewEffects(ctx: PreviewLayerContext): PreviewEffects {
  return {
    addPreviewLayer: (layerId, preview, name) => () => {
      const layer = previewViewerLayer(layerId, name, preview, ctx.pointShape);
      ctx.getRenderer()?.addLayer(layerId, {
        hierarchy: preview.nodes,
        readNode: preview.readNode,
        boundsMin: preview.boundsMin,
        boundsMax: preview.boundsMax,
        colorMode: layer.colorMode,
        visible: true,
        pointShape: layer.pointShape,
        pointSizePx: layer.pointSize,
        camera: "fitInputBounds",
      });
      ctx.addLayerToList(layer);
    },
    replacePreviewHierarchy: (layerId, preview) => () => {
      ctx.getRenderer()?.replaceLayerHierarchy(layerId, preview.nodes, preview.replacements);
    },
    removePreviewLayer: (layerId) => () => ctx.removeLayer(layerId),
    discardPreview: (preview) => () => preview.discard(),
    cancelConversion: () => ctx.getSource()?.cancelConversion(),
    reportFailure: (error) => () => ctx.reportError(previewFailureMessage(error), "conversion"),
  };
}

export function createPreviewProgram(ctx: PreviewLayerContext): PreviewProgram {
  const effects = createPreviewEffects(ctx);
  return createProgram<PreviewModel, PreviewMsg>(INITIAL_PREVIEW_MODEL, (model, msg) => updatePreview(model, msg, effects), {
    effectFailed: (error) => ({ type: "effectFailed", error }),
    report: (error) => ctx.reportError(previewFailureMessage(error), "conversion"),
  });
}

export function removeLayerOrPreview(preview: PreviewProgram, layers: LayerContext, layerId: string): void {
  if (isPreviewLayer(preview.getModel(), layerId)) preview.dispatch({ type: "previewRemovalRequested", layerId });
  else removeLayer(layers, layerId);
}

export function samplePreviewSwitch(preview: PreviewProgram, renderer: PointCloudRenderer | null): void {
  if (!renderer) return;
  for (const run of preview.getModel().runs) {
    if (run.phase !== "switching" || run.copcLayerId === null) continue;
    preview.dispatch({
      type: "copcStatsSampled",
      copcLayerId: run.copcLayerId,
      stats: renderer.getLayerStats(run.copcLayerId),
      pointBudget: renderer.getPointBudget(),
    });
  }
}
