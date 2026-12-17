import { Mountain } from "lucide-react";
import type { LayerSelection } from "../../../app/layer-operations";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudLayer } from "../toolbar-state";

interface Props {
  selection: LayerSelection;
  toolRunning: boolean;
  onOpen: () => void;
}

export function DtmButton({ selection, toolRunning, onOpen }: Props) {
  const layer = selectedPointCloudLayer(selection);
  const previewSelected = isPreviewSelected(selection);
  return (
    <ToolbarButton
      icon={Mountain}
      label="DTM"
      title={
        previewSelected
          ? PREVIEW_BLOCKS_TOOL_TITLE
          : layer
          ? "選んだ点群レイヤーの地表を判定した新しいレイヤーと、地表の標高モデル（DTM）のファイルを作る"
          : "レイヤー欄で点群のレイヤーを選ぶと、DTM を作れる"
      }
      disabled={!layer || previewSelected || toolRunning}
      onClick={onOpen}
      testId="dtm-button"
    />
  );
}
