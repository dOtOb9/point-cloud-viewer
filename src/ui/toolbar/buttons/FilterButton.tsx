import { Filter } from "lucide-react";
import type { CopcViewerState } from "../../../state/useCopcViewer";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, isToolRunning, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudLayer } from "../toolbar-state";

interface Props {
  viewer: CopcViewerState;
  onOpen: () => void;
}

export function FilterButton({ viewer, onOpen }: Props) {
  const layer = selectedPointCloudLayer(viewer);
  const previewSelected = isPreviewSelected(viewer);
  return (
    <ToolbarButton
      icon={Filter}
      label="フィルタ"
      title={
        previewSelected
          ? PREVIEW_BLOCKS_TOOL_TITLE
          : layer
          ? "選んだ点群レイヤーから、まわりに点が少ない点（外れ値）を除いた新しいレイヤーを作る"
          : "レイヤー欄で点群のレイヤーを選ぶと、フィルタできる"
      }
      disabled={!layer || previewSelected || isToolRunning(viewer)}
      onClick={onOpen}
      testId="filter-button"
    />
  );
}
