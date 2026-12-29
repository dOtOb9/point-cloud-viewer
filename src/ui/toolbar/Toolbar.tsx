import type { LayerContext } from "../../app/layer-operations";
import type { FileOpen } from "../../state/useFileOpen";
import { useLayerSelection } from "../../state/useLayerSelection";
import type { PointCloudTools } from "../../state/usePointCloudTools";
import type { ViewerStatus } from "../../state/viewer-status";
import type { CanvasTools } from "../../app/canvas-tools";
import { useNarrowViewport } from "../../state/useNarrowViewport";
import type { PluginHostCore } from "../../core/plugin-host";
import { glassSurfaceClass } from "../common/glass";
import { PluginRibbonItems } from "../plugins/PluginRibbonItems";
import { FilterButton } from "./buttons/FilterButton";
import { ThinButton } from "./buttons/ThinButton";
import { DtmButton } from "./buttons/DtmButton";
import { MeasureButton } from "./buttons/MeasureButton";
import { MergeLayersButton } from "./buttons/MergeLayersButton";
import { OpenFileButton } from "./buttons/OpenFileButton";
import { RasterizeButton } from "./buttons/RasterizeButton";
import { SectionButton } from "./buttons/SectionButton";
import { SelectPointsButton } from "./buttons/SelectPointsButton";
import { SettingsButton } from "./buttons/SettingsButton";
import { ToolbarSeparator } from "./ToolbarSeparator";
import { useToolbarDragScroll } from "./useToolbarDragScroll";

interface Props {
  status: ViewerStatus;
  fileOpen: FileOpen;
  layers: LayerContext;
  tools: PointCloudTools;
  glassEnabled: boolean;
  onOpenSettings: () => void;
  canvasTools: CanvasTools;
  onOpenRaster: () => void;
  onOpenThin: () => void;
  onOpenFilter: () => void;
  onOpenDtm: () => void;
  pluginHost: PluginHostCore;
}

export function Toolbar({ status, fileOpen, layers, tools, glassEnabled, onOpenSettings, canvasTools, onOpenRaster, onOpenThin, onOpenFilter, onOpenDtm, pluginHost }: Props) {
  const narrow = useNarrowViewport();
  const selection = useLayerSelection(layers);
  const toolRunning = tools.toolProgress !== null;
  const { ref, onClickCapture } = useToolbarDragScroll();
  const placement = narrow ? "inset-x-0 top-0" : "inset-x-3 top-3 rounded-2xl";

  return (
    <div
      ref={ref}
      onClickCapture={onClickCapture}
      data-testid="ribbon"
      className={`pointer-events-auto absolute ${placement} z-20 flex flex-nowrap items-stretch gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain border-t-[3px] border-t-primary px-3 py-2 shadow-lg select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${glassSurfaceClass(glassEnabled)}`}
    >
      <OpenFileButton status={status} fileOpenContext={fileOpen.fileOpenContext} />
      <PluginRibbonItems host={pluginHost} group="file" />
      <ToolbarSeparator />
      <PluginRibbonItems host={pluginHost} group="view" />
      <ToolbarSeparator />
      <MeasureButton kind="distance" selection={selection} tools={canvasTools} />
      <MeasureButton kind="height" selection={selection} tools={canvasTools} />
      <MeasureButton kind="area" selection={selection} tools={canvasTools} />
      <SelectPointsButton selection={selection} toolRunning={toolRunning} tools={canvasTools} />
      <SectionButton selection={selection} toolRunning={toolRunning} tools={canvasTools} />
      <MergeLayersButton selection={selection} toolRunning={toolRunning} toolContext={tools.toolContext} />
      <RasterizeButton selection={selection} toolRunning={toolRunning} onOpen={onOpenRaster} />
      <ThinButton selection={selection} toolRunning={toolRunning} onOpen={onOpenThin} />
      <FilterButton selection={selection} toolRunning={toolRunning} onOpen={onOpenFilter} />
      <DtmButton selection={selection} toolRunning={toolRunning} onOpen={onOpenDtm} />
      <ToolbarSeparator />
      <SettingsButton onOpenSettings={onOpenSettings} />
    </div>
  );
}
