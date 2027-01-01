import {
  parsePositive,
  parseWholeAtLeast,
  roundedText,
  type CsfValues,
  type DtmToolRequest,
} from "../../plugin-api";
import type { CsfPresetId, CsfPresets } from "./presets";

export const DTM_DEFAULT_CELL_SIZE_M = 0.5;

export type DtmPreset = CsfPresetId | "custom";

export type DtmValues = Pick<DtmToolRequest, "csf" | "cellSize">;

export type NumericKey = Exclude<keyof CsfValues, "slopeSmooth">;

export const FIELDS: { key: NumericKey; label: string; length: boolean; integer: boolean }[] = [
  { key: "clothResolution", label: "布の間隔", length: true, integer: false },
  { key: "rigidness", label: "布のかたさ（大きいほど硬い）", length: false, integer: true },
  { key: "timeStep", label: "時間刻み", length: false, integer: false },
  { key: "classThresholdUpper", label: "地表とみなす幅（上）", length: true, integer: false },
  { key: "classThresholdLower", label: "地表とみなす幅（下）", length: true, integer: false },
  { key: "iterations", label: "繰り返しの上限", length: false, integer: true },
  { key: "hdiff", label: "斜面の補正の高さの差", length: true, integer: false },
  { key: "convergenceThreshold", label: "収束とみなす動き", length: true, integer: false },
];

export interface DtmForm {
  readonly texts: Readonly<Record<NumericKey, string>>;
  readonly slopeSmooth: boolean;
  readonly cellSize: string;
  readonly showDetails: boolean;
}

function textsOf(values: CsfValues): Record<NumericKey, string> {
  const texts = {} as Record<NumericKey, string>;
  for (const f of FIELDS) texts[f.key] = roundedText(values[f.key]);
  return texts;
}

export function initialForm(presets: CsfPresets, cellSize: number): DtmForm {
  return { texts: textsOf(presets.standard), slopeSmooth: true, cellSize: roundedText(cellSize), showDetails: false };
}

export function choosePreset(form: DtmForm, preset: DtmPreset, presets: CsfPresets): DtmForm {
  if (preset === "custom") return { ...form, showDetails: true };
  return { ...form, texts: textsOf(presets[preset]), slopeSmooth: presets[preset].slopeSmooth };
}

export function csfOf({ texts, slopeSmooth }: DtmForm): CsfValues | null {
  const values = { slopeSmooth } as CsfValues;
  for (const f of FIELDS) {
    const value = f.integer ? parseWholeAtLeast(texts[f.key], 1) : parsePositive(texts[f.key]);
    if (value === null) return null;
    values[f.key] = value;
  }
  return values;
}

export function presetOf(values: CsfValues, presets: CsfPresets): DtmPreset {
  const same = (a: CsfValues, b: CsfValues) =>
    (Object.keys(a) as (keyof CsfValues)[]).every((k) =>
      typeof a[k] === "number" && typeof b[k] === "number" ? Math.abs((a[k] as number) - (b[k] as number)) < 1e-9 : a[k] === b[k],
    );
  for (const preset of ["standard", "steep"] as const) {
    if (same(values, presets[preset])) return preset;
  }
  return "custom";
}

export function selectedPreset(form: DtmForm, presets: CsfPresets): DtmPreset {
  const csf = csfOf(form);
  return csf === null ? "custom" : presetOf(csf, presets);
}

export function dtmValuesOf(form: DtmForm): DtmValues | null {
  const csf = csfOf(form);
  const cellSize = parsePositive(form.cellSize);
  return csf === null || cellSize === null ? null : { csf, cellSize };
}
