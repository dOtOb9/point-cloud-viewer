import type { CsfValues } from "../../plugin-api";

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

function shown(values: CsfValues, fromMeters: (meters: number) => number): CsfValues {
  return {
    ...values,
    clothResolution: fromMeters(values.clothResolution),
    classThresholdUpper: fromMeters(values.classThresholdUpper),
    classThresholdLower: fromMeters(values.classThresholdLower),
    hdiff: fromMeters(values.hdiff),
    convergenceThreshold: fromMeters(values.convergenceThreshold),
  };
}

export function csfPresetsShown(fromMeters: (meters: number) => number): CsfPresets {
  return { standard: shown(CSF_PRESETS_METRES.standard, fromMeters), steep: shown(CSF_PRESETS_METRES.steep, fromMeters) };
}
