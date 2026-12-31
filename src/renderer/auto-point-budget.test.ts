import { describe, expect, it } from "vitest";
import { initialAutoPointBudget, stepAutoPointBudget, withManualBudget, type AutoPointBudget, type BudgetFrame } from "./auto-point-budget";
import { MOBILE_MOVING_FRAME_TARGET_MS } from "./device-profile";
import { IDLE_BOOST_DELAY_MS } from "./idle-boost";

const START = 1_000_000;
const MAX = 4_000_000;

function poseAt(x: number): BudgetFrame["cameraPose"] {
  return { eye: [x, 0, 0], target: [0, 0, 0] };
}

function run(state: AutoPointBudget, frames: number, intervalMs: number, from: number, moving: boolean): { state: AutoPointBudget; time: number } {
  let time = from;
  for (let i = 0; i < frames; i++) {
    time += intervalMs;
    state = stepAutoPointBudget(state, { time, cameraPose: poseAt(moving ? time : 0), cameraAnimating: false });
  }
  return { state, time };
}

const REFRESH_MS = 1000 / 60;

function runDeltas(state: AutoPointBudget, deltasMs: readonly number[], from: number, moving = true): { state: AutoPointBudget; time: number } {
  let time = from;
  for (const deltaMs of deltasMs) {
    time += deltaMs;
    state = stepAutoPointBudget(state, { time, cameraPose: poseAt(moving ? time : 0), cameraAnimating: false });
  }
  return { state, time };
}

describe("stepAutoPointBudget", () => {
  it("keeps the budget at 60fps when a few frames happen to be short", () => {
    const deltas = Array.from({ length: 3600 }, (_, i) => (i % 600 < 4 ? 10 : REFRESH_MS));
    expect(runDeltas(initialAutoPointBudget(MAX, MAX), deltas, 0).state.budget).toBe(MAX);
  });

  it("keeps the budget when the first frames after a rest are short", () => {
    const rested = run(run(initialAutoPointBudget(MAX, MAX), 60, REFRESH_MS, 0, true).state, 60, REFRESH_MS, 1000, false);
    const moved = runDeltas(rested.state, [5, 8, 10, ...Array<number>(1200).fill(REFRESH_MS)], rested.time);
    expect(moved.state.budget).toBe(MAX);
  });

  it("shrinks the budget when a quarter of the frames meet the refresh and the rest take two", () => {
    const deltas = Array.from({ length: 600 }, (_, i) => (i % 4 === 0 ? REFRESH_MS : REFRESH_MS * 2));
    expect(runDeltas(initialAutoPointBudget(START, MAX), deltas, 0).state.budget).toBeLessThan(START);
  });

  it("does not take the slow frames of a long rest for the refresh interval", () => {
    const moving = run(initialAutoPointBudget(START, MAX), 60, REFRESH_MS, 0, true);
    const rested = run(moving.state, 1200, 60, moving.time, false);
    const slow = run(rested.state, 120, REFRESH_MS * 2, rested.time, true);
    expect(slow.state.budget).toBeLessThan(moving.state.budget);
  });

  it("learns the refresh interval at rest when the start was too slow to learn it", () => {
    const started = run(initialAutoPointBudget(START, MAX), 15, 40, 0, true);
    const rested = run(started.state, 600, REFRESH_MS, started.time, false);
    const slow = run(rested.state, 120, REFRESH_MS * 3, rested.time, true);
    expect(slow.state.budget).toBeLessThan(START);
  });

  it("keeps the budget on a 30Hz screen through many short moves", () => {
    let current = { state: initialAutoPointBudget(MAX, MAX), time: 0 };
    for (let move = 0; move < 40; move++) {
      current = run(current.state, 3, 1000 / 30, current.time, true);
      current = run(current.state, 45, 1000 / 30, current.time, false);
    }
    expect(run(current.state, 3, 1000 / 30, current.time, true).state.budget).toBe(MAX);
  });

  it("learns a 144Hz refresh and shrinks when frames take two of them", () => {
    const fast = run(initialAutoPointBudget(START, MAX), 60, 1000 / 144, 0, true);
    const slow = run(fast.state, 300, 2000 / 144, fast.time, true);
    expect(slow.state.budget).toBeLessThan(fast.state.budget);
  });

  it("shrinks the budget while the camera moves and frames miss the refresh", () => {
    const fast = run(initialAutoPointBudget(START, MAX), 30, 16, 0, true);
    const slow = run(fast.state, 60, 100, fast.time, true);
    expect(slow.state.budget).toBeLessThan(fast.state.budget);
  });

  it("goes to the maximum once the camera rests, and back to the old value on the first frame that moves", () => {
    const moving = run(initialAutoPointBudget(START, MAX), 5, 16, 0, true);
    const resting = run(moving.state, Math.ceil(IDLE_BOOST_DELAY_MS / 16) + 2, 16, moving.time, false);
    expect(resting.state.budget).toBe(MAX);
    const movedAgain = stepAutoPointBudget(resting.state, { time: resting.time + 16, cameraPose: poseAt(5), cameraAnimating: false });
    expect(movedAgain.budget).toBe(moving.state.budget);
    expect(movedAgain.recentFrameDeltasMs).toEqual([]);
  });

  describe("on a tablet that draws 460,000 points in one refresh of a 60Hz screen", () => {
    const POINTS_PER_REFRESH = 460_000;
    const TABLET_MAX = 1_677_721;

    function budgetsWhileMoving(movingFrameTargetMs: number, seconds: number): number[] {
      let state = initialAutoPointBudget(TABLET_MAX, TABLET_MAX, movingFrameTargetMs);
      const rested = run(state, 60, REFRESH_MS, 0, false);
      state = rested.state;
      let time = rested.time;
      const drawnBudgets = [state.budget, state.budget];
      const budgets: number[] = [];
      while (time < rested.time + seconds * 1000) {
        time += Math.ceil(drawnBudgets.shift()! / POINTS_PER_REFRESH) * REFRESH_MS;
        state = stepAutoPointBudget(state, { time, cameraPose: poseAt(time), cameraAnimating: false });
        drawnBudgets.push(state.budget);
        budgets.push(state.budget);
      }
      return budgets;
    }

    it("keeps the points that fit in 30fps while the camera moves", () => {
      const budgets = budgetsWhileMoving(MOBILE_MOVING_FRAME_TARGET_MS, 20);
      expect(Math.min(...budgets)).toBeGreaterThan(POINTS_PER_REFRESH * 1.25);
      expect(budgets[budgets.length - 1]).toBeLessThan(POINTS_PER_REFRESH * 2.5);
    });
  });

  it("leaves a budget set by hand alone", () => {
    const manual = withManualBudget(initialAutoPointBudget(START, MAX), 123_456.7);
    expect(manual.budget).toBe(123_456);
    expect(run(manual, 100, 100, 0, true).state.budget).toBe(123_456);
    expect(run(manual, 100, 16, 0, false).state.budget).toBe(123_456);
  });
});
