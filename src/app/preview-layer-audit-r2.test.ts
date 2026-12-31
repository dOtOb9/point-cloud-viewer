import { describe, expect, it } from "vitest";
import type { ConversionPreview } from "../datasource/api/DataSource";
import { INITIAL_PREVIEW_MODEL, updatePreview, type PreviewEffects, type PreviewModel, type PreviewMsg } from "./preview-layer";

function preview(conversionId: number): ConversionPreview {
  return { conversionId, totalPoints: 2_000_000, hasColor: false, boundsMin: [0, 0, 0], boundsMax: [1, 1, 1], nodes: [], replacements: [],
    readNode: () => Promise.resolve(new ArrayBuffer(0)), discard: () => Promise.resolve() };
}
const effects: PreviewEffects = { addPreviewLayer: () => () => {}, replacePreviewHierarchy: () => () => {}, removePreviewLayer: () => () => {},
  discardPreview: () => () => {}, cancelConversion: () => {}, reportFailure: () => () => {} };
function run(msgs: PreviewMsg[]): PreviewModel {
  return msgs.reduce((model, msg) => updatePreview(model, msg, effects)[0], INITIAL_PREVIEW_MODEL);
}
describe("audit R2 F-2: the TS keeps no stopped preview whose store the desktop already dropped", () => {
  it("drops the older stopped preview when a later preview still waits to switch and a third conversion starts", () => {
    const model = run([
      { type: "conversionStarted" },
      { type: "previewArrived", preview: preview(1), name: "a.laz" },
      { type: "conversionFailed" },
      { type: "conversionStarted" },
      { type: "previewArrived", preview: preview(2), name: "b.laz" },
      { type: "conversionFinished" },
      { type: "copcLayerAdded", layerId: "layer-1" },
      { type: "conversionStarted" },
      { type: "previewArrived", preview: preview(3), name: "c.laz" },
    ]);
    expect(model.runs.map((r) => r.conversionId)).not.toContain(1);
  });
});
