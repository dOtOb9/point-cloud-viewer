import { useState, type RefObject } from "react";
import { addLayerToList, nextLayerId, type LayerContext } from "../app/layer-operations";
import type { OpenFilesContext } from "../app/open-files";
import type { ConversionProgress } from "../datasource/conversion-dto";
import type { DataSource } from "../datasource/DataSource";
import type { PointCloudRenderer } from "../renderer/point-cloud-renderer";

export type FileOpenInputs = Pick<
  OpenFilesContext,
  "setStatus" | "reportError" | "isMobile" | "pointShape" | "refreshOpfsStorageInfo" | "preview"
> & {
  layers: LayerContext;
  rendererRef: RefObject<PointCloudRenderer | null>;
  sourceRef: RefObject<DataSource | null>;
  tempDir: string | null;
};

export interface FileOpen {
  fileOpenContext: OpenFilesContext;
  conversionProgress: ConversionProgress | null;
  convertingFileName: string | null;
}

export function useFileOpen(inputs: FileOpenInputs): FileOpen {
  const [conversionProgress, setConversionProgress] = useState<ConversionProgress | null>(null);
  const [convertingFileName, setConvertingFileName] = useState<string | null>(null);
  const [openLock] = useState(() => ({ busy: false }));

  const fileOpenContext: OpenFilesContext = {
    getSource: () => inputs.sourceRef.current,
    getRenderer: () => inputs.rendererRef.current,
    setStatus: inputs.setStatus,
    reportError: inputs.reportError,
    setConversionProgress,
    setConvertingFileName,
    addLayerToList: (layer) => addLayerToList(inputs.layers, layer),
    nextLayerId: () => nextLayerId(inputs.layers),
    tempDir: inputs.tempDir,
    isMobile: inputs.isMobile,
    pointShape: inputs.pointShape,
    refreshOpfsStorageInfo: inputs.refreshOpfsStorageInfo,
    openLock,
    preview: inputs.preview,
  };
  return { fileOpenContext, conversionProgress, convertingFileName };
}
