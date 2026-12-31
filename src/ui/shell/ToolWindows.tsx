import type { CanvasTools } from "../../app/canvas-tools";
import { closeToolForm, setToolProgressOpen, type ShellDialogsContext } from "../../app/shell-dialogs";
import type { RasterWindow as RasterWindowHolder } from "../../state/useRasterWindow";
import { useStore } from "../../state/useStore";
import type { CopcViewerState } from "../../state/viewer-types";
import { SectionPanel } from "../section/SectionPanel";
import { DtmDialog } from "../tools/DtmDialog";
import { FilterDialog } from "../tools/FilterDialog";
import { RasterWindow } from "../tools/RasterWindow";
import { SectionDialog } from "../tools/SectionDialog";
import { ThinDialog } from "../tools/ThinDialog";
import { ToolProgressDialog } from "../tools/ToolProgressDialog";

interface Props {
  viewer: CopcViewerState;
  canvasTools: CanvasTools;
  raster: RasterWindowHolder;
  dialogs: ShellDialogsContext;
  glassEnabled: boolean;
}

export function ToolWindows({ viewer: { layers, section, tools }, canvasTools, raster, dialogs, glassEnabled }: Props) {
  const { toolForm, toolProgressOpen } = useStore(dialogs.state);
  const form = { layers, toolContext: tools.toolContext, onClose: () => closeToolForm(dialogs) };
  return (
    <>
      <SectionDialog layers={layers} tools={canvasTools} />
      <SectionPanel layers={layers} section={section} glassEnabled={glassEnabled} />
      <RasterWindow layers={layers} toolRunning={tools.toolProgress !== null} holder={raster} />
      {toolForm === "thin" && <ThinDialog {...form} />}
      {toolForm === "filter" && <FilterDialog {...form} />}
      {toolForm === "dtm" && <DtmDialog {...form} />}
      <ToolProgressDialog tools={tools} open={toolProgressOpen} onCollapse={() => setToolProgressOpen(dialogs, false)} />
    </>
  );
}
