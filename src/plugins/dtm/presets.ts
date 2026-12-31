import type { CsfValues, DisplayLength } from "../../plugin-api";

export type CsfPresetId = "standard" | "steep";

export type CsfPresets = Readonly<Record<CsfPresetId, CsfValues>>;

const STANDARD: CsfValues = {
  clothResolution: 0.5,
  rigidness: 3,
  timeStep: 0.65,
  classThresholdUpper: 0.1,
  classThresholdLower: 1.0,
  iterations: 500,
  slopeSmooth: true,
  hdiff: 0.3,
  convergenceThreshold: 0.005,
};

export const CSF_PRESETS_METRES: CsfPresets = {
  standard: STANDARD,
  steep: { ...STANDARD, clothResolution: 0.25, rigidness: 1, iterations: 1500 },
};

function shown(values: CsfValues, metersToDisplayLength: (meters: number) => DisplayLength): CsfValues {
  return {
    ...values,
    clothResolution: metersToDisplayLength(values.clothResolution),
    classThresholdUpper: metersToDisplayLength(values.classThresholdUpper),
    classThresholdLower: metersToDisplayLength(values.classThresholdLower),
    hdiff: metersToDisplayLength(values.hdiff),
    convergenceThreshold: metersToDisplayLength(values.convergenceThreshold),
  };
}

export function csfPresetsShown(metersToDisplayLength: (meters: number) => DisplayLength): CsfPresets {
  return { standard: shown(CSF_PRESETS_METRES.standard, metersToDisplayLength), steep: shown(CSF_PRESETS_METRES.steep, metersToDisplayLength) };
}
