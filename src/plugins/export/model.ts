import type { Effect, SelectedLayer } from "../../plugin-api";

export interface ExportModel {
  readonly supported: boolean;
  readonly selected: SelectedLayer | null;
}

export type ExportMsg =
  | { type: "selectionChanged"; selected: SelectedLayer | null }
  | { type: "ribbonClicked" }
  | { type: "effectFailed"; error: unknown };

export interface ExportEffects {
  exportPointCloud(layerId: string): Effect<ExportMsg>;
}

export function initialExportModel(supported: boolean, selected: SelectedLayer | null): ExportModel {
  return { supported, selected };
}

export function exportableLayer({ supported, selected }: ExportModel): SelectedLayer | null {
  return supported && selected?.kind === "pointCloud" ? selected : null;
}

export function updateExport(model: ExportModel, msg: ExportMsg, effects: ExportEffects): [ExportModel, Effect<ExportMsg>[]] {
  switch (msg.type) {
    case "selectionChanged":
      return [{ ...model, selected: msg.selected }, []];
    case "ribbonClicked": {
      const layer = exportableLayer(model);
      return [model, layer ? [effects.exportPointCloud(layer.id)] : []];
    }
    case "effectFailed":
      return [model, []];
  }
}
