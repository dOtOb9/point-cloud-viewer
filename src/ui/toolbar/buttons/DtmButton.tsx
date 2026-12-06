import { Mountain } from "lucide-react";
import type { CopcViewerState } from "../../../state/useCopcViewer";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, isToolRunning, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudLayer } from "../toolbar-state";

interface Props {
  viewer: CopcViewerState;
  onOpen: () => void;
}

export function DtmButton({ viewer, onOpen }: Props) {
  const layer = selectedPointCloudLayer(viewer);
  const previewSelected = isPreviewSelected(viewer);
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
      disabled={!layer || previewSelected || isToolRunning(viewer)}
      onClick={onOpen}
      testId="dtm-button"
    />
  );
}
