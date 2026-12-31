import type { Effect, SelectedLayer } from "../../plugin-api";

export interface ExportModel {
  readonly selected: SelectedLayer | null;
}

export type ExportMsg =
  | { type: "selectionChanged"; selected: SelectedLayer | null }
  | { type: "ribbonClicked" }
  | { type: "effectFailed"; error: unknown };

export interface ExportEffects {
  exportPointCloud(layerId: string): Effect<ExportMsg>;
}

export function initialExportModel(selected: SelectedLayer | null): ExportModel {
  return { selected };
}

export function exportableLayer({ selected }: ExportModel): SelectedLayer | null {
  return selected?.kind === "pointCloud" ? selected : null;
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
