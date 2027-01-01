import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { addOpenedLayer } from "../app/open-files";
import { setLayerFoundClasses } from "../app/layer-operations";
import { createStore } from "../app/store";
import { followSelectedLayer } from "../app/section-view";
import { createViewContext, syncViewWithLayers } from "../app/view";
import { receiveFrameStats } from "../app/frame-stats";
import { isTauriEnvironment } from "../datasource/api/environment";
import type { DataSource } from "../datasource/api/DataSource";
import type { ClassSet } from "../renderer/classification-set";
import type { PointCloudRenderer, RenderStats } from "../renderer/point-cloud-renderer";
import { useConvertedFiles } from "./useConvertedFiles";
import { useDisplayContext } from "./useDisplayContext";
import { useErrorLog } from "./useErrorLog";
import { useFileOpen } from "./useFileOpen";
import { useLayerContext } from "./useLayerContext";
import { useLayerSelection } from "./useLayerSelection";
import { useOpfsStorage } from "./useOpfsStorage";
import { usePointCloudTools } from "./usePointCloudTools";
import { usePreviewProgram } from "./usePreviewProgram";
import { useRendererLifecycle } from "./useRendererLifecycle";
import { useSectionView } from "./useSectionView";
import { useStore } from "./useStore";
import { useTempDir } from "./useTempDir";
import type { CopcViewerState } from "./viewer-types";
import type { ViewerStatus } from "./viewer-status";

export type { CopcViewerState } from "./viewer-types";

export function useCopcViewer(): [RefObject<HTMLCanvasElement | null>, CopcViewerState] {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<PointCloudRenderer | null>(null);
  const sourceRef = useRef<DataSource | null>(null);
  const [statusStore] = useState(() => createStore<ViewerStatus>({ kind: "idle" }));
  const [setInitError] = useState(() => (message: string) => statusStore.set({ kind: "error", message }));
  const status = useStore(statusStore);
  const setStatus = statusStore.set;
  const [toolLock] = useState(() => ({ running: false }));
  const [viewContext] = useState(createViewContext);

  const errorLog = useErrorLog();
  const { display, deviceDefaults } = useDisplayContext({ rendererRef });
  const layers = useLayerContext({
    rendererRef,
    sourceRef,
    lastLayerRemoved: () => {
      if (statusStore.get().kind === "ready") setStatus({ kind: "idle" });
    },
    reportError: errorLog.reportError,
  });
  const selection = useLayerSelection(layers);
  const preview = usePreviewProgram({
    rendererRef,
    sourceRef,
    layers,
    reportError: errorLog.reportError,
    pointShape: deviceDefaults.pointShape,
  });
  const onStats = useCallback(
    (stats: RenderStats) => receiveFrameStats({ display, viewContext, preview, getRenderer: () => rendererRef.current }, stats),
    [display, viewContext, preview],
  );
  const onLayerClasses = useCallback((layerId: string, found: ClassSet) => setLayerFoundClasses(layers, layerId, found), [layers]);
  useRendererLifecycle(
    { canvasRef, rendererRef, sourceRef, viewContext },
    { onStats, reportError: errorLog.reportError, setError: setInitError, onLayerClasses },
  );
  useEffect(() => syncViewWithLayers(viewContext, selection.layers), [viewContext, selection.layers]);
  const opfs = useOpfsStorage(errorLog.reportError);
  const convertedFiles = useConvertedFiles(errorLog.reportError);
  const tempDirSetting = useTempDir();
  const fileOpen = useFileOpen({
    rendererRef,
    sourceRef,
    setStatus,
    reportError: errorLog.reportError,
    layers,
    getTempDir: tempDirSetting.getTempDir,
    isMobile: deviceDefaults.isMobile,
    pointShape: deviceDefaults.pointShape,
    refreshOpfsStorageInfo: opfs.refreshOpfsStorageInfo,
    preview,
  });
  const section = useSectionView({ sourceRef, layers, reportError: errorLog.reportError });
  useEffect(() => {
    followSelectedLayer(section.sectionContext, selection.selectedLayerId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run when the selection changes, not on every render
  }, [selection.selectedLayerId]);
  const tools = usePointCloudTools({
    rendererRef,
    sourceRef,
    toolLock,
    layers,
    viewContext,
    getTempDir: tempDirSetting.getTempDir,
    isMobile: deviceDefaults.isMobile,
    addOpenedLayer: (path, name, section) => addOpenedLayer(fileOpen.fileOpenContext, path, name, null, section),
    setStatus,
    reportError: errorLog.reportError,
  });

  const { reportError } = errorLog;
  const pickPoint = useCallback(
    async (cssX: number, cssY: number) => {
      try {
        return (await rendererRef.current?.pickPoint(cssX, cssY)) ?? null;
      } catch (e) {
        reportError(`計測の点を取れませんでした: ${String(e)}`);
        return null;
      }
    },
    [reportError],
  );
  const getViewSnapshot = useCallback(() => rendererRef.current?.getViewSnapshot() ?? null, []);
  const setDoubleTapFlyAllowed = useCallback((allowed: boolean) => rendererRef.current?.setDoubleTapFlyAllowed(allowed), []);

  const state: CopcViewerState = {
    status,
    getStatus: statusStore.get,
    fileOpen,
    layers,
    preview,
    tools,
    section,
    display,
    viewContext,
    errors: errorLog,
    opfs,
    convertedFiles,
    tempDirSetting,
    isBrowser: !isTauriEnvironment(),
    pickPoint,
    getViewSnapshot,
    setDoubleTapFlyAllowed,
  };
  return [canvasRef, state];
}
