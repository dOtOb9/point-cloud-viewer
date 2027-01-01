import { useState } from "react";
import { pluginLayersOf } from "../../app/plugin-layers";
import { pluginToolsOf, pluginUnitsOf } from "../../app/plugin-tools";
import { conversionDialogVisible, setConversionOpen, setSettingsOpen } from "../../app/shell-dialogs";
import { builtinPlugins } from "../../plugins/builtin";
import { defaultRenderSettings, readDeviceProfileInput } from "../../renderer/device-profile";
import { getLocalStorage } from "../../state/setting-storage";
import { useBackButton } from "../../state/useBackButton";
import { useCanvasTools } from "../../state/useCanvasTools";
import { useCopcViewer } from "../../state/useCopcViewer";
import { getDisplayUnit } from "../../state/useDisplayUnit";
import { getDtmOutput } from "../../state/useDtmOutput";
import { useFileDrop } from "../../state/useFileDrop";
import { useLayerSelection } from "../../state/useLayerSelection";
import { useRasterWindow } from "../../state/useRasterWindow";
import { useShellDialogs } from "../../state/useShellDialogs";
import { useStore } from "../../state/useStore";
import { useTheme } from "../../state/useTheme";
import { useUpdateCheck } from "../../state/useUpdateCheck";
import { useWebGpuSupport } from "../../state/useWebGpuSupport";
import { ConversionDialog } from "../dialogs/ConversionDialog";
import { ExitDialog } from "../dialogs/ExitDialog";
import { LayerPanel } from "../layers/LayerPanel";
import { PreviewRemovalDialog } from "../layers/PreviewRemovalDialog";
import { PluginCornerItems } from "../plugins/PluginCornerItems";
import { PluginDialogs } from "../plugins/PluginDialogs";
import { usePluginHost } from "../plugins/usePluginHost";
import { SectionLineOverlay } from "../section/SectionLineOverlay";
import { SettingsModal } from "../settings/SettingsModal";
import { StatusBar } from "../status/StatusBar";
import { UpdateNotice } from "../status/UpdateNotice";
import { Toolbar } from "../toolbar/Toolbar";
import { LayerToolOverlay } from "../tools/LayerToolOverlay";
import { MeasureHud } from "../tools/MeasureHud";
import { MeasureOverlay } from "../tools/MeasureOverlay";
import { DropHint } from "./DropHint";
import { ToolWindows } from "./ToolWindows";
import { UnsupportedDeviceScreen } from "./UnsupportedDeviceScreen";
import { ViewerErrorDialog } from "./ViewerErrorDialog";
import { ViewerPanel } from "./ViewerPanel";

function layerPanelStartsOpen(): boolean {
  return !(typeof matchMedia === "function" && matchMedia("(max-width: 767px)").matches);
}

export function AppShell() {
  const [canvasRef, viewer] = useCopcViewer();
  const { selectedLayer } = useLayerSelection(viewer.layers);
  const theme = useTheme();
  const webGpuSupport = useWebGpuSupport();
  const update = useUpdateCheck();
  const pluginHost = usePluginHost(builtinPlugins, {
    reportError: viewer.errors.reportError,
    view: viewer.viewContext,
    layers: pluginLayersOf(viewer.tools.toolContext, viewer.layers.state, viewer.layers.extraSelectedIds),
    tools: pluginToolsOf(viewer.tools.toolContext, viewer.tools.progress, { getDisplayUnit, getDtmOutput }),
    units: pluginUnitsOf(viewer.layers.state, getDisplayUnit),
    storage: getLocalStorage(),
  });
  const canvasTools = useCanvasTools({ viewer, canvasRef });
  const backButton = useBackButton({ canvasTools, layers: viewer.layers, getStatus: viewer.getStatus });
  const raster = useRasterWindow(viewer.tools.toolContext);
  const dragging = useFileDrop(viewer.fileOpen.fileOpenContext);
  const dialogs = useShellDialogs(viewer);
  const { settingsOpen, conversionOpen } = useStore(dialogs.state);
  const [layerOpen, setLayerOpen] = useState(layerPanelStartsOpen);
  const [glassEnabled] = useState(() => defaultRenderSettings(readDeviceProfileInput()).glassEnabled);

  if (webGpuSupport.status === "done" && !webGpuSupport.result.supported) {
    return <UnsupportedDeviceScreen reason={webGpuSupport.result.reason} />;
  }

  return (
    <div className="inside-system-bars fixed overflow-hidden bg-black">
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
        canvasTools={canvasTools}
        raster={raster.context}
        dialogs={dialogs}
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
        dialogs={dialogs}
        pluginHost={pluginHost}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(dialogs, false)}
        theme={theme}
        update={update}
        display={viewer.display}
        opfs={viewer.opfs}
        convertedFiles={viewer.convertedFiles}
        tempDirSetting={viewer.tempDirSetting}
        isBrowser={viewer.isBrowser}
      />
      {dragging && <DropHint glassEnabled={glassEnabled} />}
      <ToolWindows viewer={viewer} canvasTools={canvasTools} raster={raster} dialogs={dialogs} glassEnabled={glassEnabled} />
      <PluginDialogs host={pluginHost} />
      <ConversionDialog
        status={viewer.status}
        fileOpen={viewer.fileOpen}
        open={conversionDialogVisible(conversionOpen, viewer.status, selectedLayer?.conversionBreakdownText)}
        onClose={() => setConversionOpen(dialogs, false)}
      />
      <PreviewRemovalDialog preview={viewer.preview} />
      <ExitDialog asking={backButton.askingToExit} onExit={backButton.exit} />
      <UpdateNotice update={update} glassEnabled={glassEnabled} />
      <ViewerErrorDialog status={viewer.status} errors={viewer.errors} dialogs={dialogs} />
    </div>
  );
}
