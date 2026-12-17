import { Slice } from "lucide-react";
import { toggleLayerTool, type CanvasTools } from "../../../app/canvas-tools";
import type { LayerSelection } from "../../../app/layer-operations";
import { useProgramModel } from "../../../state/useProgramModel";
import { ToolbarButton } from "../ToolbarButton";
import { hasPointCloud, isPreviewSelected, PREVIEW_BLOCKS_TOOL_TITLE } from "../toolbar-state";

interface Props {
  selection: LayerSelection;
  toolRunning: boolean;
  tools: CanvasTools;
}

export function SectionButton({ selection, toolRunning, tools }: Props) {
  const active = useProgramModel(tools.layerTool).mode === "section";
  const blockedByPreview = !active && isPreviewSelected(selection);
  return (
    <ToolbarButton
      icon={Slice}
      label="断面"
      testId="section-button"
      title={blockedByPreview ? PREVIEW_BLOCKS_TOOL_TITLE : "点群の上の2点をクリックして線を引き、その線に沿った板の中の点を新しいレイヤーにする"}
      active={active}
      disabled={(!active && (!hasPointCloud(selection) || blockedByPreview)) || toolRunning}
      onClick={() => toggleLayerTool(tools, "section")}
    />
  );
}
