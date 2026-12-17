import { useState } from "react";
import { roundedText } from "../../app/number-input";
import { filterLayer, type PointCloudToolsContext } from "../../app/point-cloud-tools";
import {
  THIN_FILTER_PRESETS,
  defaultSorSearchRadius,
  filterRequestFor,
  filterValuesOf,
  presetLengthInDisplay,
  type FilterMethod,
} from "../../app/thin-filter";
import { lengthUnitsFor, unitSymbol, UNKNOWN_UNIT_NOTE } from "../../state/units";
import type { LayerContext } from "../../app/layer-operations";
import { useLayerSelection } from "../../state/useLayerSelection";
import { useDisplayUnit } from "../../state/useDisplayUnit";
import { selectedPointCloudLayer } from "../toolbar/toolbar-state";
import { Dialog } from "../dialogs/Dialog";
import { DIALOG_PRIMARY_BUTTON_CLASS, DIALOG_TERTIARY_BUTTON_CLASS } from "../dialogs/dialog-styles";
import { NumberField } from "../dialogs/NumberField";
import { OptionRow } from "../dialogs/OptionRow";

const METHODS: { value: FilterMethod; label: string; note: string }[] = [
  { value: "ror", label: "ROR（半径）", note: "（半径の中に近傍の点が少ない点を消す）" },
  { value: "sor", label: "SOR（統計）", note: "（近傍までの距離が全体より大きく外れた点を消す）" },
];

export function FilterDialog({ layers, toolContext, onClose }: { layers: LayerContext; toolContext: PointCloudToolsContext; onClose: () => void }) {
  const [display] = useDisplayUnit();
  const layer = selectedPointCloudLayer(useLayerSelection(layers));
  const units = lengthUnitsFor(layer?.info.crs, display);
  const unitText = units.horizontalToMeter === null ? UNKNOWN_UNIT_NOTE : unitSymbol(display);

  const [method, setMethod] = useState<FilterMethod>("ror");
  const [radius, setRadius] = useState(() => roundedText(presetLengthInDisplay(THIN_FILTER_PRESETS.ror.radiusMeters, display)));
  const [minNeighbors, setMinNeighbors] = useState(String(THIN_FILTER_PRESETS.ror.minNeighbors));
  const [k, setK] = useState(String(THIN_FILTER_PRESETS.sor.k));
  const [nSigma, setNSigma] = useState(String(THIN_FILTER_PRESETS.sor.nSigma));
  const [searchRadius, setSearchRadius] = useState(() => (layer ? roundedText(defaultSorSearchRadius(layer.info, units)) : ""));

  const values = filterValuesOf(method, { radius, minNeighbors, k, nSigma, searchRadius });
  const valid = layer !== null && values !== null;

  const confirm = () => {
    if (layer === null || values === null) return;
    onClose();
    void filterLayer(toolContext, layer.id, filterRequestFor(values, units));
  };

  return (
    <Dialog
      open
      title="フィルタ（外れ値の除去）"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={DIALOG_TERTIARY_BUTTON_CLASS}>
            キャンセル
          </button>
          <button type="button" onClick={confirm} disabled={!valid} className={DIALOG_PRIMARY_BUTTON_CLASS} data-testid="filter-confirm">
            実行
          </button>
        </>
      }
    >
      <p className="text-xs opacity-70">
        対象のレイヤー: <span className="font-semibold">{layer?.name ?? "（なし）"}</span>
        。外れ値を除いた新しいレイヤーを作ります（元のレイヤーは変わりません）。
      </p>
      <fieldset className="flex flex-col gap-1" data-testid="filter-method">
        <legend className="mb-1 text-xs opacity-70">方式</legend>
        {METHODS.map((option) => (
          <OptionRow key={option.value}>
            <input
              type="radio"
              name="filter-method"
              value={option.value}
              checked={method === option.value}
              onChange={() => setMethod(option.value)}
              className="h-5 w-5 accent-primary"
            />
            {option.label}
            <span className="text-xs opacity-70">{option.note}</span>
          </OptionRow>
        ))}
      </fieldset>
      {method === "ror" ? (
        <div className="grid grid-cols-2 gap-3">
          <NumberField label={`半径 r（${unitText}）`} min={0} value={radius} onChange={setRadius} testId="filter-radius" />
          <NumberField label="最小の近傍数 m" min={1} step={1} value={minNeighbors} onChange={setMinNeighbors} testId="filter-min-neighbors" />
          <p className="col-span-2 text-xs opacity-70">半径 r の中にある他の点が m 個より少ない点を消します。</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="近傍数 k" min={1} step={1} value={k} onChange={setK} testId="filter-k" />
          <NumberField label="倍率 n" min={0} value={nSigma} onChange={setNSigma} testId="filter-n-sigma" />
          <NumberField wide label={`探す範囲 R（${unitText}）`} min={0} value={searchRadius} onChange={setSearchRadius} testId="filter-search-radius" />
          <p className="col-span-2 text-xs opacity-70">
            k 個の近傍までの平均の距離が、全体の平均 + n × 標準偏差より大きい点を消します。探す範囲 R の既定は、点の平均の間隔の10倍です（見積もりで、実際の間隔とは違うことがあります）。
            SOR は点を2回読むので、時間が2倍かかります。
          </p>
        </div>
      )}
    </Dialog>
  );
}
