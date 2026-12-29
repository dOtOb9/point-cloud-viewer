import type { Effect } from "../../plugin-api";

export type Coverage = "unknown" | "ok" | "noCrs" | "unsupportedCrs";

export type Permission = "notAsked" | "allowed" | "denied";

export interface MapModel {
  readonly pointCloud: boolean;
  readonly open: boolean;
  readonly permission: Permission;
  readonly visible: boolean;
  readonly coverage: Coverage;
  readonly requestError: string | null;
}

export type MapMsg =
  | { type: "layersChanged"; pointCloud: boolean }
  | { type: "mapChanged"; open: boolean }
  | { type: "buttonClicked" }
  | { type: "coverageChanged"; coverage: Coverage }
  | { type: "requestEnded"; error: string | null }
  | { type: "visibleChanged"; visible: boolean }
  | { type: "permissionAnswered"; allowed: boolean }
  | { type: "retryClicked" }
  | { type: "effectFailed"; error: unknown };

export interface MapEffects {
  openMap: Effect<MapMsg>;
  closeMap: Effect<MapMsg>;
  startBackground: Effect<MapMsg>;
  stopBackground: Effect<MapMsg>;
  clearTiles: Effect<MapMsg>;
  retry: Effect<MapMsg>;
  savePermission(permission: Permission): Effect<MapMsg>;
  saveVisible(visible: boolean): Effect<MapMsg>;
}

export function initialMapModel(permission: Permission, visible: boolean): MapModel {
  return { pointCloud: false, open: false, permission, visible, coverage: "unknown", requestError: null };
}

export function parsePermission(stored: string | null): Permission {
  return stored === "allowed" || stored === "denied" ? stored : "notAsked";
}

export function isTileLoadingAllowed(model: MapModel): boolean {
  return model.permission === "allowed" && model.visible;
}

export function isBackgroundShown(model: MapModel): boolean {
  return model.coverage === "ok" && isTileLoadingAllowed(model);
}

export function isPermissionAsked(model: MapModel): boolean {
  return model.coverage === "ok" && model.permission === "notAsked";
}

function showBackground(model: MapModel, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  return [{ ...model, permission: "allowed", visible: true, requestError: null }, [effects.savePermission("allowed"), effects.saveVisible(true), effects.retry]];
}

function hideBackground(model: MapModel, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  return [{ ...model, visible: false, requestError: null }, [effects.saveVisible(false), effects.clearTiles]];
}

function layersChanged(model: MapModel, pointCloud: boolean, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  if (model.pointCloud === pointCloud) return [model, []];
  if (pointCloud) return [{ ...model, pointCloud }, [effects.startBackground]];
  return [{ ...model, pointCloud, coverage: "unknown", requestError: null }, [effects.stopBackground]];
}

export function updateMap(model: MapModel, msg: MapMsg, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  switch (msg.type) {
    case "layersChanged":
      return layersChanged(model, msg.pointCloud, effects);
    case "mapChanged":
      return [model.open === msg.open ? model : { ...model, open: msg.open }, []];
    case "buttonClicked":
      if (model.open) return [model, [effects.closeMap]];
      return [model, model.pointCloud ? [effects.openMap] : []];
    case "coverageChanged":
      return [model.coverage === msg.coverage ? model : { ...model, coverage: msg.coverage }, []];
    case "requestEnded":
      return [model.requestError === msg.error ? model : { ...model, requestError: msg.error }, []];
    case "visibleChanged":
      return msg.visible ? showBackground(model, effects) : hideBackground(model, effects);
    case "permissionAnswered":
      return msg.allowed ? showBackground(model, effects) : [{ ...model, permission: "denied" }, [effects.savePermission("denied")]];
    case "retryClicked":
      return [{ ...model, requestError: null }, [effects.retry]];
    case "effectFailed":
      return [model, []];
  }
}

function reasonForNoMap(coverage: Coverage): string | null {
  if (coverage === "noCrs") return "座標系が分からないため、地図を重ねられません";
  if (coverage === "unsupportedCrs") return "この座標系には対応していないため、地図を重ねられません";
  return null;
}

export function noticeOf(model: MapModel): string | null {
  const reason = reasonForNoMap(model.coverage);
  if (reason !== null) return model.open ? reason : null;
  return isTileLoadingAllowed(model) && model.requestError !== null ? "地図を読み込めません" : null;
}

export function backgroundButtonState(model: MapModel): { visible: boolean; enabled: boolean; note: string } {
  const allowed = model.permission === "allowed";
  return {
    visible: isBackgroundShown(model),
    enabled: model.coverage === "ok",
    note: reasonForNoMap(model.coverage) ?? (allowed ? "点群の下に敷く地図" : "表示すると、見ている場所が国土地理院に伝わります"),
  };
}
