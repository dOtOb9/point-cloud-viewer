import { useState, type RefObject } from "react";
import { addLayerToList, nextLayerId, type LayerContext } from "../app/layer-operations";
import type { OpenFilesContext } from "../app/open-files";
import type { ConversionProgress } from "../datasource/api/conversion-dto";
import type { DataSource } from "../datasource/api/DataSource";
import type { PointCloudRenderer } from "../renderer/point-cloud-renderer";

export type FileOpenInputs = Pick<
  OpenFilesContext,
  "setStatus" | "reportError" | "isMobile" | "pointShape" | "refreshOpfsStorageInfo" | "preview" | "getTempDir"
> & {
  layers: LayerContext;
  rendererRef: RefObject<PointCloudRenderer | null>;
  sourceRef: RefObject<DataSource | null>;
};

export interface FileOpen {
  fileOpenContext: OpenFilesContext;
  conversionProgress: ConversionProgress | null;
  convertingFileName: string | null;
}

export function useFileOpen(inputs: FileOpenInputs): FileOpen {
  const [conversionProgress, setConversionProgress] = useState<ConversionProgress | null>(null);
  const [convertingFileName, setConvertingFileName] = useState<string | null>(null);

  const [fileOpenContext] = useState<OpenFilesContext>(() => ({
    getSource: () => inputs.sourceRef.current,
    getRenderer: () => inputs.rendererRef.current,
    setStatus: inputs.setStatus,
    reportError: inputs.reportError,
    setConversionProgress,
    setConvertingFileName,
    addLayerToList: (layer) => addLayerToList(inputs.layers, layer),
    nextLayerId: () => nextLayerId(inputs.layers),
    getTempDir: inputs.getTempDir,
    isMobile: inputs.isMobile,
    pointShape: inputs.pointShape,
    refreshOpfsStorageInfo: inputs.refreshOpfsStorageInfo,
    openLock: { busy: false },
    preview: inputs.preview,
  }));
  return { fileOpenContext, conversionProgress, convertingFileName };
}
