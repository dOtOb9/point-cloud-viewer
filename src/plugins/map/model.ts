import type { Effect } from "../../plugin-api";

export interface MapModel {
  readonly pointCloud: boolean;
  readonly open: boolean;
}

export type MapMsg =
  | { type: "layersChanged"; pointCloud: boolean }
  | { type: "mapChanged"; open: boolean }
  | { type: "buttonClicked" }
  | { type: "effectFailed"; error: unknown };

export interface MapEffects {
  openMap: Effect<MapMsg>;
  closeMap: Effect<MapMsg>;
}

export function initialMapModel(pointCloud: boolean, open: boolean): MapModel {
  return { pointCloud, open };
}

export function updateMap(model: MapModel, msg: MapMsg, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  switch (msg.type) {
    case "layersChanged":
      return [model.pointCloud === msg.pointCloud ? model : { ...model, pointCloud: msg.pointCloud }, []];
    case "mapChanged":
      return [model.open === msg.open ? model : { ...model, open: msg.open }, []];
    case "buttonClicked":
      if (model.open) return [model, [effects.closeMap]];
      return [model, model.pointCloud ? [effects.openMap] : []];
    case "effectFailed":
      return [model, []];
  }
}
