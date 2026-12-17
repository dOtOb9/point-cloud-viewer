import { MousePointerClick } from "lucide-react";
import { toggleLayerTool, type CanvasTools } from "../../../app/canvas-tools";
import type { CopcViewerState } from "../../../state/useCopcViewer";
import { useProgramModel } from "../../../state/useProgramModel";
import { ToolbarButton } from "../ToolbarButton";
import { hasPointCloud, isPreviewSelected, isToolRunning, PREVIEW_BLOCKS_TOOL_TITLE } from "../toolbar-state";

interface Props {
  viewer: CopcViewerState;
  tools: CanvasTools;
}

export function SelectPointsButton({ viewer, tools }: Props) {
  const active = useProgramModel(tools.layerTool).mode === "select";
  const blockedByPreview = !active && isPreviewSelected(viewer);
  return (
    <ToolbarButton
      icon={MousePointerClick}
      label="カット"
      testId="cut-button"
      title={blockedByPreview ? PREVIEW_BLOCKS_TOOL_TITLE : "画面に多角形を描き、選んだレイヤーの中で多角形に映る点を新しいレイヤーにする（クリックで頂点、ダブルクリックか Enter で閉じる、Esc でやめる）"}
      active={active}
      disabled={(!active && (!hasPointCloud(viewer) || blockedByPreview)) || isToolRunning(viewer)}
      onClick={() => toggleLayerTool(tools, "select")}
    />
  );
}
