import { describe, expect, it } from "vitest";
import type { Effect } from "../../plugin-api";
import {
  backgroundButtonState,
  initialMapModel,
  isBackgroundShown,
  isPermissionAsked,
  noticeOf,
  parsePermission,
  updateMap,
  type MapEffects,
  type MapModel,
  type MapMsg,
  type Permission,
} from "./model";

const named = (name: string): Effect<MapMsg> => Object.assign(() => {}, { effectName: name });

const effects: MapEffects = {
  openMap: named("openMap"),
  closeMap: named("closeMap"),
  startBackground: named("startBackground"),
  stopBackground: named("stopBackground"),
  clearTiles: named("clearTiles"),
  retry: named("retry"),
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
const covered = (permission: Permission): MapModel => ({ ...withCloud(permission), coverage: "ok" });
const SHOWN: MapMsg = { type: "visibleChanged", visible: true };
const HIDDEN: MapMsg = { type: "visibleChanged", visible: false };

describe("the map button", () => {
  it("opens the map only while there is a point cloud", () => {
    expect(run(withCloud("notAsked"), { type: "buttonClicked" })[1]).toEqual(["openMap"]);
    expect(run(initialMapModel("notAsked", true), { type: "buttonClicked" })[1]).toEqual([]);
  });

  it("closes an open map even without a point cloud", () => {
    expect(run(initialMapModel("notAsked", true), { type: "mapChanged", open: true }, { type: "buttonClicked" })[1]).toEqual(["closeMap"]);
  });

  it("changes the model only when the host says the map opened or closed", () => {
    const model = withCloud("notAsked");
    expect(run(model, { type: "buttonClicked" })[0]).toBe(model);
    expect(run(model, { type: "mapChanged", open: true })).toEqual([expect.objectContaining({ open: true }), []]);
  });
});

describe("the background, on the map and in 3D", () => {
  it("runs while there is a point cloud", () => {
    expect(run(initialMapModel("allowed", true), { type: "layersChanged", pointCloud: true })[1]).toEqual(["startBackground"]);
    expect(run(withCloud("allowed"), { type: "layersChanged", pointCloud: false })[1]).toEqual(["stopBackground"]);
  });

  it("is shown by default once it is allowed", () => {
    expect(isBackgroundShown(run(withCloud("allowed"), { type: "coverageChanged", coverage: "ok" })[0])).toBe(true);
  });

  it("stays allowed when it is hidden and shown", () => {
    const [hidden, afterHiding] = run(covered("allowed"), HIDDEN);
    expect([hidden.permission, isBackgroundShown(hidden)]).toEqual(["allowed", false]);
    expect(afterHiding).toEqual(["save visible false", "clearTiles"]);
    expect(isBackgroundShown(run(hidden, SHOWN)[0])).toBe(true);
  });
});

describe("the permission to talk to the map server", () => {
  it("is asked as soon as a cloud can have a map, and never where it cannot", () => {
    expect(isPermissionAsked(covered("notAsked"))).toBe(true);
    for (const coverage of ["unknown", "noCrs", "unsupportedCrs"] as const) expect(isPermissionAsked({ ...withCloud("notAsked"), coverage })).toBe(false);
  });

  it("is not asked again after an answer", () => {
    const [allowed, afterAllow] = run(covered("notAsked"), { type: "permissionAnswered", allowed: true });
    expect([isPermissionAsked(allowed), isBackgroundShown(allowed)]).toEqual([false, true]);
    expect(afterAllow).toEqual(["save allowed", "save visible true", "retry"]);
    const [denied, afterDeny] = run(covered("notAsked"), { type: "permissionAnswered", allowed: false });
    expect([isPermissionAsked(denied), isBackgroundShown(denied)]).toEqual([false, false]);
    expect(afterDeny).toEqual(["save denied"]);
  });

  it("is given by switching the background on, whose button says what is sent", () => {
    for (const permission of ["notAsked", "denied"] as const) {
      expect(backgroundButtonState(covered(permission)).note).toContain("国土地理院に伝わります");
      expect(run(covered(permission), SHOWN)[0].permission).toBe("allowed");
    }
  });

  it("treats an unknown stored value as not asked", () => {
    expect([null, "allowed", "denied", "yes"].map(parsePermission)).toEqual(["notAsked", "allowed", "denied", "notAsked"]);
  });
});

describe("what the map says when there is no background", () => {
  const at = (change: Partial<MapModel>) => noticeOf({ ...covered("allowed"), open: true, ...change });

  it("names the reason, and says nothing while everything works", () => {
    expect(at({ coverage: "noCrs" })).toContain("座標系が分からない");
    expect(at({ coverage: "unsupportedCrs" })).toContain("対応していない");
    expect(at({ requestError: "offline" })).toBe("地図を読み込めません");
    expect(at({})).toBeNull();
  });

  it("does not show an old failure when the map is switched on again", () => {
    const [shownAgain] = run(covered("allowed"), HIDDEN, { type: "requestEnded", error: "offline" }, SHOWN);
    expect(noticeOf(shownAgain)).toBeNull();
  });

  it("leaves the coordinate system to the background button in 3D", () => {
    expect(at({ open: false, coverage: "noCrs" })).toBeNull();
    expect(backgroundButtonState({ ...withCloud("allowed"), coverage: "noCrs" })).toEqual({
      visible: false,
      enabled: false,
      note: "座標系が分からないため、地図を重ねられません",
    });
  });
});
