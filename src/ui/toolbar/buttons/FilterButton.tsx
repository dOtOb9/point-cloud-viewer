import { Filter } from "lucide-react";
import type { LayerSelection } from "../../../app/layer-operations";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudLayer } from "../toolbar-state";

interface Props {
  selection: LayerSelection;
  toolRunning: boolean;
  onOpen: () => void;
}

export function FilterButton({ selection, toolRunning, onOpen }: Props) {
  const layer = selectedPointCloudLayer(selection);
  const previewSelected = isPreviewSelected(selection);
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
      disabled={!layer || previewSelected || toolRunning}
      onClick={onOpen}
      testId="filter-button"
    />
  );
}
