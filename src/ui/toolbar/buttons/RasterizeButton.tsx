import { Grid3x3 } from "lucide-react";
import type { CopcViewerState } from "../../../state/useCopcViewer";
import { ToolbarButton } from "../ToolbarButton";
import { isPreviewSelected, isToolRunning, PREVIEW_BLOCKS_TOOL_TITLE, selectedPointCloudLayer } from "../toolbar-state";

interface Props {
  viewer: CopcViewerState;
  onOpen: () => void;
}

export function RasterizeButton({ viewer, onOpen }: Props) {
  const layer = selectedPointCloudLayer(viewer);
  const previewSelected = isPreviewSelected(viewer);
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
      disabled={!layer || previewSelected || isToolRunning(viewer)}
      onClick={onOpen}
    />
  );
}
