import { useState, type RefObject } from "react";
import { createPreviewProgram, type PreviewLayerContext, type PreviewProgram } from "../app/preview-layer-effects";
import type { DataSource } from "../datasource/DataSource";
import type { PointCloudRenderer } from "../renderer/point-cloud-renderer";

export type PreviewProgramInputs = Omit<PreviewLayerContext, "getRenderer" | "getSource"> & {
  rendererRef: RefObject<PointCloudRenderer | null>;
  sourceRef: RefObject<DataSource | null>;
};

export function usePreviewProgram(inputs: PreviewProgramInputs): PreviewProgram {
  const [program] = useState(() =>
    createPreviewProgram({
      getRenderer: () => inputs.rendererRef.current,
      getSource: () => inputs.sourceRef.current,
      addLayerToList: inputs.addLayerToList,
      removeLayer: inputs.removeLayer,
      reportError: inputs.reportError,
      pointShape: inputs.pointShape,
    }),
  );
  return program;
}
