import { useState, type RefObject } from "react";
import { addLayerToList, removeLayer, type LayerContext } from "../app/layer-operations";
import { createPreviewProgram, type PreviewLayerContext, type PreviewProgram } from "../app/preview-layer-effects";
import type { DataSource } from "../datasource/api/DataSource";
import type { PointCloudRenderer } from "../renderer/point-cloud-renderer";

export type PreviewProgramInputs = Omit<PreviewLayerContext, "getRenderer" | "getSource" | "addLayerToList" | "removeLayer"> & {
  layers: LayerContext;
  rendererRef: RefObject<PointCloudRenderer | null>;
  sourceRef: RefObject<DataSource | null>;
};

export function usePreviewProgram(inputs: PreviewProgramInputs): PreviewProgram {
  const [program] = useState(() =>
    createPreviewProgram({
      getRenderer: () => inputs.rendererRef.current,
      getSource: () => inputs.sourceRef.current,
      addLayerToList: (layer) => addLayerToList(inputs.layers, layer),
      removeLayer: (id) => removeLayer(inputs.layers, id),
      reportError: inputs.reportError,
      pointShape: inputs.pointShape,
    }),
  );
  return program;
}
