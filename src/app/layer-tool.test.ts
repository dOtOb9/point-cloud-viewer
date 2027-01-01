import { describe, expect, it } from "vitest";
import { sectionBox, type Vec3 } from "../state/tool-math";
import { INITIAL_LAYER_TOOL_MODEL, isSectionLineDrawn, layerToolGuide, updateLayerTool, type LayerToolEffects, type LayerToolMsg } from "./layer-tool";
import type { Effect } from "./tea";

function runMessages(...msgs: LayerToolMsg[]) {
  const ran: unknown[][] = [];
  const record = (...entry: unknown[]): Effect<LayerToolMsg> => {
    ran.push(entry);
    return () => {};
  };
  const effects: LayerToolEffects = {
    pickPoint: (at, session) => record("pick", at.x, session),
    extractCut: (layerId, filter) => record("cut", layerId, filter),
    extractSection: (layerId, filter, normal, section) => record("section", layerId, filter, normal, section),
    expireNotice: () => record("expireNotice"),
    reportFailure: (error) => record("report", error),
  };
  let model = INITIAL_LAYER_TOOL_MODEL;
  for (const msg of msgs) model = updateLayerTool(model, msg, effects)[0];
  return { model, ran };
}

const VIEW = Array.from({ length: 16 }, (_, i) => i);
const MOVED_VIEW = VIEW.map((v, i) => (i === 15 ? v + 0.001 : v));
const SELECT: LayerToolMsg = { type: "toggled", mode: "select" };
const SECTION: LayerToolMsg = { type: "toggled", mode: "section" };
const click = (x: number, y = 0, viewProj: number[] | null = VIEW): LayerToolMsg => ({ type: "canvasClicked", at: { x, y }, viewProj });
const picked = (point: Vec3 | null, session = 1): LayerToolMsg => ({ type: "pointPicked", session, point });
const finish = (viewProj: number[] | null = VIEW, targetLayerId: string | null = "layer-1"): LayerToolMsg => ({
  type: "polygonFinishRequested",
  canvas: { width: 100, height: 50 },
  viewProj,
  targetLayerId,
});
const UP: Vec3 = [0, 0, 1];
const SETTINGS = { thickness: 2, heightMin: 0, heightMax: 10, linePreset: "standard" } as const;
const confirm = (targetLayerId: string | null = "layer-1"): LayerToolMsg => ({ type: "sectionConfirmed", settings: SETTINGS, up: UP, targetLayerId });
const TRIANGLE = [click(0, 0), click(100, 0), click(50, 50)];

describe("updateLayerTool: cutting with a polygon", () => {
  it("cuts the target layer with the polygon in NDC and leaves the tool", () => {
    const { model, ran } = runMessages(SELECT, ...TRIANGLE, finish());
    expect(ran).toEqual([["cut", "layer-1", { kind: "screenPolygon", viewProj: VIEW, polygonNdc: [[-1, 1], [1, 1], [0, -1]] }]]);
    expect(model).toMatchObject({ mode: null, polygon: null });
  });

  it("does not finish with fewer than three vertices", () => {
    const { model } = runMessages(SELECT, click(1), click(2), finish());
    expect(model.polygon?.vertices).toHaveLength(2);
    expect(model.notice?.text).toBe("角を3点以上選んでから切り出してください");
  });

  it("throws the polygon away when the camera moves", () => {
    expect(runMessages(SELECT, ...TRIANGLE, { type: "cameraSampled", viewProj: VIEW }).model.polygon?.vertices).toHaveLength(3);
    const moved = runMessages(SELECT, ...TRIANGLE, { type: "cameraSampled", viewProj: MOVED_VIEW }).model;
    expect(moved).toMatchObject({ mode: "select", polygon: null, notice: { text: "視点を動かしたので、多角形を描き直してください" } });
  });

  it("starts a new polygon at a click from another view", () => {
    const { model } = runMessages(SELECT, ...TRIANGLE, click(7, 8, MOVED_VIEW));
    expect(model.polygon).toEqual({ vertices: [{ x: 7, y: 8 }], viewProj: MOVED_VIEW });
    expect(model.notice?.text).toBe("視点を動かしたので、多角形を描き直します");
  });

  it.each([[MOVED_VIEW], [null]])("does not cut when the view at the finish is another one or unknown", (viewProj) => {
    const { model, ran } = runMessages(SELECT, ...TRIANGLE, finish(viewProj));
    expect(ran).toEqual([["expireNotice"]]);
    expect(model).toMatchObject({ mode: "select", polygon: null });
  });

  it("keeps the polygon when no point cloud layer is selected", () => {
    const { model } = runMessages(SELECT, ...TRIANGLE, finish(VIEW, null));
    expect(model.polygon?.vertices).toHaveLength(3);
    expect(model.notice?.text).toBe("点群のレイヤーを選んでから操作してください");
  });

  it("ignores a click while nothing is drawn on the screen yet", () => {
    expect(runMessages(SELECT, click(1, 1, null)).model.polygon).toBeNull();
  });
});

