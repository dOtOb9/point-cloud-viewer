import { describe, expect, it } from "vitest";
import type { Effect } from "../../plugin-api";
import { fixedLayerState, initialMapModel, isBackgroundShown, noticeOf, parsePermission, updateMap, type MapEffects, type MapModel, type MapMsg, type Permission } from "./model";

const named = (name: string): Effect<MapMsg> => Object.assign(() => {}, { effectName: name });

const effects: MapEffects = {
  openMap: named("openMap"),
  closeMap: named("closeMap"),
  startBackground: named("startBackground"),
  stopBackground: named("stopBackground"),
  clearTiles: named("clearTiles"),
  retry: named("retry"),
  askPermission: named("askPermission"),
  closePermissionDialog: named("closePermissionDialog"),
  savePermission: (permission) => named(`save ${permission}`),
  saveVisible: (visible) => named(`save visible ${visible}`),
};

function run(model: MapModel, ...messages: MapMsg[]): [MapModel, string[]] {
  let names: string[] = [];
  let current = model;
  for (const msg of messages) {
    const [next, list] = updateMap(current, msg, effects);
    current = next;
    names = list.map((effect) => (effect as unknown as { effectName: string }).effectName);
  }
  return [current, names];
}

const withCloud = (permission: Permission): MapModel => ({ ...initialMapModel(permission, true), pointCloud: true });
const closed = withCloud("notAsked");
const OPEN: MapMsg = { type: "mapChanged", open: true };
const COVERED: MapMsg = { type: "coverageChanged", coverage: "ok" };

describe("the map button", () => {
  it("opens the map only while there is a point cloud", () => {
    expect(run(closed, { type: "buttonClicked" })[1]).toEqual(["openMap"]);
    expect(run(initialMapModel("notAsked", true), { type: "buttonClicked" })[1]).toEqual([]);
  });

  it("closes an open map even without a point cloud", () => {
    expect(run(initialMapModel("notAsked", true), OPEN, { type: "buttonClicked" })[1]).toEqual(["closeMap"]);
  });

  it("changes the model only when the host says the map opened or closed", () => {
    expect(run(closed, { type: "buttonClicked" })[0]).toBe(closed);
    expect(run(closed, OPEN)).toEqual([expect.objectContaining({ open: true }), []]);
  });
});

describe("the background, on the map and in 3D", () => {
  it("runs while there is a point cloud, whether the map is open or not", () => {
    expect(run(initialMapModel("allowed", true), { type: "layersChanged", pointCloud: true })[1]).toEqual(["startBackground"]);
    expect(run(closed, OPEN, { type: "mapChanged", open: false })[1]).toEqual([]);
    expect(run(closed, { type: "layersChanged", pointCloud: false })[1]).toEqual(["stopBackground"]);
  });

  it("asks for the permission in 3D only when the user checks the layer", () => {
    expect(run(closed, COVERED)[1]).toEqual([]);
    expect(run(closed, COVERED, { type: "visibleChanged", visible: true })[1]).toEqual(["askPermission"]);
    expect(run(closed, COVERED, OPEN)[1]).toEqual(["askPermission"]);
  });
});

describe("the permission to talk to the map server", () => {
  it("is asked once per opening, and only where the map can be laid under the points", () => {
    expect(run(closed, OPEN)[1]).not.toContain("askPermission");
    expect(run(closed, OPEN, { type: "coverageChanged", coverage: "unsupportedCrs" })[1]).toEqual([]);
    expect(run(closed, OPEN, COVERED)[1]).toEqual(["askPermission"]);
    expect(run(closed, OPEN, COVERED, { type: "permissionDialogClosed" }, COVERED)[1]).toEqual([]);
  });

  it("is not asked again after an answer", () => {
    for (const permission of ["allowed", "denied"] as const) expect(run(withCloud(permission), OPEN, COVERED)[1]).toEqual([]);
  });

  it("is saved, and allowing starts loading at once", () => {
    const [allowed, afterAllow] = run(closed, OPEN, COVERED, { type: "permissionAnswered", allowed: true });
    expect(allowed.permission).toBe("allowed");
    expect(afterAllow).toEqual(["save allowed", "closePermissionDialog", "save visible true", "retry"]);
    const [denied, afterDeny] = run(closed, OPEN, COVERED, { type: "permissionAnswered", allowed: false });
    expect(denied.permission).toBe("denied");
    expect(afterDeny).toEqual(["save denied", "closePermissionDialog"]);
  });

  it("is not asked again when the layer is hidden and shown", () => {
    const [hidden, afterHiding] = run(withCloud("allowed"), COVERED, { type: "visibleChanged", visible: false });
    expect([hidden.permission, isBackgroundShown(hidden)]).toEqual(["allowed", false]);
    expect(afterHiding).toEqual(["save visible false", "clearTiles"]);
    const [shown, afterShowing] = run(hidden, { type: "visibleChanged", visible: true });
    expect(isBackgroundShown(shown)).toBe(true);
    expect(afterShowing).toEqual(["save visible true", "retry"]);
  });

  it("is asked again when the layer is checked after a refusal", () => {
    expect(run(withCloud("denied"), COVERED, { type: "visibleChanged", visible: true })[1]).toEqual(["askPermission"]);
  });

  it("closes the question together with the map", () => {
    expect(run(closed, OPEN, COVERED, { type: "mapChanged", open: false })[1]).toEqual(["closePermissionDialog"]);
  });

  it("treats an unknown stored value as not asked", () => {
    expect([null, "allowed", "denied", "yes"].map(parsePermission)).toEqual(["notAsked", "allowed", "denied", "notAsked"]);
  });
});

describe("what the map says when there is no background", () => {
  it("names the reason, and says nothing while everything works", () => {
    const at = (coverage: MapModel["coverage"], requestError: string | null = null) => noticeOf({ ...withCloud("allowed"), open: true, coverage, requestError });
    expect(at("noCrs")).toContain("座標系が分からない");
    expect(at("unsupportedCrs")).toContain("対応していない");
    expect(at("ok", "offline")).toBe("地図を読み込めません");
    expect(at("ok")).toBeNull();
  });

  it("does not mention the coordinate system in 3D, where a map was not asked for", () => {
    expect(noticeOf({ ...withCloud("allowed"), coverage: "noCrs" })).toBeNull();
  });
});

describe("the row in the layer list", () => {
  it("is checked only while the map is shown, and cannot be used where there is no map, with the reason", () => {
    expect(fixedLayerState({ ...withCloud("allowed"), coverage: "ok" })).toEqual({ visible: true, enabled: true, disabledReason: undefined });
    expect(fixedLayerState({ ...withCloud("notAsked"), coverage: "ok" })).toMatchObject({ visible: false, enabled: true });
    const abroad = fixedLayerState({ ...withCloud("allowed"), coverage: "unsupportedCrs" });
    expect(abroad).toMatchObject({ visible: false, enabled: false });
    expect(abroad.disabledReason).toContain("対応していない");
  });
});
