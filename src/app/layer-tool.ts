import type { SectionLinePreset } from "../datasource/api/section-line";
import type { ExtractFilter } from "../datasource/api/tools";
import type { SectionInfo } from "../state/layers";
import { pixelToNdc, sectionBox, type Vec3 } from "../state/tool-math";
import type { CanvasPoint, Notice } from "./measure-tool";
import type { Effect } from "./tea";

export const MIN_POLYGON_VERTICES = 3;

export type LayerToolMode = "select" | "section";

export interface SectionSettings {
  readonly thickness: number;
  readonly heightMin: number;
  readonly heightMax: number;
  readonly linePreset: SectionLinePreset;
}

export interface PolygonOnScreen {
  readonly vertices: readonly CanvasPoint[];
  readonly viewProj: readonly number[];
}

export interface LayerToolModel {
  readonly mode: LayerToolMode | null;
  readonly polygon: PolygonOnScreen | null;
  readonly sectionPoints: readonly Vec3[];
  readonly notice: Notice | null;
  readonly session: number;
  readonly waitingClicks: readonly CanvasPoint[];
  readonly picking: boolean;
}

export type LayerToolMsg =
  | { type: "toggled"; mode: LayerToolMode }
  | { type: "stopped" }
  | { type: "canvasClicked"; at: CanvasPoint; viewProj: readonly number[] | null }
  | { type: "pointPicked"; session: number; point: Vec3 | null }
  | { type: "cameraSampled"; viewProj: readonly number[] }
  | { type: "polygonFinishRequested"; canvas: { width: number; height: number }; viewProj: readonly number[] | null; targetLayerId: string | null }
  | { type: "sectionConfirmed"; settings: SectionSettings; up: Vec3; targetLayerId: string | null }
  | { type: "sectionCancelled" }
  | { type: "noticeExpired"; notice: Notice }
  | { type: "effectFailed"; error: unknown };

export interface LayerToolEffects {
  pickPoint(at: CanvasPoint, session: number): Effect<LayerToolMsg>;
  extractCut(layerId: string, filter: ExtractFilter): Effect<LayerToolMsg>;
  extractSection(layerId: string, filter: ExtractFilter, normal: Vec3, section: SectionInfo): Effect<LayerToolMsg>;
  expireNotice(notice: Notice): Effect<LayerToolMsg>;
  reportFailure(error: unknown): Effect<LayerToolMsg>;
}

type Step = [LayerToolModel, Effect<LayerToolMsg>[]];

const NO_LAYER_NOTICE = "点群のレイヤーを選んでから操作してください";

export const INITIAL_LAYER_TOOL_MODEL: LayerToolModel = {
  mode: null,
  polygon: null,
  sectionPoints: [],
  notice: null,
  session: 0,
  waitingClicks: [],
  picking: false,
};

export function isSectionLineDrawn(model: LayerToolModel): boolean {
  return model.mode === "section" && model.sectionPoints.length >= 2;
}

export function layerToolGuide({ mode, polygon, sectionPoints }: LayerToolModel): string {
  if (mode === "section") return sectionPoints.length === 0 ? "線の1点目を選ぶ" : "線の2点目を選ぶ";
  const count = polygon?.vertices.length ?? 0;
  if (count < MIN_POLYGON_VERTICES) return `残したい範囲の角を選ぶ（${count}点。視点を動かすと描き直し）`;
  return `角を選ぶ（${count}点）。「切り出す」で確定`;
}

export function updateLayerTool(model: LayerToolModel, msg: LayerToolMsg, effects: LayerToolEffects): Step {
  switch (msg.type) {
    case "toggled":
      return [startSession(model, model.mode === msg.mode ? null : msg.mode), []];
    case "stopped":
      return [startSession(model, null), []];
    case "canvasClicked":
      if (model.mode === "select") return addPolygonVertex(model, msg.at, msg.viewProj, effects);
      if (model.mode === "section") return thenPickNextClick([{ ...model, waitingClicks: [...model.waitingClicks, msg.at] }, []], effects);
      return [model, []];
    case "pointPicked": {
      const idle = { ...model, picking: false };
      const answered: Step = msg.session === model.session ? addSectionPoint(idle, msg.point, effects) : [idle, []];
      return thenPickNextClick(answered, effects);
    }
    case "cameraSampled":
      if (model.polygon === null || sameMatrix(model.polygon.viewProj, msg.viewProj)) return [model, []];
      return showNotice({ ...model, polygon: null }, "視点を動かしたので、多角形を描き直してください", effects);
    case "polygonFinishRequested":
      return finishPolygon(model, msg, effects);
    case "sectionConfirmed":
      return confirmSection(model, msg, effects);
    case "sectionCancelled":
      return [{ ...model, sectionPoints: [] }, []];
    case "noticeExpired":
      return [model.notice === msg.notice ? { ...model, notice: null } : model, []];
    case "effectFailed":
      return [{ ...model, picking: false, waitingClicks: [] }, [effects.reportFailure(msg.error)]];
  }
}