describe("updateLayerTool: drawing a section line", () => {
  const A: Vec3 = [0, 0, 0];
  const B: Vec3 = [10, 0, 0];
  const LINE = [SECTION, click(1), picked(A), click(2), picked(B)];

  it("is ready for the dialog at the second point, and picks no third one", () => {
    expect(isSectionLineDrawn(runMessages(SECTION, click(1), picked(A)).model)).toBe(false);
    const { model, ran } = runMessages(...LINE, click(3));
    expect(isSectionLineDrawn(model)).toBe(true);
    expect(ran).toEqual([["pick", 1, 1], ["pick", 2, 1]]);
    expect(model.waitingClicks).toEqual([]);
  });

  it("picks quick clicks one at a time and drops those after the second point", () => {
    const { model, ran } = runMessages(SECTION, click(1), click(2), click(3), picked(A), picked(B));
    expect(ran).toEqual([["pick", 1, 1], ["pick", 2, 1]]);
    expect(model).toMatchObject({ sectionPoints: [A, B], waitingClicks: [], picking: false });
  });

  it("makes the section from the line and the settings, and leaves the tool", () => {
    const { model, ran } = runMessages(...LINE, confirm());
    const box = sectionBox(A, B, UP, 2, 0, 10);
    const section = { a: A, b: B, up: UP, thickness: 2, sourceLayerId: "layer-1", linePreset: "standard" };
    expect(ran[ran.length - 1]).toEqual(["section", "layer-1", box?.filter, box?.normal, section]);
    expect(model).toMatchObject({ mode: null, sectionPoints: [] });
  });

  it("asks for a new line when both points are on one vertical line", () => {
    const { model } = runMessages(SECTION, click(1), picked(A), click(2), picked([0, 0, 5]), confirm());
    expect(model).toMatchObject({ mode: "section", sectionPoints: [], notice: { text: "2点が同じ鉛直線上にあるので、断面の向きを決められません" } });
  });

  it("keeps the line when no point cloud layer is selected", () => {
    const { model } = runMessages(...LINE, confirm(null));
    expect(model.sectionPoints).toEqual([A, B]);
    expect(model.notice?.text).toBe("点群のレイヤーを選んでから操作してください");
  });

  it("does nothing on a confirm before the second point", () => {
    expect(runMessages(SECTION, click(1), picked(A), confirm()).ran).toEqual([["pick", 1, 1]]);
  });

  it("goes back to the first point on cancel, still in the tool", () => {
    expect(runMessages(...LINE, { type: "sectionCancelled" }).model).toMatchObject({ mode: "section", sectionPoints: [] });
  });

  it("drops a pick that comes back after the tool was switched", () => {
    expect(runMessages(SECTION, click(1), SELECT, picked(A)).model).toMatchObject({ mode: "select", sectionPoints: [], picking: false });
  });

  it("explains a click on the background", () => {
    expect(runMessages(SECTION, click(1), picked(null)).model).toMatchObject({ sectionPoints: [], notice: { text: "点がありません" } });
  });

  it("reports a failed effect and accepts clicks again", () => {
    const { ran } = runMessages(SECTION, click(1), { type: "effectFailed", error: "boom" }, click(2));
    expect(ran).toEqual([["pick", 1, 1], ["report", "boom"], ["pick", 2, 1]]);
  });
});

describe("layerToolGuide", () => {
  it.each([
    [[SELECT], "残したい範囲の角を選ぶ（0点。視点を動かすと描き直し）"],
    [[SELECT, ...TRIANGLE], "角を選ぶ（3点）。「切り出す」で確定"],
    [[SECTION], "線の1点目を選ぶ"],
    [[SECTION, click(1), picked([0, 0, 0])], "線の2点目を選ぶ"],
  ])("says the next step without naming a device (%#)", (msgs, guide) => {
    expect(layerToolGuide(runMessages(...msgs).model)).toBe(guide);
  });
});
