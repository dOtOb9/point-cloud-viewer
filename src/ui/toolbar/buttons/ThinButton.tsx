import { Rows3 } from "lucide-react";
import type { LayerSelection } from "../../../app/layer-operations";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudLayer } from "../toolbar-state";

interface Props {
  selection: LayerSelection;
  toolRunning: boolean;
  onOpen: () => void;
}

export function ThinButton({ selection, toolRunning, onOpen }: Props) {
  const layer = selectedPointCloudLayer(selection);
  const previewSelected = isPreviewSelected(selection);
  return (
    <ToolbarButton
      icon={Rows3}
      label="間引き"
      title={
        previewSelected
          ? PREVIEW_BLOCKS_TOOL_TITLE
          : layer
          ? "選んだ点群レイヤーの点を、グリッドまたはボクセルごとに1点へ減らした新しいレイヤーを作る"
          : "レイヤー欄で点群のレイヤーを選ぶと、間引きできる"
      }
      disabled={!layer || previewSelected || toolRunning}
      onClick={onOpen}
      testId="thin-button"
    />
  );
}
