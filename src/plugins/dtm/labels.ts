import type { DtmPreset } from "./form";
import { targetLayer, type DtmModel } from "./model";

export const DTM_BUTTON_TITLE = "選んだ点群レイヤーの地表を判定した新しいレイヤーと、地表の標高モデル（DTM）のファイルを作る";
export const NO_LAYER_TITLE = "レイヤー欄で点群のレイヤーを選ぶと、DTM を作れる";
export const PREVIEW_SELECTED_TITLE = "変換が終わるまで使えません";

export function dtmButtonTitle(model: DtmModel): string {
  if (model.selectionIncludesPreview) return PREVIEW_SELECTED_TITLE;
  return targetLayer(model) ? DTM_BUTTON_TITLE : NO_LAYER_TITLE;
}

export const PRESETS: { value: DtmPreset; label: string; note: string }[] = [
  { value: "standard", label: "標準", note: "（平地・市街地向け）" },
  { value: "steep", label: "急勾配", note: "（山地・斜面向け。布を細かく柔らかくして、繰り返しを増やす）" },
  { value: "custom", label: "カスタム", note: "（詳細設定で値を変えたとき）" },
];
