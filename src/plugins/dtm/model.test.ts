import { describe, expect, it } from "vitest";
import type { CsfValues, SelectedLayer } from "../../plugin-api";
import { choosePreset, initialForm, presetOf, selectedPreset } from "./form";
import { dtmButtonTitle, DTM_BUTTON_TITLE, NO_LAYER_TITLE, PREVIEW_SELECTED_TITLE } from "./labels";
import {
  canConfirm,
  canOpenDialog,
  initialDtmModel,
  updateDtm,
  type DtmDialogDefaults,
  type DtmEffects,
  type DtmModel,
  type DtmMsg,
} from "./model";
import type { CsfPresets } from "./presets";

const STANDARD: CsfValues = {
  clothResolution: 0.5,
  rigidness: 3,
  timeStep: 0.65,
  classThresholdUpper: 0.1,
  classThresholdLower: 1,
  iterations: 500,
  slopeSmooth: true,
  hdiff: 0.3,
  convergenceThreshold: 0.005,
};
const PRESETS: CsfPresets = { standard: STANDARD, steep: { ...STANDARD, rigidness: 1, iterations: 1500 } };

const CLOUD: SelectedLayer = { id: "layer-1", name: "site.laz", kind: "pointCloud" };
const MEASURE: SelectedLayer = { id: "layer-2", name: "距離 1", kind: "measurement" };
const PREVIEW: SelectedLayer = { id: "preview-1", name: "site.laz", kind: "preview" };
const DEFAULTS: DtmDialogDefaults = { presets: PRESETS, cellSize: 0.5, unitLabel: "m", outputDescription: "GeoTIFF（色付き）" };

const openDialog = () => {};
const closeDialog = () => {};
const made: unknown[] = [];
const effects: DtmEffects = {
  openDialog,
  closeDialog,
  makeDtm: (layerId, values) => () => void made.push([layerId, values]),
};

function after(model: DtmModel, ...messages: DtmMsg[]): DtmModel {
  return messages.reduce((current, msg) => updateDtm(current, msg, effects)[0], model);
}

const opened = after(initialDtmModel(CLOUD, false, false), { type: "ribbonClicked", defaults: DEFAULTS });

describe("the DTM button", () => {
  it.each([
    ["nothing selected", initialDtmModel(null, false, false), false, NO_LAYER_TITLE],
    ["a measurement selected", initialDtmModel(MEASURE, false, false), false, NO_LAYER_TITLE],
    ["a point cloud selected", initialDtmModel(CLOUD, false, false), true, DTM_BUTTON_TITLE],
    ["a tool running", initialDtmModel(CLOUD, false, true), false, DTM_BUTTON_TITLE],
    ["a preview selected", initialDtmModel(PREVIEW, true, false), false, PREVIEW_SELECTED_TITLE],
    ["a preview among the selected", initialDtmModel(CLOUD, true, false), false, PREVIEW_SELECTED_TITLE],
  ])("with %s", (_name, model, enabled, title) => {
    expect(canOpenDialog(model)).toBe(enabled);
    expect(dtmButtonTitle(model)).toBe(title);
  });

  it("opens the dialog only when it can, and only once", () => {
    const refused = updateDtm(initialDtmModel(null, false, false), { type: "ribbonClicked", defaults: DEFAULTS }, effects);
    expect(refused[0].dialog).toBeNull();
    expect(refused[1]).toEqual([]);
    expect(updateDtm(opened, { type: "ribbonClicked", defaults: DEFAULTS }, effects)).toEqual([opened, []]);
  });
});

describe("the DTM form", () => {
  it("knows the presets and calls any other value custom", () => {
    expect(presetOf(PRESETS.standard, PRESETS)).toBe("standard");
    expect(presetOf(PRESETS.steep, PRESETS)).toBe("steep");
    expect(presetOf({ ...STANDARD, rigidness: 5 }, PRESETS)).toBe("custom");
    expect(presetOf({ ...STANDARD, slopeSmooth: false }, PRESETS)).toBe("custom");
  });

  it("only opens the details when custom is chosen", () => {
    const form = initialForm(PRESETS, 0.5);
    expect(choosePreset(form, "custom", PRESETS)).toEqual({ ...form, showDetails: true });
    expect(selectedPreset(choosePreset(form, "steep", PRESETS), PRESETS)).toBe("steep");
  });

  it("asks for the DTM of the selected layer with the typed values and closes", () => {
    made.length = 0;
    const typed = after(opened, { type: "cellSizeTyped", text: "2" }, { type: "fieldTyped", key: "hdiff", text: "0.4" }, { type: "slopeSmoothChanged", slopeSmooth: false });

    const [closed, run] = updateDtm(typed, { type: "confirmClicked" }, effects);
    for (const effect of run) void effect(() => {});

    expect(closed.dialog).toBeNull();
    expect(made).toEqual([["layer-1", { csf: { ...STANDARD, hdiff: 0.4, slopeSmooth: false }, cellSize: 2 }]]);
  });

  it.each<DtmMsg>([
    { type: "cellSizeTyped", text: "0" },
    { type: "fieldTyped", key: "iterations", text: "2.5" },
    { type: "selectionChanged", selected: MEASURE, selectionIncludesPreview: false, unitLabel: "m" },
  ])("asks for nothing after $type leaves it incomplete", (msg) => {
    const changed = after(opened, msg);
    expect(canConfirm(changed)).toBe(false);
    expect(updateDtm(changed, { type: "confirmClicked" }, effects)).toEqual([changed, []]);
  });

  it("relabels the lengths when another layer is selected", () => {
    const changed = after(opened, { type: "selectionChanged", selected: CLOUD, selectionIncludesPreview: false, unitLabel: "ft" });
    expect(changed.dialog?.unitLabel).toBe("ft");
    expect(changed.dialog?.form).toEqual(opened.dialog?.form);
  });

  it("ignores typing that arrives after the dialog closed", () => {
    const closed = after(opened, { type: "cancelClicked" });
    expect(updateDtm(closed, { type: "cellSizeTyped", text: "2" }, effects)).toEqual([closed, []]);
  });

  it("closes on cancel", () => {
    const [closed, run] = updateDtm(opened, { type: "cancelClicked" }, effects);
    expect(closed.dialog).toBeNull();
    expect(run).toEqual([closeDialog]);
  });
});
