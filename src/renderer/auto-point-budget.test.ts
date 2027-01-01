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
    state = stepAutoPointBudget(state, { time, cameraPose: poseAt(moving ? time : 0), cameraAnimating: false, previousFrameDrawn: true });
  }
  return { state, time };
}

const REFRESH_MS = 1000 / 60;

function runDeltas(state: AutoPointBudget, deltasMs: readonly number[], from: number, moving = true): { state: AutoPointBudget; time: number } {
  let time = from;
  for (const deltaMs of deltasMs) {
    time += deltaMs;
    state = stepAutoPointBudget(state, { time, cameraPose: poseAt(moving ? time : 0), cameraAnimating: false, previousFrameDrawn: true });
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
    const movedAgain = stepAutoPointBudget(resting.state, { time: resting.time + 16, cameraPose: poseAt(5), cameraAnimating: false, previousFrameDrawn: true });
    expect(movedAgain.budget).toBe(moving.state.budget);
    expect(movedAgain.recentFrameDeltasMs).toEqual([]);
  });

  describe("on a tablet that draws a fixed number of points in one refresh", () => {
    const TABLET_MAX = 1_677_721;

    interface Tablet {
      pointsPerRefresh: number;
      refreshMs: number;
      movingFrameTargetMs: number | null;
    }

    function moveAndRest(tablet: Tablet, rounds: number, movingMs: number, restingMs: number): { lowestBudget: number; lastFps: number } {
      const beforeOpening = run(initialAutoPointBudget(TABLET_MAX, TABLET_MAX, tablet.movingFrameTargetMs), 60, tablet.refreshMs, 0, false);
      let state = beforeOpening.state;
      const drawnBudgets = [state.budget, state.budget];
      let time = beforeOpening.time;
      let lowestBudget = state.budget;
      let lastFps = 0;
      const drawFor = (durationMs: number, moving: boolean): number => {
        const end = time + durationMs;
        let frames = 0;
        for (; time < end; frames++) {
          time += Math.ceil(drawnBudgets.shift()! / tablet.pointsPerRefresh) * tablet.refreshMs;
          state = stepAutoPointBudget(state, { time, cameraPose: poseAt(moving ? time : 0), cameraAnimating: false, previousFrameDrawn: true });
          drawnBudgets.push(state.budget);
        }
        return (frames * 1000) / durationMs;
      };
      for (let round = 0; round < rounds; round++) {
        drawFor(restingMs, false);
        lastFps = drawFor(movingMs, true);
        lowestBudget = Math.min(lowestBudget, state.budget);
      }
      return { lowestBudget, lastFps };
    }

    it("keeps more points while moving than a 60fps target does", () => {
      const tablet = { pointsPerRefresh: 460_000, refreshMs: REFRESH_MS };
      const at30fps = moveAndRest({ ...tablet, movingFrameTargetMs: MOBILE_MOVING_FRAME_TARGET_MS }, 1, 20_000, 1000);
      const at60fps = moveAndRest({ ...tablet, movingFrameTargetMs: null }, 1, 20_000, 1000);
      expect(at30fps.lowestBudget).toBeGreaterThan(at60fps.lowestBudget * 1.4);
    });

    it.each([
      { hz: 60, pointsPerRefresh: 460_000 },
      { hz: 60, pointsPerRefresh: 700_000 },
      { hz: 90, pointsPerRefresh: 300_000 },
      { hz: 90, pointsPerRefresh: 460_000 },
      { hz: 120, pointsPerRefresh: 230_000 },
    ])("still draws at about 30fps after many moves on a $hz Hz screen ($pointsPerRefresh points per refresh)", ({ hz, pointsPerRefresh }) => {
      const tablet = { pointsPerRefresh, refreshMs: 1000 / hz, movingFrameTargetMs: MOBILE_MOVING_FRAME_TARGET_MS };
      expect(moveAndRest(tablet, 12, 8000, 12_000).lastFps).toBeGreaterThan(26);
      expect(moveAndRest(tablet, 1, 120_000, 1000).lastFps).toBeGreaterThan(26);
    });
  });

  it("leaves a budget set by hand alone", () => {
    const manual = withManualBudget(initialAutoPointBudget(START, MAX), 123_456.7);
    expect(manual.budget).toBe(123_456);
    expect(run(manual, 100, 100, 0, true).state.budget).toBe(123_456);
    expect(run(manual, 100, 16, 0, false).state.budget).toBe(123_456);
  });
});

describe("frames that were not drawn", () => {
  function skip(state: AutoPointBudget, frames: number, from: number): { state: AutoPointBudget; time: number } {
    let time = from;
    for (let i = 0; i < frames; i++) {
      time += REFRESH_MS;
      state = stepAutoPointBudget(state, { time, cameraPose: poseAt(0), cameraAnimating: false, previousFrameDrawn: false });
    }
    return { state, time };
  }

  const SHORT_PAUSE_FRAMES = Math.floor(IDLE_BOOST_DELAY_MS / REFRESH_MS) - 2;

  function movingWithShortPauses(pausesAreDrawn: boolean): number {
    let current = run(initialAutoPointBudget(START, MAX), 60, REFRESH_MS, 0, true);
    current = run(current.state, 30, REFRESH_MS * 2, current.time, true);
    const beforePausing = current.state.budget;
    for (let pause = 0; pause < 30; pause++) {
      current = pausesAreDrawn ? run(current.state, SHORT_PAUSE_FRAMES, REFRESH_MS, current.time, false) : skip(current.state, SHORT_PAUSE_FRAMES, current.time);
      current = run(current.state, 1, REFRESH_MS * 2, current.time, true);
    }
    return current.state.budget - beforePausing;
  }

  it("do not raise the budget through many short pauses, unlike drawn frames of the same length", () => {
    expect(movingWithShortPauses(true)).toBeGreaterThan(0);
    expect(movingWithShortPauses(false)).toBeLessThanOrEqual(0);
  });

  it("still teach the refresh interval of the screen", () => {
    const skipped = skip(initialAutoPointBudget(START, MAX), 60, 0);
    expect(skipped.state.refreshInterval?.intervalMs).toBeCloseTo(REFRESH_MS, 5);
  });
});
