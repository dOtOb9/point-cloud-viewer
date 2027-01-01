import type { Program } from "../../../plugin-api";
import { NumberField, OptionRow } from "../../../ui/kit";
import { FIELDS, selectedPreset } from "../form";
import { PRESETS } from "../labels";
import { targetLayer, type DtmModel, type DtmMsg } from "../model";
import { useDtmModel } from "./useDtmModel";

export function DtmDialogBody({ program }: { program: Program<DtmModel, DtmMsg> }) {
  const model = useDtmModel(program);
  if (!model.dialog) return null;
  const { form, presets, unitLabel, outputDescription } = model.dialog;
  const preset = selectedPreset(form, presets);

  return (
    <>
      <p className="text-xs opacity-70">
        対象のレイヤー: <span className="font-semibold">{targetLayer(model)?.name ?? "（なし）"}</span>
        。地表の点を判定して、地表だけを三角形でつないだ標高モデル（DTM）を作ります。地表を判定した点群は新しいレイヤーになります（元のレイヤーは変わりません。
        元が地表の点でも、判定で地表でなければ「未分類」になります）。
      </p>
      <fieldset className="flex flex-col gap-1" data-testid="dtm-preset">
        <legend className="mb-1 text-xs opacity-70">地表の判定</legend>
        {PRESETS.map((option) => (
          <OptionRow key={option.value}>
            <input
              type="radio"
              name="dtm-preset"
              value={option.value}
              checked={preset === option.value}
              onChange={() => program.dispatch({ type: "presetChosen", preset: option.value })}
              className="h-5 w-5 accent-primary"
            />
            {option.label}
            <span className="text-xs opacity-70">{option.note}</span>
          </OptionRow>
        ))}
      </fieldset>
      <NumberField label={`DTM のセルの一辺（${unitLabel}）`} min={0} value={form.cellSize} onChange={(text) => program.dispatch({ type: "cellSizeTyped", text })} testId="dtm-cell-size" />
      <button
        type="button"
        onClick={() => program.dispatch({ type: "detailsToggled" })}
        className="self-start text-xs text-primary underline"
        data-testid="dtm-details-toggle"
        aria-expanded={form.showDetails}
      >
        {form.showDetails ? "詳細設定を閉じる" : "詳細設定を開く"}
      </button>
      {form.showDetails && (
        <div className="flex flex-col gap-2" data-testid="dtm-details">
          {FIELDS.map((f) => (
            <NumberField
              key={f.key}
              label={f.length ? `${f.label}（${unitLabel}）` : f.label}
              min={0}
              step={f.integer ? 1 : "any"}
              value={form.texts[f.key]}
              onChange={(text) => program.dispatch({ type: "fieldTyped", key: f.key, text })}
              testId={`dtm-field-${f.key}`}
            />
          ))}
          <OptionRow>
            <input type="checkbox" checked={form.slopeSmooth} onChange={(e) => program.dispatch({ type: "slopeSmoothChanged", slopeSmooth: e.target.checked })} className="h-5 w-5 accent-primary" />
            斜面の補正をする
          </OptionRow>
        </div>
      )}
      <p className="text-xs opacity-70" data-testid="dtm-output-note">
        出力するファイル: <span className="font-semibold">{outputDescription}</span>
        。形式は設定の「DTM の出力形式」で変えられます。
      </p>
    </>
  );
}