function startSession(model: LayerToolModel, mode: LayerToolMode | null): LayerToolModel {
  return { ...model, mode, polygon: null, sectionPoints: [], waitingClicks: [], session: model.session + 1 };
}

function addPolygonVertex(model: LayerToolModel, at: CanvasPoint, viewProj: readonly number[] | null, effects: LayerToolEffects): Step {
  if (viewProj === null) return [model, []];
  const startedHere: LayerToolModel = { ...model, polygon: { vertices: [at], viewProj: [...viewProj] } };
  if (model.polygon === null) return [startedHere, []];
  if (!sameMatrix(model.polygon.viewProj, viewProj)) return showNotice(startedHere, "視点を動かしたので、多角形を描き直します", effects);
  return [{ ...model, polygon: { ...model.polygon, vertices: [...model.polygon.vertices, at] } }, []];
}

function finishPolygon(model: LayerToolModel, msg: Extract<LayerToolMsg, { type: "polygonFinishRequested" }>, effects: LayerToolEffects): Step {
  if (model.mode !== "select") return [model, []];
  const { polygon } = model;
  if (polygon === null || polygon.vertices.length < MIN_POLYGON_VERTICES) {
    return showNotice(model, `角を${MIN_POLYGON_VERTICES}点以上選んでから切り出してください`, effects);
  }
  if (msg.viewProj === null || !sameMatrix(polygon.viewProj, msg.viewProj)) {
    return showNotice({ ...model, polygon: null }, "視点が動いたので、多角形を描き直してください", effects);
  }
  if (msg.targetLayerId === null) return showNotice(model, NO_LAYER_NOTICE, effects);
  const polygonNdc = polygon.vertices.map((p) => pixelToNdc(p.x, p.y, msg.canvas.width, msg.canvas.height));
  const filter: ExtractFilter = { kind: "screenPolygon", viewProj: [...polygon.viewProj], polygonNdc };
  return [startSession(model, null), [effects.extractCut(msg.targetLayerId, filter)]];
}

function thenPickNextClick([model, pending]: Step, effects: LayerToolEffects): Step {
  if (model.picking || model.waitingClicks.length === 0) return [model, pending];
  if (isSectionLineDrawn(model)) return [{ ...model, waitingClicks: [] }, pending];
  const [at, ...waitingClicks] = model.waitingClicks;
  return [{ ...model, waitingClicks, picking: true }, [...pending, effects.pickPoint(at, model.session)]];
}

function addSectionPoint(model: LayerToolModel, point: Vec3 | null, effects: LayerToolEffects): Step {
  if (point === null) return showNotice(model, "点がありません", effects);
  return [{ ...model, sectionPoints: [...model.sectionPoints, point] }, []];
}

function confirmSection(model: LayerToolModel, msg: Extract<LayerToolMsg, { type: "sectionConfirmed" }>, effects: LayerToolEffects): Step {
  if (!isSectionLineDrawn(model)) return [model, []];
  if (msg.targetLayerId === null) return showNotice(model, NO_LAYER_NOTICE, effects);
  const [a, b] = model.sectionPoints;
  const { thickness, heightMin, heightMax, linePreset } = msg.settings;
  const box = sectionBox(a, b, msg.up, thickness, heightMin, heightMax);
  if (box === null) {
    return showNotice({ ...model, sectionPoints: [] }, "2点が同じ鉛直線上にあるので、断面の向きを決められません", effects);
  }
  const section: SectionInfo = { a: [...a], b: [...b], up: [...msg.up], thickness, sourceLayerId: msg.targetLayerId, linePreset };
  return [startSession(model, null), [effects.extractSection(msg.targetLayerId, box.filter, box.normal, section)]];
}

function showNotice(model: LayerToolModel, text: string, effects: LayerToolEffects): Step {
  const notice: Notice = { text };
  return [{ ...model, notice }, [effects.expireNotice(notice)]];
}

function sameMatrix(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}
