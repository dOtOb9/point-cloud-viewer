import { Grid3x3 } from "lucide-react";
import type { LayerSelection } from "../../../app/layer-operations";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudLayer } from "../toolbar-state";

interface Props {
  selection: LayerSelection;
  toolRunning: boolean;
  onOpen: () => void;
}

export function RasterizeButton({ selection, toolRunning, onOpen }: Props) {
  const layer = selectedPointCloudLayer(selection);
  const previewSelected = isPreviewSelected(selection);
  return (
    <ToolbarButton
      icon={Grid3x3}
      label="ラスタ化"
      testId="raster-button"
      title={
        previewSelected
          ? PREVIEW_BLOCKS_TOOL_TITLE
          : layer
          ? "選んだ点群レイヤーを、セルごとの値（色・高さ・点数・強度）のラスタ画像（GeoTIFF）にする。ウィンドウでプレビューを見ながら設定できる"
          : "レイヤー欄で点群のレイヤーを選ぶと、ラスタ化できる"
      }
      disabled={!layer || previewSelected || toolRunning}
      onClick={onOpen}
    />
  );
}
