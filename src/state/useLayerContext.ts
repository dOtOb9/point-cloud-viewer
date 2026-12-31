import { useState, type RefObject } from "react";
import { createLayerContext, type LayerContext, type LayerRenderer } from "../app/layer-operations";
import type { DataSource } from "../datasource/api/DataSource";

export type LayerContextInputs = Pick<LayerContext, "lastLayerRemoved" | "reportError"> & {
  rendererRef: RefObject<LayerRenderer | null>;
  sourceRef: RefObject<DataSource | null>;
};

export function useLayerContext(inputs: LayerContextInputs): LayerContext {
  const [layers] = useState(() =>
    createLayerContext({
      getRenderer: () => inputs.rendererRef.current,
      getSource: () => inputs.sourceRef.current,
      lastLayerRemoved: inputs.lastLayerRemoved,
      reportError: inputs.reportError,
    }),
  );
  return layers;
}
