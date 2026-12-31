import { useState, type RefObject } from "react";
import { setLayerColorMode, setLayerDtm, setLayerSectionLine, setLayerVisible, type LayerContext } from "../app/layer-operations";
import type { PointCloudToolsContext, ToolProgressState } from "../app/point-cloud-tools";
import { focusLayerFacing, type ViewContext } from "../app/view";
import type { DataSource } from "../datasource/api/DataSource";
import type { PointCloudRenderer } from "../renderer/point-cloud-renderer";

export type PointCloudToolsInputs = Pick<
  PointCloudToolsContext,
  "getTempDir" | "isMobile" | "addOpenedLayer" | "setStatus" | "reportError" | "toolLock"
> & {
  rendererRef: RefObject<PointCloudRenderer | null>;
  sourceRef: RefObject<DataSource | null>;
  layers: LayerContext;
  viewContext: ViewContext;
};

export interface PointCloudTools {
  toolProgress: ToolProgressState | null;
  toolContext: PointCloudToolsContext;
}

export function usePointCloudTools(inputs: PointCloudToolsInputs): PointCloudTools {
  const [toolProgress, setToolProgress] = useState<ToolProgressState | null>(null);
  const [toolContext] = useState<PointCloudToolsContext>(() => {
    const { layers } = inputs;
    return {
      getSource: () => inputs.sourceRef.current,
      getLayersState: layers.state.get,
      getViewUp: () => inputs.rendererRef.current?.getViewSnapshot()?.up ?? [0, 0, 1],
      getExtraSelectedIds: layers.extraSelectedIds.get,
      getTempDir: inputs.getTempDir,
      isMobile: inputs.isMobile,
      addOpenedLayer: inputs.addOpenedLayer,
      focusLayer: (id, orientation) => focusLayerFacing(inputs.viewContext, layers, id, orientation),
      setLayerVisible: (id, visible) => setLayerVisible(layers, id, visible),
      setStatus: inputs.setStatus,
      setToolProgress,
      reportError: inputs.reportError,
      toolLock: inputs.toolLock,
      setSectionLine: (id, line) => setLayerSectionLine(layers, id, line),
      setLayerDtm: (id, dtm) => setLayerDtm(layers, id, dtm),
      setLayerColorMode: (id, mode) => setLayerColorMode(layers, id, mode),
    };
  });
  return { toolProgress, toolContext };
}
