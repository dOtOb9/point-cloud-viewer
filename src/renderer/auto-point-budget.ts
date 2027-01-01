import { cameraPoseChanged, INITIAL_IDLE_BOOST_STATE, stepIdleBoost, type CameraPose, type IdleBoostState } from "./idle-boost";
import {
  DEFAULT_POINT_BUDGET_TUNING,
  evaluatePointBudget,
  updateRefreshIntervalEstimate,
  type RefreshIntervalEstimate,
} from "./point-budget";

const MIN_BUDGET = 200_000;
const FRAME_HISTORY = 20;
const ADJUST_INTERVAL_MS = 500;
const SHORT_FRAMES_IGNORED_AS_JITTER = 4;

export interface AutoPointBudget {
  readonly budget: number;
  readonly enabled: boolean;
  readonly max: number;
  readonly movingFrameTargetMs: number | null;
  readonly recentFrameDeltasMs: readonly number[];
  readonly allFrameDeltasMs: readonly number[];
  readonly previousFrameTime: number | null;
  readonly lastAdjustAt: number;
  readonly consecutiveHits: number;
  readonly refreshInterval: RefreshIntervalEstimate | null;
  readonly idleBoost: IdleBoostState;
  readonly previousCameraPose: CameraPose | null;
}

export interface BudgetFrame {
  time: number;
  cameraPose: CameraPose;
  cameraAnimating: boolean;
  previousFrameDrawn: boolean;
}

export function initialAutoPointBudget(start: number, max: number, movingFrameTargetMs: number | null = null): AutoPointBudget {
  return {
    budget: start,
    enabled: true,
    max,
    movingFrameTargetMs,
    recentFrameDeltasMs: [],
    allFrameDeltasMs: [],
    previousFrameTime: null,
    lastAdjustAt: 0,
    consecutiveHits: 0,
    refreshInterval: null,
    idleBoost: INITIAL_IDLE_BOOST_STATE,
    previousCameraPose: null,
  };
}

export function withManualBudget(state: AutoPointBudget, budget: number): AutoPointBudget {
  return { ...state, enabled: false, budget: Math.max(1, Math.floor(budget)) };
}

export function stepAutoPointBudget(state: AutoPointBudget, frame: BudgetFrame): AutoPointBudget {
  const { state: boosted, adjustPaused } = boostWhileIdle(recordFrameDelta(state, frame), frame);
  return adjustPaused || !frame.previousFrameDrawn ? boosted : adjustToFrameTimes(boosted, frame.time);
}

function recordFrameDelta(state: AutoPointBudget, { time, previousFrameDrawn }: BudgetFrame): AutoPointBudget {
  if (state.previousFrameTime === null) return { ...state, previousFrameTime: time };
  const deltaMs = time - state.previousFrameTime;
  const allFrameDeltasMs = [...state.allFrameDeltasMs, deltaMs].slice(-FRAME_HISTORY);
  return {
    ...state,
    previousFrameTime: time,
    allFrameDeltasMs,
    recentFrameDeltasMs: previousFrameDrawn ? [...state.recentFrameDeltasMs, deltaMs].slice(-FRAME_HISTORY) : state.recentFrameDeltasMs,
    refreshInterval: learnRefreshInterval(state, allFrameDeltasMs, time),
  };
}

function learnRefreshInterval(state: AutoPointBudget, frameDeltasMs: readonly number[], time: number): RefreshIntervalEstimate | null {
  const { refreshInterval, idleBoost } = state;
  if (frameDeltasMs.length < FRAME_HISTORY) return refreshInterval;
  const candidateMs = [...frameDeltasMs].sort((a, b) => a - b)[SHORT_FRAMES_IGNORED_AS_JITTER];
  const slowedByBoost = idleBoost.boosting && refreshInterval !== null && candidateMs >= refreshInterval.intervalMs;
  return slowedByBoost ? refreshInterval : updateRefreshIntervalEstimate(refreshInterval, candidateMs, time);
}

function boostWhileIdle(state: AutoPointBudget, frame: BudgetFrame): { state: AutoPointBudget; adjustPaused: boolean } {
  const { state: idleBoost, action, aimdPaused } = stepIdleBoost(state.idleBoost, {
    nowMs: frame.time,
    cameraActive: frame.cameraAnimating || cameraPoseChanged(state.previousCameraPose, frame.cameraPose),
    autoEnabled: state.enabled,
    currentBudget: state.budget,
    maxBudget: state.max,
  });
  const next = { ...state, idleBoost, previousCameraPose: frame.cameraPose };
  switch (action.kind) {
    case "none":
      return { state: next, adjustPaused: aimdPaused };
    case "boost":
      return { state: { ...next, budget: action.budget }, adjustPaused: aimdPaused };
    case "restore":
      return {
        state: { ...next, budget: action.budget, recentFrameDeltasMs: [], allFrameDeltasMs: [], consecutiveHits: 0, lastAdjustAt: frame.time },
        adjustPaused: aimdPaused,
      };
  }
}

function adjustToFrameTimes(state: AutoPointBudget, time: number): AutoPointBudget {
  if (!state.enabled || time - state.lastAdjustAt < ADJUST_INTERVAL_MS || state.recentFrameDeltasMs.length === 0) return state;
  if (state.refreshInterval === null) return state;
  const { budget, consecutiveHits } = evaluatePointBudget(
    { budget: state.budget, consecutiveHits: state.consecutiveHits },
    state.recentFrameDeltasMs,
    state.movingFrameTargetMs ?? state.refreshInterval.intervalMs,
    { ...DEFAULT_POINT_BUDGET_TUNING, limits: { min: MIN_BUDGET, max: state.max } },
  );
  return { ...state, budget, consecutiveHits, lastAdjustAt: time };
}
