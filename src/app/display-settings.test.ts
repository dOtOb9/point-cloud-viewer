// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RenderStats } from "../renderer/point-cloud-renderer";
import { MOTION_STORAGE_KEY } from "../state/motion-setting";
import {
  createDisplayContext,
  receiveStats,
  setAnimationEnabled,
  setAutoPointBudgetEnabled,
  setBackgroundMode,
  setCenterPriorityStrength,
  setEdlEnabled,
  setGridEnabled,
  setMinCenterPriorityWeight,
  setPointBudget,
  setRenderScale,
  type DeviceDefaults,
  type DisplayContext,
  type DisplayRenderer,
  type DisplaySettings,
} from "./display-settings";

const DEFAULTS: DeviceDefaults = {
  isMobile: false,
  renderScale: 1,
  movingRenderScale: null,
  pixelRatio: 1,
  pickReachCssPx: 4,
  pointShape: "round",
  edlEnabled: true,
  glassEnabled: true,
  pointBudgetMax: 5_000_000,
  pointBudgetStart: 5_000_000,
  movingFrameTargetMs: null,
  loadMultipliers: { stillLoad: 2, retained: 2 },
};

function fakeRenderer() {
  return {
    setPointBudget: vi.fn(),
    setAutoPointBudgetEnabled: vi.fn(),
    setBackgroundMode: vi.fn(),
    setGridEnabled: vi.fn(),
    setEdlEnabled: vi.fn(),
    setAnimationEnabled: vi.fn(),
    setRenderScale: vi.fn(),
    setCenterPriorityStrength: vi.fn(),
    setMinCenterPriorityWeight: vi.fn(),
  } satisfies DisplayRenderer;
}

const statsWith = (pointBudget: number, autoPointBudgetEnabled: boolean) => ({ pointBudget, autoPointBudgetEnabled }) as RenderStats;

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.motion;
});

describe("display settings", () => {
  it.each<[keyof DisplayRenderer, (display: DisplayContext) => void, unknown, Partial<DisplaySettings>]>([
    ["setPointBudget", (d) => setPointBudget(d, 1000), 1000, { pointBudget: 1000, autoPointBudgetEnabled: false }],
    ["setAutoPointBudgetEnabled", (d) => setAutoPointBudgetEnabled(d, false), false, { autoPointBudgetEnabled: false }],
    ["setBackgroundMode", (d) => setBackgroundMode(d, "sky"), "sky", { backgroundMode: "sky" }],
    ["setGridEnabled", (d) => setGridEnabled(d, true), true, { gridEnabled: true }],
    ["setEdlEnabled", (d) => setEdlEnabled(d, false), false, { edlEnabled: false }],
    ["setAnimationEnabled", (d) => setAnimationEnabled(d, false), false, { animationEnabled: false }],
    ["setRenderScale", (d) => setRenderScale(d, 0.5), 0.5, { renderScale: 0.5 }],
    ["setCenterPriorityStrength", (d) => setCenterPriorityStrength(d, 8), 8, { centerPriorityStrength: 8 }],
    ["setMinCenterPriorityWeight", (d) => setMinCenterPriorityWeight(d, 0.3), 0.3, { minCenterPriorityWeight: 0.3 }],
  ])("%s changes only its own settings and tells only that to the renderer", (method, change, sent, changed) => {
    const renderer = fakeRenderer();
    const display = createDisplayContext(DEFAULTS, true, () => renderer);
    const before = display.settings.get();
    change(display);
    expect(display.settings.get()).toEqual({ ...before, ...changed });
    for (const [name, fn] of Object.entries(renderer)) expect(fn.mock.calls, name).toEqual(name === method ? [[sent]] : []);
  });

  it("starts from the defaults of the device and the stored animation setting", () => {
    const display = createDisplayContext({ ...DEFAULTS, renderScale: 0.5, edlEnabled: false, pointBudgetStart: 7, movingFrameTargetMs: null }, false, () => null);
    expect(display.settings.get()).toMatchObject({ renderScale: 0.5, edlEnabled: false, pointBudget: 7, autoPointBudgetEnabled: true, animationEnabled: false });
  });

  it("stores the animation setting and marks the page while it is off", () => {
    const display = createDisplayContext(DEFAULTS, true, () => null);
    setAnimationEnabled(display, false);
    expect(localStorage.getItem(MOTION_STORAGE_KEY)).toBe("false");
    expect(document.documentElement.dataset.motion).toBe("off");
    setAnimationEnabled(display, true);
    expect(localStorage.getItem(MOTION_STORAGE_KEY)).toBe("true");
    expect(document.documentElement.dataset.motion).toBeUndefined();
  });

  it("follows the budget the renderer adjusted, and wakes the readers of the settings only when it changed", () => {
    const display = createDisplayContext(DEFAULTS, true, () => null);
    const settingsChanged = vi.fn();
    display.settings.subscribe(settingsChanged);
    receiveStats(display, statsWith(5_000_000, true));
    expect(settingsChanged).not.toHaveBeenCalled();
    receiveStats(display, statsWith(4_000_000, true));
    expect(settingsChanged).toHaveBeenCalledTimes(1);
    expect(display.settings.get().pointBudget).toBe(4_000_000);
    expect(display.stats.get()).toEqual(statsWith(4_000_000, true));
  });
});
