import { useState, type RefObject } from "react";
import { focusLayer, setLayerColorMode, setLayerDtm, setLayerSectionLine, setLayerVisible, type LayerContext } from "../app/layer-operations";
import type { PointCloudToolsContext, ToolProgressState } from "../app/point-cloud-tools";
import type { DataSource } from "../datasource/DataSource";
import type { PointCloudRenderer } from "../renderer/point-cloud-renderer";
import { useStore } from "./useStore";

export type PointCloudToolsInputs = Pick<
  PointCloudToolsContext,
  "tempDir" | "isMobile" | "addOpenedLayer" | "setStatus" | "reportError" | "toolLock"
> & {
  rendererRef: RefObject<PointCloudRenderer | null>;
  sourceRef: RefObject<DataSource | null>;
  layers: LayerContext;
};

export interface PointCloudTools {
  toolProgress: ToolProgressState | null;
  toolContext: PointCloudToolsContext;
}

export function usePointCloudTools(inputs: PointCloudToolsInputs): PointCloudTools {
  const [toolProgress, setToolProgress] = useState<ToolProgressState | null>(null);
  const { layers } = inputs;
  const extraSelectedIds = useStore(layers.extraSelectedIds);
  const toolContext: PointCloudToolsContext = {
    getSource: () => inputs.sourceRef.current,
    getLayersState: layers.state.get,
    getViewUp: () => inputs.rendererRef.current?.getViewSnapshot()?.up ?? [0, 0, 1],
    extraSelectedIds,
    tempDir: inputs.tempDir,
    isMobile: inputs.isMobile,
    addOpenedLayer: inputs.addOpenedLayer,
    focusLayer: (id, orientation) => focusLayer(layers, id, orientation),
    setLayerVisible: (id, visible) => setLayerVisible(layers, id, visible),
    setStatus: inputs.setStatus,
    setToolProgress,
    reportError: inputs.reportError,
    toolLock: inputs.toolLock,
    setSectionLine: (id, line) => setLayerSectionLine(layers, id, line),
    setLayerDtm: (id, dtm) => setLayerDtm(layers, id, dtm),
    setLayerColorMode: (id, mode) => setLayerColorMode(layers, id, mode),
  };
  return { toolProgress, toolContext };
}
