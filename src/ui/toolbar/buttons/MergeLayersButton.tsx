import { Layers } from "lucide-react";
import { mergeSelectedLayers } from "../../../app/point-cloud-tools";
import type { CopcViewerState } from "../../../state/useCopcViewer";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, isToolRunning, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudCount } from "../toolbar-state";

export function MergeLayersButton({ viewer }: { viewer: CopcViewerState }) {
  const count = selectedPointCloudCount(viewer);
  const previewSelected = isPreviewSelected(viewer);
  return (
    <ToolbarButton
      icon={Layers}
      label="合成"
      testId="merge-button"
      title={
        previewSelected
          ? PREVIEW_BLOCKS_TOOL_TITLE
          : count >= 2
          ? `選んだ${count}つの点群レイヤーを1つに合成した新しいレイヤーを作る`
          : "レイヤー欄で Ctrl か Shift を押しながら2つ以上の点群レイヤーを選ぶと、合成できる"
      }
      disabled={count < 2 || previewSelected || isToolRunning(viewer)}
      onClick={() => void mergeSelectedLayers(viewer.toolContext)}
    />
  );
}
