import { describe, expect, it } from "vitest";
import { initialAutoPointBudget, stepAutoPointBudget, withManualBudget, type AutoPointBudget, type BudgetFrame } from "./auto-point-budget";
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

describe("stepAutoPointBudget", () => {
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

  it("leaves a budget set by hand alone", () => {
    const manual = withManualBudget(initialAutoPointBudget(START, MAX), 123_456.7);
    expect(manual.budget).toBe(123_456);
    expect(run(manual, 100, 100, 0, true).state.budget).toBe(123_456);
    expect(run(manual, 100, 16, 0, false).state.budget).toBe(123_456);
  });
});
