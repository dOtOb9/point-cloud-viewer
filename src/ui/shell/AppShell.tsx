import { useState } from "react";
import { useCopcViewer } from "../../state/useCopcViewer";
import { useLayerSelection } from "../../state/useLayerSelection";
import { getLocalStorage } from "../../state/setting-storage";
import { useTheme } from "../../state/useTheme";
import { useFileDrop } from "../../state/useFileDrop";
import { useUpdateCheck } from "../../state/useUpdateCheck";
import { useWebGpuSupport } from "../../state/useWebGpuSupport";
import { defaultRenderSettings, readDeviceProfileInput } from "../../renderer/device-profile";
import { useBackButton } from "../../state/useBackButton";
import { useCanvasTools } from "../../state/useCanvasTools";
import { useProgramModel } from "../../state/useProgramModel";
import { MeasureHud } from "../tools/MeasureHud";
import { MeasureOverlay } from "../tools/MeasureOverlay";
import { SectionLineOverlay } from "../section/SectionLineOverlay";
import { LayerToolOverlay } from "../tools/LayerToolOverlay";
import { SectionDialog } from "../tools/SectionDialog";
import { SectionPanel } from "../section/SectionPanel";
import { RasterWindow } from "../tools/RasterWindow";
import { ThinDialog } from "../tools/ThinDialog";
import { FilterDialog } from "../tools/FilterDialog";
import { DtmDialog } from "../tools/DtmDialog";
import { openRasterWindow } from "../../app/raster-window";
import { useRasterWindow } from "../../state/useRasterWindow";
import { selectedPointCloudLayer } from "../toolbar/toolbar-state";
import { ToolProgressDialog } from "../tools/ToolProgressDialog";
import { ViewerPanel } from "./ViewerPanel";
import { ConversionDialog } from "../dialogs/ConversionDialog";
import { ErrorDialog } from "../dialogs/ErrorDialog";
import { ExitDialog } from "../dialogs/ExitDialog";
import { exitApp } from "../../datasource/tauri";
import { glassSurfaceClass } from "../common/glass";
import { LayerPanel } from "../layers/LayerPanel";
import { Toolbar } from "../toolbar/Toolbar";
import { SettingsModal } from "../settings/SettingsModal";
import { StatusBar } from "../status/StatusBar";
import { UnsupportedDeviceScreen } from "./UnsupportedDeviceScreen";
import { UpdateNotice } from "../status/UpdateNotice";
import { builtinPlugins } from "../../plugins/builtin";
import { usePluginHost } from "../plugins/usePluginHost";
import { PluginCornerItems } from "../plugins/PluginCornerItems";
import { PluginDialogs } from "../plugins/PluginDialogs";
import { PreviewRemovalDialog } from "../layers/PreviewRemovalDialog";
import { hasConvertingPreview } from "../../app/preview-layer";
import { dialogChanges, sameWatchedForDialogs, type WatchedForDialogs } from "../../app/shell-dialogs";

function layerPanelStartsOpen(): boolean {
  return !(typeof matchMedia === "function" && matchMedia("(max-width: 767px)").matches);
}

