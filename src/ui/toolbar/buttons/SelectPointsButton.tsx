import { MousePointerClick } from "lucide-react";
import type { CopcViewerState } from "../../../state/useCopcViewer";
import type { LayerToolState } from "../../../state/useLayerTool";
import { ToolbarButton } from "../ToolbarButton";
import { hasPointCloud, isPreviewSelected, isToolRunning, PREVIEW_BLOCKS_TOOL_TITLE } from "../toolbar-state";

interface Props {
  viewer: CopcViewerState;
  layerTool: LayerToolState;
}

export function SelectPointsButton({ viewer, layerTool }: Props) {
  const active = layerTool.mode === "select";
  const blockedByPreview = !active && isPreviewSelected(viewer);
  return (
    <ToolbarButton
      icon={MousePointerClick}
      label="カット"
      testId="cut-button"
      title={blockedByPreview ? PREVIEW_BLOCKS_TOOL_TITLE : "画面に多角形を描き、選んだレイヤーの中で多角形に映る点を新しいレイヤーにする（クリックで頂点、ダブルクリックか Enter で閉じる、Esc でやめる）"}
      active={active}
      disabled={(!active && (!hasPointCloud(viewer) || blockedByPreview)) || isToolRunning(viewer)}
      onClick={() => layerTool.toggle("select")}
    />
  );
}
