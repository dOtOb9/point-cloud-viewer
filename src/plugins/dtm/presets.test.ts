import { describe, expect, it } from "vitest";
import { CSF_PRESETS_METRES, csfPresetsShown } from "./presets";

describe("csfPresetsShown", () => {
  it("is the presets themselves in metres", () => {
    expect(csfPresetsShown((meters) => meters)).toEqual(CSF_PRESETS_METRES);
  });

  it("converts the five lengths and nothing else", () => {
    const feet = csfPresetsShown((meters) => meters / 0.3048);

    expect(feet.standard).toEqual({
      clothResolution: 0.5 / 0.3048,
      rigidness: 3,
      timeStep: 0.65,
      classThresholdUpper: 0.1 / 0.3048,
      classThresholdLower: 1 / 0.3048,
      iterations: 500,
      slopeSmooth: true,
      hdiff: 0.3 / 0.3048,
      convergenceThreshold: 0.005 / 0.3048,
    });
    expect(feet.steep.clothResolution).toBe(0.25 / 0.3048);
    expect(feet.steep.iterations).toBe(1500);
  });
});
