const CLASS_NAMES: readonly string[] = [
  "分類なし",
  "未分類",
  "地表",
  "低植生",
  "中植生",
  "高植生",
  "建物",
  "低いノイズ",
  "キーポイント",
  "水面",
  "鉄道",
  "道路面",
  "重複点",
  "架空地線",
  "電線",
  "送電鉄塔",
  "電線の接続部",
  "橋床",
  "高いノイズ",
];

const FIRST_USER_DEFINABLE_CODE = 64;

export function className(code: number): string {
  return CLASS_NAMES[code] ?? (code < FIRST_USER_DEFINABLE_CODE ? "予約" : "独自の分類");
}
