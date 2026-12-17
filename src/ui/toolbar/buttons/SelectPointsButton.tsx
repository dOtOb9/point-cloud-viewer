import { MousePointerClick } from "lucide-react";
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

export function SelectPointsButton({ selection, toolRunning, tools }: Props) {
  const active = useProgramModel(tools.layerTool).mode === "select";
  const blockedByPreview = !active && isPreviewSelected(selection);
  return (
    <ToolbarButton
      icon={MousePointerClick}
      label="カット"
      testId="cut-button"
      title={blockedByPreview ? PREVIEW_BLOCKS_TOOL_TITLE : "画面に多角形を描き、選んだレイヤーの中で多角形に映る点を新しいレイヤーにする（クリックで頂点、ダブルクリックか Enter で閉じる、Esc でやめる）"}
      active={active}
      disabled={(!active && (!hasPointCloud(selection) || blockedByPreview)) || toolRunning}
      onClick={() => toggleLayerTool(tools, "select")}
    />
  );
}
