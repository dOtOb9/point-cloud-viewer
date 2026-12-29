export const EXPORT_BUTTON_TITLE = "選んだ点群を COPC（.copc.laz）で保存する";

const NOTHING_TO_EXPORT_TITLE =
  "点群のレイヤーを選ぶと書き出せます。計測のレイヤーと、変換が終わっていないレイヤーは書き出せません";

const UNSUPPORTED_TITLE = "Android 版は、点群の書き出しに対応していません";

export function exportDisabledTitle(supported: boolean): string {
  return supported ? NOTHING_TO_EXPORT_TITLE : UNSUPPORTED_TITLE;
}
