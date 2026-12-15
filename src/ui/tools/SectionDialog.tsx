import { useState } from "react";
import { parsePositive, roundedText } from "../../app/number-input";
import type { CopcViewerState } from "../../state/useCopcViewer";
import type { LayerToolState } from "../../state/useLayerTool";
import { convertLength, lengthUnitsFor, unitSymbol, UNKNOWN_UNIT_NOTE } from "../../state/units";
import { useDisplayUnit } from "../../state/useDisplayUnit";
import { displayLengthToFile, heightRange } from "../../state/tool-math";
import type { SectionLinePreset } from "../../datasource/section-line";
import { NumberField } from "../dialogs/NumberField";
import { OptionRow } from "../dialogs/OptionRow";
import { Dialog } from "../dialogs/Dialog";
import { DIALOG_PRIMARY_BUTTON_CLASS, DIALOG_TERTIARY_BUTTON_CLASS } from "../dialogs/dialog-styles";

const SECTION_LINE_PRESETS: { value: SectionLinePreset; label: string; note: string }[] = [
  { value: "standard", label: "標準", note: "（平地や緩やかな地形）" },
  { value: "steep", label: "急勾配", note: "（斜面が多い地形。時間がかかる）" },
];

export function SectionDialog({ viewer, tool }: { viewer: CopcViewerState; tool: LayerToolState }) {
  if (!tool.sectionReady) return null;
  return <SectionDialogBody viewer={viewer} tool={tool} />;
}

function SectionDialogBody({ viewer, tool }: { viewer: CopcViewerState; tool: LayerToolState }) {
  const [display] = useDisplayUnit();
  const layer = viewer.selectedLayer;
  const units = lengthUnitsFor(layer?.info.crs, display);
  const up = viewer.getViewSnapshot()?.up ?? [0, 0, 1];
  const range = layer ? heightRange(layer.info.min, layer.info.max, up) : { min: 0, max: 0 };
  const toDisplay = (v: number) => convertLength(v, units.verticalToMeter, display) ?? v;
  const unitText = units.horizontalToMeter === null || units.verticalToMeter === null ? UNKNOWN_UNIT_NOTE : unitSymbol(display);

  const [thickness, setThickness] = useState("1");
  const [preset, setPreset] = useState<SectionLinePreset>("standard");
  const [heightMin, setHeightMin] = useState(() => roundedText(toDisplay(range.min), 2));
  const [heightMax, setHeightMax] = useState(() => roundedText(toDisplay(range.max), 2));

  const thicknessNumber = parsePositive(thickness);
  const lo = Number(heightMin);
  const hi = Number(heightMax);
  const valid = thicknessNumber !== null && Number.isFinite(lo) && Number.isFinite(hi) && hi > lo;

  const confirm = () => {
    if (!valid) return;
    tool.confirmSection(
      displayLengthToFile(thicknessNumber, units.horizontalToMeter, display),
      displayLengthToFile(lo, units.verticalToMeter, display),
      displayLengthToFile(hi, units.verticalToMeter, display),
      preset,
    );
  };

  return (
    <Dialog
      open
      title="断面を作る"
      onClose={tool.cancelSection}
      footer={
        <>
          <button type="button" onClick={tool.cancelSection} className={DIALOG_TERTIARY_BUTTON_CLASS}>
            キャンセル
          </button>
          <button type="button" onClick={confirm} disabled={!valid} className={DIALOG_PRIMARY_BUTTON_CLASS} data-testid="section-confirm">
            作る
          </button>
        </>
      }
    >
      <p className="text-xs opacity-70">
        対象のレイヤー: <span className="font-semibold">{layer?.name ?? "（なし）"}</span>
        。引いた線に沿った鉛直の板の中の点を、新しいレイヤーにします（元のレイヤーは変わりません）。
      </p>
      <NumberField label={`厚み（線の両側あわせて、${unitText}）`} min={0} value={thickness} onChange={setThickness} testId="section-thickness" />
      <div className="grid grid-cols-2 gap-3">
        <NumberField label={`高さ 下（${unitText}）`} value={heightMin} onChange={setHeightMin} />
        <NumberField label={`高さ 上（${unitText}）`} value={heightMax} onChange={setHeightMax} />
      </div>
      <p className="text-xs opacity-70">高さの既定は、このレイヤーの高さの範囲ぜんぶです。</p>
      <fieldset className="flex flex-col gap-1" data-testid="section-line-preset">
        <legend className="mb-1 text-xs opacity-70">断面線（地表の線）の作り方</legend>
        {SECTION_LINE_PRESETS.map((option) => (
          <OptionRow key={option.value}>
            <input
              type="radio"
              name="section-line-preset"
              value={option.value}
              checked={preset === option.value}
              onChange={() => setPreset(option.value)}
              className="h-5 w-5 accent-primary"
            />
            {option.label}
            <span className="text-xs opacity-70">{option.note}</span>
          </OptionRow>
        ))}
      </fieldset>
    </Dialog>
  );
}

