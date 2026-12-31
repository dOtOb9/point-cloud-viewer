import { describe, expect, it } from "vitest";
import diskSpaceRs from "../crates/pcv-convert/src/disk_space.rs?raw";
import csfRs from "../crates/pcv-core/src/csf.rs?raw";
import conversionPreviewRs from "../src-tauri/src/conversion_preview.rs?raw";
import { CSF_PRESETS_METRES } from "./app/csf-params";
import { MAX_ENDED_PREVIEWS_KEPT } from "./app/preview-layer";
import { SCRATCH_SIZE_FACTOR } from "./datasource/web/opfs";
import { MAX_ENDED_PREVIEWS_HELD } from "./datasource/web/worker/worker-preview";
import { CSF_PRESETS_METRES as DTM_PLUGIN_PRESETS } from "./plugins/dtm/presets";

function rustNumber(source: string, name: string): number {
  const value = new RegExp(`const ${name}: \\w+ = ([\\d._]+);`).exec(source)?.[1];
  if (value === undefined) throw new Error(`${name} is not in the Rust source`);
  return Number(value.replace(/_/g, ""));
}

function rustCsfPreset(name: string): Record<string, number | boolean> {
  const body = new RegExp(`pub fn ${name}\\(\\) -> Self \\{\\s*Self \\{([^}]*)\\}`).exec(csfRs)?.[1];
  if (body === undefined) throw new Error(`CsfParams::${name} is not in the Rust source`);
  const fields = [...body.matchAll(/(\w+): ([\w.]+),/g)].map(([, field, value]) => [
    field.replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase()),
    value === "true" || value === "false" ? value === "true" : Number(value),
  ]);
  return Object.fromEntries(fields) as Record<string, number | boolean>;
}

describe("values that both Rust and TypeScript hold", () => {
  it("the free space needed for a conversion is the same multiple of the input on the desktop and the Web", () => {
    expect(SCRATCH_SIZE_FACTOR).toBe(rustNumber(diskSpaceRs, "TEMP_SIZE_FACTOR"));
  });

  it("the desktop, the Web worker and the preview layer keep the same number of ended previews", () => {
    const heldOnTheDesktop = rustNumber(conversionPreviewRs, "MAX_ENDED_PREVIEWS_HELD");
    expect(MAX_ENDED_PREVIEWS_HELD).toBe(heldOnTheDesktop);
    expect(MAX_ENDED_PREVIEWS_KEPT).toBe(heldOnTheDesktop);
  });

  it("the CSF presets are the ones the Rust tests of the classifier run with", () => {
    const standard = rustCsfPreset("standard");
    expect(CSF_PRESETS_METRES.standard).toEqual(standard);
    expect(CSF_PRESETS_METRES.steep).toEqual({ ...standard, ...rustCsfPreset("steep") });
  });

  it("the DTM plugin offers the same CSF presets as the section line, which are the Rust ones", () => {
    expect(DTM_PLUGIN_PRESETS).toEqual(CSF_PRESETS_METRES);
  });
});
