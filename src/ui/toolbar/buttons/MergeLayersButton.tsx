import { Layers } from "lucide-react";
import type { LayerSelection } from "../../../app/layer-operations";
import { mergeSelectedLayers, type PointCloudToolsContext } from "../../../app/point-cloud-tools";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudCount } from "../toolbar-state";

interface Props {
  selection: LayerSelection;
  toolRunning: boolean;
  toolContext: PointCloudToolsContext;
}

export function MergeLayersButton({ selection, toolRunning, toolContext }: Props) {
  const count = selectedPointCloudCount(selection);
  const previewSelected = isPreviewSelected(selection);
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
          : "レイヤー欄で2つ以上の点群レイヤーを選ぶと、合成できる（Ctrl か Shift を押しながらクリック。タッチでは長押しして「一緒に選ぶ」）"
      }
      disabled={count < 2 || previewSelected || toolRunning}
      onClick={() => void mergeSelectedLayers(toolContext)}
    />
  );
}
