import { autoFinishCount, MIN_POINTS, type MeasureKind, type Vec3 } from "../state/measure";
import type { Effect } from "./tea";

export interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

export interface Notice {
  readonly text: string;
}

type MeasureInput = { readonly type: "pick"; readonly at: CanvasPoint } | { readonly type: "finish" };

export interface MeasureModel {
  readonly mode: MeasureKind | null;
  readonly points: readonly Vec3[];
  readonly notice: Notice | null;
  readonly session: number;
  readonly waitingInputs: readonly MeasureInput[];
  readonly picking: boolean;
}

export type MeasureMsg =
  | { type: "toggled"; kind: MeasureKind }
  | { type: "stopped" }
  | { type: "canvasClicked"; at: CanvasPoint }
  | { type: "finishRequested" }
  | { type: "pointPicked"; session: number; point: Vec3 | null }
  | { type: "noticeExpired"; notice: Notice }
  | { type: "effectFailed"; error: unknown };

export interface MeasureEffects {
  pickPoint(at: CanvasPoint, session: number): Effect<MeasureMsg>;
  addMeasurement(kind: MeasureKind, points: readonly Vec3[]): Effect<MeasureMsg>;
  expireNotice(notice: Notice): Effect<MeasureMsg>;
  reportFailure(error: unknown): Effect<MeasureMsg>;
}

type Step = [MeasureModel, Effect<MeasureMsg>[]];

export const INITIAL_MEASURE_MODEL: MeasureModel = { mode: null, points: [], notice: null, session: 0, waitingInputs: [], picking: false };

export function measureGuide(kind: MeasureKind, count: number): string {
  if (kind !== "area") return count === 0 ? "1点目を選ぶ" : "2点目を選ぶ";
  if (count < MIN_POINTS.area) return `角を選ぶ（${count}点）`;
  return `角を選ぶ（${count}点）。「確定」で測る`;
}

export function updateMeasure(model: MeasureModel, msg: MeasureMsg, effects: MeasureEffects): Step {
  switch (msg.type) {
    case "toggled":
      return [startSession(model, model.mode === msg.kind ? null : msg.kind), []];
    case "stopped":
      return [startSession(model, null), []];
    case "canvasClicked":
      return queueInput(model, { type: "pick", at: msg.at }, effects);
    case "finishRequested":
      return queueInput(model, { type: "finish" }, effects);
    case "pointPicked": {
      const idle = { ...model, picking: false };
      const answered: Step = msg.session === model.session ? addPickedPoint(idle, msg.point, effects) : [idle, []];
      return thenTakeNextInput(answered, effects);
    }
    case "noticeExpired":
      return [model.notice === msg.notice ? { ...model, notice: null } : model, []];
    case "effectFailed":
      return [{ ...model, picking: false, waitingInputs: [] }, [effects.reportFailure(msg.error)]];
  }
}

function startSession(model: MeasureModel, mode: MeasureKind | null): MeasureModel {
  return { ...model, mode, points: [], waitingInputs: [], session: model.session + 1 };
}

function queueInput(model: MeasureModel, input: MeasureInput, effects: MeasureEffects): Step {
  if (model.mode === null) return [model, []];
  return thenTakeNextInput([{ ...model, waitingInputs: [...model.waitingInputs, input] }, []], effects);
}

function thenTakeNextInput([model, pending]: Step, effects: MeasureEffects): Step {
  if (model.picking || model.waitingInputs.length === 0) return [model, pending];
  const [input, ...waitingInputs] = model.waitingInputs;
  const rest = { ...model, waitingInputs };
  if (input.type === "pick") return [{ ...rest, picking: true }, [...pending, effects.pickPoint(input.at, model.session)]];
  const [finished, finishEffects] = finishArea(rest, effects);
  return thenTakeNextInput([finished, [...pending, ...finishEffects]], effects);
}

function addPickedPoint(model: MeasureModel, point: Vec3 | null, effects: MeasureEffects): Step {
  if (model.mode === null) return [model, []];
  if (point === null) return showNotice(model, "点がありません", effects);
  const points = [...model.points, point];
  if (points.length === autoFinishCount(model.mode)) return [{ ...model, points: [] }, [effects.addMeasurement(model.mode, points)]];
  return [{ ...model, points }, []];
}

function finishArea(model: MeasureModel, effects: MeasureEffects): Step {
  if (model.mode !== "area") return [model, []];
  if (model.points.length < MIN_POINTS.area) return showNotice(model, "角を3点以上選んでから確定してください", effects);
  return [{ ...model, points: [] }, [effects.addMeasurement(model.mode, model.points)]];
}

function showNotice(model: MeasureModel, text: string, effects: MeasureEffects): Step {
  const notice: Notice = { text };
  return [{ ...model, notice }, [effects.expireNotice(notice)]];
}
