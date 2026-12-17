import { describe, expect, it } from "vitest";
import { classificationColorsToWgslFunction, classificationToColor, ELEVATION_INTENSITY_RAMP, rampToWgslFunction, UNKNOWN_CLASSIFICATION_COLOR } from "../colormap";
import edlWgsl from "./edl.wgsl?raw";
import pointsWgsl from "./points.wgsl?raw";

describe("shader files that the TypeScript side completes", () => {
  it("points.wgsl calls the elevation and intensity ramp that gpu-resources.ts generates from ELEVATION_INTENSITY_RAMP", () => {
    const generated = rampToWgslFunction("elevationOrIntensityRampColor", ELEVATION_INTENSITY_RAMP);
    expect(generated).toContain("fn elevationOrIntensityRampColor(");
    expect(pointsWgsl).toContain("elevationOrIntensityRampColor(t)");
    expect(pointsWgsl).not.toContain("fn elevationOrIntensityRampColor(");
  });

  it("points.wgsl calls the classification colours that gpu-resources.ts generates, and they are the ones classificationToColor gives", () => {
    const generated = classificationColorsToWgslFunction("classificationColor");
    const colorsOf = (pattern: RegExp) => [...generated.matchAll(pattern)].map((m) => m.slice(1).map(Number));
    const cases = colorsOf(/case (\d+)u: \{ return vec3<f32>\(([\d.]+), ([\d.]+), ([\d.]+)\); \}/g);
    expect(cases.map(([code]) => code)).toEqual(Array.from({ length: 19 }, (_, code) => code));
    for (const [code, ...color] of cases) expect(color).toEqual(classificationToColor(code));
    expect(colorsOf(/default: \{ return vec3<f32>\(([\d.]+), ([\d.]+), ([\d.]+)\); \}/g)).toEqual([UNKNOWN_CLASSIFICATION_COLOR]);
    expect(pointsWgsl).toContain("classificationColor(classificationRaw)");
    expect(pointsWgsl).not.toContain("fn classificationColor(");
  });

  it("edl.wgsl uses EDL_MIN_SHADE and EDL_RESPONSE_SCALE but leaves their values to edl.ts", () => {
    expect(edlWgsl).toContain("EDL_MIN_SHADE");
    expect(edlWgsl).toContain("EDL_RESPONSE_SCALE");
    expect(edlWgsl).not.toMatch(/const EDL_/);
  });

  it("no shader file keeps two blank lines in a row where a comment or a template value was removed", () => {
    const shaders = import.meta.glob<string>("./*.wgsl", { query: "?raw", import: "default", eager: true });
    const doubleBlankLines = Object.entries(shaders)
      .filter(([, text]) => /\r?\n[ \t]*\r?\n[ \t]*\r?\n/.test(text))
      .map(([path]) => path);
    expect(Object.keys(shaders).length).toBe(5);
    expect(doubleBlankLines).toEqual([]);
  });
});
