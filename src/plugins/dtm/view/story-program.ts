import type { Program } from "../../../plugin-api";
import { initialForm, type DtmForm } from "../form";
import type { DtmModel, DtmMsg } from "../model";
import { csfPresetsShown } from "../presets";

interface Shown {
  unit: "m" | "ft";
  form?: Partial<DtmForm>;
}

function metersToShown(unit: Shown["unit"]) {
  return (meters: number) => (unit === "ft" ? meters / 0.3048 : meters);
}

export function dtmProgramShowing({ unit, form }: Shown): Program<DtmModel, DtmMsg> {
  const presets = csfPresetsShown(metersToShown(unit));
  const model: DtmModel = {
    selected: { id: "layer-1", name: "sample.copc.laz", kind: "pointCloud" },
    selectionIncludesPreview: false,
    toolRunning: false,
    dialog: {
      form: { ...initialForm(presets, metersToShown(unit)(0.5)), ...form },
      presets,
      unitLabel: unit,
      outputDescription: "GeoTIFF（色付き）",
    },
  };
  return { getModel: () => model, subscribe: () => () => {}, dispatch: () => {} };
}
