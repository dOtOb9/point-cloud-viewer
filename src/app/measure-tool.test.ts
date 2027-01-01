import { describe, expect, it } from "vitest";
import type { Vec3 } from "../state/measure";
import { INITIAL_MEASURE_MODEL, measureGuide, updateMeasure, type MeasureEffects, type MeasureModel, type MeasureMsg } from "./measure-tool";
import type { Effect } from "./tea";

function runMessages(...msgs: (MeasureMsg | ((model: MeasureModel) => MeasureMsg))[]) {
  const ran: unknown[] = [];
  const record = (...entry: unknown[]): Effect<MeasureMsg> => {
    ran.push(entry);
    return () => {};
  };
  const effects: MeasureEffects = {
    pickPoint: (at, session) => record("pick", at.x, session),
    addMeasurement: (kind, points) => record("add", kind, points),
    expireNotice: () => record("expireNotice"),
    reportFailure: (error) => record("report", error),
  };
  let model = INITIAL_MEASURE_MODEL;
  for (const msg of msgs) model = updateMeasure(model, typeof msg === "function" ? msg(model) : msg, effects)[0];
  return { model, ran };
}

const toggled = (kind: "distance" | "area"): MeasureMsg => ({ type: "toggled", kind });
const click = (x: number): MeasureMsg => ({ type: "canvasClicked", at: { x, y: 0 } });
const picked = (point: Vec3 | null, session = 1): MeasureMsg => ({ type: "pointPicked", session, point });
const FINISH: MeasureMsg = { type: "finishRequested" };
const A: Vec3 = [1, 0, 0];
const B: Vec3 = [2, 0, 0];
const C: Vec3 = [3, 1, 0];

describe("updateMeasure", () => {
  it("ignores clicks and finish while no kind is chosen", () => {
    expect(runMessages(click(1), FINISH)).toEqual({ model: INITIAL_MEASURE_MODEL, ran: [] });
  });

  it("stops when the same kind is toggled again, and starts over on another kind", () => {
    expect(runMessages(toggled("area"), toggled("area")).model.mode).toBeNull();
    const switched = runMessages(toggled("area"), click(1), picked(A), toggled("distance")).model;
    expect(switched).toMatchObject({ mode: "distance", points: [] });
  });

  it("adds a distance at the second point and is ready for the next one", () => {
    const { model, ran } = runMessages(toggled("distance"), click(1), picked(A), click(2), picked(B));
    expect(ran).toEqual([["pick", 1, 1], ["pick", 2, 1], ["add", "distance", [A, B]]]);
    expect(model).toMatchObject({ mode: "distance", points: [] });
  });

  it("picks quick clicks one at a time, in order", () => {
    const { ran } = runMessages(toggled("area"), click(1), click(2));
    expect(ran).toEqual([["pick", 1, 1]]);
    expect(runMessages(toggled("area"), click(1), click(2), picked(A)).ran).toEqual([["pick", 1, 1], ["pick", 2, 1]]);
  });

  it("finishes an area only after the clicks made before the finish are picked", () => {
    const { model, ran } = runMessages(toggled("area"), click(1), click(2), click(3), FINISH, picked(A), picked(B), picked(C));
    expect(ran[ran.length - 1]).toEqual(["add", "area", [A, B, C]]);
    expect(model.points).toEqual([]);
  });

  it("keeps the points and explains when an area has fewer than three", () => {
    const { model } = runMessages(toggled("area"), click(1), picked(A), click(2), picked(B), FINISH);
    expect(model.points).toEqual([A, B]);
    expect(model.notice?.text).toBe("角を3点以上選んでから確定してください");
  });

  it("ignores finish for a distance", () => {
    const { model } = runMessages(toggled("distance"), click(1), picked(A), FINISH);
    expect(model).toMatchObject({ points: [A], notice: null });
  });

  it("explains a click on the background and keeps the earlier points", () => {
    const { model } = runMessages(toggled("area"), click(1), picked(A), click(2), picked(null));
    expect(model).toMatchObject({ points: [A], notice: { text: "点がありません" } });
  });

  it("drops a pick that comes back after the tool was stopped or restarted", () => {
    expect(runMessages(toggled("area"), click(1), { type: "stopped" }, picked(A)).model).toMatchObject({ mode: null, points: [] });
    const restarted = runMessages(toggled("area"), click(1), toggled("distance"), click(2), picked(A, 1));
    expect(restarted.model.points).toEqual([]);
    expect(restarted.ran).toEqual([["pick", 1, 1], ["pick", 2, 2]]);
  });

  it("expires only the notice that is still shown", () => {
    const old = { text: "点がありません" };
    const shown = runMessages(toggled("area"), FINISH, { type: "noticeExpired", notice: old }).model;
    expect(shown.notice).not.toBeNull();
    const expired = runMessages(toggled("area"), FINISH, (model) => ({ type: "noticeExpired", notice: model.notice ?? old })).model;
    expect(expired.notice).toBeNull();
  });

  it("reports a failed effect and accepts clicks again", () => {
    const { ran } = runMessages(toggled("area"), click(1), { type: "effectFailed", error: "boom" }, click(2));
    expect(ran).toEqual([["pick", 1, 1], ["report", "boom"], ["pick", 2, 1]]);
  });
});

describe("measureGuide", () => {
  it.each([
    ["distance", 0, "1点目を選ぶ"],
    ["height", 1, "2点目を選ぶ"],
    ["area", 2, "角を選ぶ（2点）"],
    ["area", 3, "角を選ぶ（3点）。「確定」で測る"],
  ] as const)("says the next step for %s with %i points", (kind, count, guide) => {
    expect(measureGuide(kind, count)).toBe(guide);
  });
});