export function AppShell() {
  const [canvasRef, viewer] = useCopcViewer();
  const selection = useLayerSelection(viewer.layers);
  const theme = useTheme();
  const webGpuSupport = useWebGpuSupport();
  const update = useUpdateCheck();
  const pluginHost = usePluginHost(builtinPlugins, { reportError: viewer.errors.reportError, view: viewer.viewContext, storage: getLocalStorage() });
  const canvasTools = useCanvasTools({ viewer, canvasRef });
  const askingToExit = useBackButton({ canvasTools, layers: viewer.layers, preview: viewer.preview });

  const [layerOpen, setLayerOpen] = useState(layerPanelStartsOpen);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [thinFilterDialog, setThinFilterDialog] = useState<"thin" | "filter" | null>(null);
  const [dtmDialogOpen, setDtmDialogOpen] = useState(false);
  const raster = useRasterWindow(viewer.tools.toolContext);
  const dragging = useFileDrop(viewer.fileOpen.fileOpenContext);
  const [conversionDialogOpen, setConversionDialogOpen] = useState(false);
  const [toolDialogOpen, setToolDialogOpen] = useState(true);
  const toolRunning = viewer.tools.toolProgress !== null;
  const [errorDialogMode, setErrorDialogMode] = useState<"current" | "history" | null>(null);

  const viewerError = viewer.status.kind === "error" ? viewer.status.message : null;
  const previewModel = useProgramModel(viewer.preview);
  const dialogView = { converting: viewer.status.kind === "converting", convertingPreviewShown: hasConvertingPreview(previewModel) };
  const watched: WatchedForDialogs = { toolRunning, errorCount: viewer.errors.gpuErrors.length, error: viewerError, dialogView };
  const [prevWatched, setPrevWatched] = useState(watched);
  if (!sameWatchedForDialogs(prevWatched, watched)) {
    setPrevWatched(watched);
    const changes = dialogChanges(prevWatched, watched);
    if (changes.conversion !== "keep") setConversionDialogOpen(changes.conversion === "open");
    if (changes.showCurrentErrors) setErrorDialogMode("current");
    if (changes.showToolProgress) setToolDialogOpen(true);
  }

  const [glassEnabled] = useState(() => defaultRenderSettings(readDeviceProfileInput()).glassEnabled);

  if (webGpuSupport.status === "done" && !webGpuSupport.result.supported) {
    return <UnsupportedDeviceScreen reason={webGpuSupport.result.reason} />;
  }

  const openRunningOrDone = viewer.status.kind !== "error" && viewer.status.kind !== "idle";
  const conversionFinished = selection.selectedLayer?.conversionBreakdownText != null && openRunningOrDone;
  const conversionDialogVisible = conversionDialogOpen && (viewer.status.kind === "converting" || conversionFinished);

  const closeErrorDialog = () => {
    if (errorDialogMode === "current") {
      for (const e of viewer.errors.gpuErrors) viewer.errors.dismissGpuError(e.id);
    }
    setErrorDialogMode(null);
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <ViewerPanel canvasRef={canvasRef} />
      <MeasureOverlay layers={viewer.layers} tools={canvasTools} canvasRef={canvasRef} />
      <SectionLineOverlay layers={viewer.layers} section={viewer.section} getViewSnapshot={viewer.getViewSnapshot} canvasRef={canvasRef} />
      <MeasureHud tools={canvasTools} glassEnabled={glassEnabled} />
      <LayerToolOverlay tools={canvasTools} canvasRef={canvasRef} glassEnabled={glassEnabled} />

      <Toolbar
        status={viewer.status}
        fileOpen={viewer.fileOpen}
        layers={viewer.layers}
        tools={viewer.tools}
        glassEnabled={glassEnabled}
        onOpenSettings={() => setSettingsOpen(true)}
        canvasTools={canvasTools}
        onOpenRaster={() => {
          const layer = selectedPointCloudLayer(selection);
          if (layer) void openRasterWindow(raster.context, layer.id);
        }}
        onOpenThin={() => setThinFilterDialog("thin")}
        onOpenFilter={() => setThinFilterDialog("filter")}
        onOpenDtm={() => setDtmDialogOpen(true)}
        pluginHost={pluginHost}
      />

      <LayerPanel
        layers={viewer.layers}
        preview={viewer.preview}
        status={viewer.status}
        display={viewer.display}
        toolContext={viewer.tools.toolContext}
        isBrowser={viewer.isBrowser}
        open={layerOpen}
        onToggleOpen={() => setLayerOpen((v) => !v)}
        glassEnabled={glassEnabled}
        pluginHost={pluginHost}
      />

      <PluginCornerItems host={pluginHost} layerPanelOpen={layerOpen} sectionPanelOpen={viewer.section.sectionView.openLayerId !== null} />

      <StatusBar
        status={viewer.status}
        fileOpen={viewer.fileOpen}
        layers={viewer.layers}
        display={viewer.display}
        toolProgress={viewer.tools.toolProgress}
        errorHistory={viewer.errors.errorHistory}
        glassEnabled={glassEnabled}
        onOpenErrorLog={() => setErrorDialogMode("history")}
        onOpenConversion={() => setConversionDialogOpen(true)}
        toolDialogCollapsed={!toolDialogOpen}
        onOpenToolProgress={() => setToolDialogOpen(true)}
        pluginHost={pluginHost}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        update={update}
        display={viewer.display}
        opfs={viewer.opfs}
        tempDirSetting={viewer.tempDirSetting}
        isBrowser={viewer.isBrowser}
      />

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/40">
          <p className={`rounded-2xl ${glassSurfaceClass(glassEnabled)} px-6 py-4 text-lg font-semibold shadow-2xl`}>
            ここにドロップして開く
          </p>
        </div>
      )}

      <SectionDialog layers={viewer.layers} tools={canvasTools} />
      <SectionPanel layers={viewer.layers} section={viewer.section} glassEnabled={glassEnabled} />
      <RasterWindow layers={viewer.layers} toolRunning={toolRunning} holder={raster} />
      {thinFilterDialog === "thin" && <ThinDialog layers={viewer.layers} toolContext={viewer.tools.toolContext} onClose={() => setThinFilterDialog(null)} />}
      {thinFilterDialog === "filter" && <FilterDialog layers={viewer.layers} toolContext={viewer.tools.toolContext} onClose={() => setThinFilterDialog(null)} />}
      {dtmDialogOpen && <DtmDialog layers={viewer.layers} toolContext={viewer.tools.toolContext} onClose={() => setDtmDialogOpen(false)} />}
      <ToolProgressDialog tools={viewer.tools} open={toolDialogOpen} onCollapse={() => setToolDialogOpen(false)} />
      <PluginDialogs host={pluginHost} />

      <ConversionDialog status={viewer.status} fileOpen={viewer.fileOpen} open={conversionDialogVisible} onClose={() => setConversionDialogOpen(false)} />
      <PreviewRemovalDialog preview={viewer.preview} />
      <ExitDialog asking={askingToExit} onExit={() => void exitApp()} />

      <UpdateNotice update={update} glassEnabled={glassEnabled} />

      <ErrorDialog
        open={errorDialogMode !== null}
        mode={errorDialogMode ?? "current"}
        onClose={closeErrorDialog}
        onShowHistory={() => setErrorDialogMode("history")}
        current={viewer.errors.gpuErrors}
        history={viewer.errors.errorHistory}
        viewerError={viewerError}
      />
    </div>
  );
}
