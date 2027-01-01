import type { Effect, SelectedLayer } from "../../plugin-api";
import { choosePreset, dtmValuesOf, initialForm, type DtmForm, type DtmPreset, type DtmValues, type NumericKey } from "./form";
import type { CsfPresets } from "./presets";

export interface DtmDialog {
  readonly form: DtmForm;
  readonly presets: CsfPresets;
  readonly unitLabel: string;
  readonly outputDescription: string;
}

export interface DtmModel {
  readonly selected: SelectedLayer | null;
  readonly selectionIncludesPreview: boolean;
  readonly toolRunning: boolean;
  readonly dialog: DtmDialog | null;
}

export interface DtmDialogDefaults {
  readonly presets: CsfPresets;
  readonly cellSize: number;
  readonly unitLabel: string;
  readonly outputDescription: string;
}

export type DtmMsg =
  | { type: "selectionChanged"; selected: SelectedLayer | null; selectionIncludesPreview: boolean; unitLabel: string }
  | { type: "toolRunningChanged"; toolRunning: boolean }
  | { type: "ribbonClicked"; defaults: DtmDialogDefaults }
  | { type: "dialogClosed" }
  | { type: "presetChosen"; preset: DtmPreset }
  | { type: "fieldTyped"; key: NumericKey; text: string }
  | { type: "cellSizeTyped"; text: string }
  | { type: "slopeSmoothChanged"; slopeSmooth: boolean }
  | { type: "detailsToggled" }
  | { type: "cancelClicked" }
  | { type: "confirmClicked" }
  | { type: "effectFailed"; error: unknown };

export interface DtmEffects {
  openDialog: Effect<DtmMsg>;
  closeDialog: Effect<DtmMsg>;
  makeDtm(layerId: string, values: DtmValues): Effect<DtmMsg>;
}

export function initialDtmModel(selected: SelectedLayer | null, selectionIncludesPreview: boolean, toolRunning: boolean): DtmModel {
  return { selected, selectionIncludesPreview, toolRunning, dialog: null };
}

export function targetLayer({ selected }: DtmModel): SelectedLayer | null {
  return selected && selected.kind !== "measurement" ? selected : null;
}

export function canOpenDialog(model: DtmModel): boolean {
  return targetLayer(model) !== null && !model.selectionIncludesPreview && !model.toolRunning;
}

export function canConfirm(model: DtmModel): boolean {
  return targetLayer(model) !== null && model.dialog !== null && dtmValuesOf(model.dialog.form) !== null;
}

function changeForm(model: DtmModel, change: (form: DtmForm, dialog: DtmDialog) => DtmForm): [DtmModel, Effect<DtmMsg>[]] {
  const { dialog } = model;
  if (!dialog) return [model, []];
  return [{ ...model, dialog: { ...dialog, form: change(dialog.form, dialog) } }, []];
}

export function updateDtm(model: DtmModel, msg: DtmMsg, effects: DtmEffects): [DtmModel, Effect<DtmMsg>[]] {
  switch (msg.type) {
    case "selectionChanged": {
      const { selected, selectionIncludesPreview, unitLabel } = msg;
      const dialog = model.dialog && { ...model.dialog, unitLabel };
      return [{ ...model, selected, selectionIncludesPreview, dialog }, []];
    }
    case "toolRunningChanged":
      return [{ ...model, toolRunning: msg.toolRunning }, []];
    case "ribbonClicked": {
      if (!canOpenDialog(model) || model.dialog) return [model, []];
      const { presets, cellSize, unitLabel, outputDescription } = msg.defaults;
      const dialog = { form: initialForm(presets, cellSize), presets, unitLabel, outputDescription };
      return [{ ...model, dialog }, [effects.openDialog]];
    }
    case "dialogClosed":
      return [model.dialog ? { ...model, dialog: null } : model, []];
    case "cancelClicked":
      return [{ ...model, dialog: null }, [effects.closeDialog]];
    case "presetChosen":
      return changeForm(model, (form, { presets }) => choosePreset(form, msg.preset, presets));
    case "fieldTyped":
      return changeForm(model, (form) => ({ ...form, texts: { ...form.texts, [msg.key]: msg.text } }));
    case "cellSizeTyped":
      return changeForm(model, (form) => ({ ...form, cellSize: msg.text }));
    case "slopeSmoothChanged":
      return changeForm(model, (form) => ({ ...form, slopeSmooth: msg.slopeSmooth }));
    case "detailsToggled":
      return changeForm(model, (form) => ({ ...form, showDetails: !form.showDetails }));
    case "confirmClicked": {
      const layer = targetLayer(model);
      const values = model.dialog && dtmValuesOf(model.dialog.form);
      if (!layer || !values) return [model, []];
      return [{ ...model, dialog: null }, [effects.makeDtm(layer.id, values)]];
    }
    case "effectFailed":
      return [model, []];
  }
}
