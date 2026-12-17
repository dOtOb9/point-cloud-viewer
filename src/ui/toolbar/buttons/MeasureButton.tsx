import { Hexagon, MoveVertical, Ruler, type LucideIcon } from "lucide-react";
import type { MeasureKind } from "../../../state/measure";
import { toggleMeasure, type CanvasTools } from "../../../app/canvas-tools";
import type { LayerSelection } from "../../../app/layer-operations";
import { useProgramModel } from "../../../state/useProgramModel";
import { ToolbarButton } from "../ToolbarButton";
import { hasPointCloud, isPreviewSelected, PREVIEW_BLOCKS_TOOL_TITLE } from "../toolbar-state";

const MEASURE_BUTTONS: Record<MeasureKind, { icon: LucideIcon; label: string; title: string }> = {
  distance: { icon: Ruler, label: "距離", title: "2点をクリックして距離を測る（結果は計測レイヤーになる）" },
  height: { icon: MoveVertical, label: "高さ", title: "2点をクリックして高さの差を測る（結果は計測レイヤーになる）" },
  area: { icon: Hexagon, label: "面積", title: "頂点をクリックして面積を測る。ダブルクリックか Enter で閉じる（結果は計測レイヤーになる）" },
};

interface Props {
  kind: MeasureKind;
  selection: LayerSelection;
  tools: CanvasTools;
}

export function MeasureButton({ kind, selection, tools }: Props) {
  const { icon, label, title } = MEASURE_BUTTONS[kind];
  const active = useProgramModel(tools.measure).mode === kind;
  const blockedByPreview = !active && isPreviewSelected(selection);
  return (
    <ToolbarButton
      icon={icon}
      label={label}
      title={blockedByPreview ? PREVIEW_BLOCKS_TOOL_TITLE : title}
      active={active}
      disabled={!active && (!hasPointCloud(selection) || blockedByPreview)}
      onClick={() => toggleMeasure(tools, kind)}
    />
  );
}
