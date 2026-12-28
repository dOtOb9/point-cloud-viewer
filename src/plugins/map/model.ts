import type { Effect } from "../../plugin-api";

export type Coverage = "unknown" | "ok" | "noCrs" | "unsupportedCrs";

export type Permission = "notAsked" | "allowed" | "denied";

export interface MapModel {
  readonly pointCloud: boolean;
  readonly open: boolean;
  readonly permission: Permission;
  readonly coverage: Coverage;
  readonly asking: boolean;
  readonly askedThisTime: boolean;
  readonly requestError: string | null;
}

export type MapMsg =
  | { type: "layersChanged"; pointCloud: boolean }
  | { type: "mapChanged"; open: boolean }
  | { type: "buttonClicked" }
  | { type: "coverageChanged"; coverage: Coverage }
  | { type: "requestEnded"; error: string | null }
  | { type: "showBackgroundClicked" }
  | { type: "hideBackgroundClicked" }
  | { type: "permissionAnswered"; allowed: boolean }
  | { type: "permissionDialogClosed" }
  | { type: "retryClicked" }
  | { type: "effectFailed"; error: unknown };

export interface MapEffects {
  openMap: Effect<MapMsg>;
  closeMap: Effect<MapMsg>;
  startBackground: Effect<MapMsg>;
  stopBackground: Effect<MapMsg>;
  clearTiles: Effect<MapMsg>;
  retry: Effect<MapMsg>;
  askPermission: Effect<MapMsg>;
  closePermissionDialog: Effect<MapMsg>;
  savePermission(permission: Permission): Effect<MapMsg>;
}

export function initialMapModel(permission: Permission): MapModel {
  return { pointCloud: false, open: false, permission, coverage: "unknown", asking: false, askedThisTime: false, requestError: null };
}

export function parsePermission(stored: string | null): Permission {
  return stored === "allowed" || stored === "denied" ? stored : "notAsked";
}

function askOnce(model: MapModel, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  if (!model.open || model.coverage !== "ok" || model.permission !== "notAsked" || model.askedThisTime) return [model, []];
  return [{ ...model, asking: true, askedThisTime: true }, [effects.askPermission]];
}

function mapChanged(model: MapModel, open: boolean, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  if (model.open === open) return [model, []];
  if (open) return askOnce({ ...model, open, askedThisTime: model.asking }, effects);
  return [{ ...model, open, asking: false }, model.asking ? [effects.closePermissionDialog] : []];
}

function layersChanged(model: MapModel, pointCloud: boolean, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  if (model.pointCloud === pointCloud) return [model, []];
  if (pointCloud) return [{ ...model, pointCloud }, [effects.startBackground]];
  const next: MapModel = { ...model, pointCloud, coverage: "unknown", asking: false, requestError: null };
  return [next, model.asking ? [effects.stopBackground, effects.closePermissionDialog] : [effects.stopBackground]];
}

export function updateMap(model: MapModel, msg: MapMsg, effects: MapEffects): [MapModel, Effect<MapMsg>[]] {
  switch (msg.type) {
    case "layersChanged":
      return layersChanged(model, msg.pointCloud, effects);
    case "mapChanged":
      return mapChanged(model, msg.open, effects);
    case "buttonClicked":
      if (model.open) return [model, [effects.closeMap]];
      return [model, model.pointCloud ? [effects.openMap] : []];
    case "coverageChanged":
      return askOnce(model.coverage === msg.coverage ? model : { ...model, coverage: msg.coverage }, effects);
    case "requestEnded":
      return [model.requestError === msg.error ? model : { ...model, requestError: msg.error }, []];
    case "showBackgroundClicked":
      return model.asking ? [model, []] : [{ ...model, asking: true }, [effects.askPermission]];
    case "hideBackgroundClicked":
      return [{ ...model, permission: "denied", requestError: null }, [effects.savePermission("denied"), effects.clearTiles]];
    case "permissionAnswered": {
      const permission: Permission = msg.allowed ? "allowed" : "denied";
      const answered = { ...model, permission, asking: false };
      return [answered, [effects.savePermission(permission), effects.closePermissionDialog, ...(msg.allowed ? [effects.retry] : [])]];
    }
    case "permissionDialogClosed":
      return [model.asking ? { ...model, asking: false } : model, []];
    case "retryClicked":
      return [{ ...model, requestError: null }, [effects.retry]];
    case "effectFailed":
      return [model, []];
  }
}

export function noticeOf(model: MapModel): string | null {
  if (model.open && model.coverage === "noCrs") return "座標系が分からないため、地図を重ねられません";
  if (model.open && model.coverage === "unsupportedCrs") return "この座標系には対応していないため、地図を重ねられません";
  if (model.permission === "allowed" && model.requestError !== null) return "地図を読み込めません";
  return null;
}
