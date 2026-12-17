import { DEFAULT_CENTER_PRIORITY_STRENGTH, DEFAULT_MIN_CENTER_PRIORITY_WEIGHT } from "../renderer/center-priority";
import type { defaultRenderSettings } from "../renderer/device-profile";
import { DEFAULT_GRID_ENABLED } from "../renderer/ground-grid";
import type { PointCloudRenderer, RenderStats } from "../renderer/point-cloud-renderer";
import { DEFAULT_BACKGROUND_MODE, type BackgroundMode } from "../renderer/sky";
import { applyMotionAttribute, storeAnimationEnabled } from "../state/motion-setting";
import { getLocalStorage } from "../state/setting-storage";
import { createStore, type Store } from "./store";

export type DeviceDefaults = ReturnType<typeof defaultRenderSettings>;

export type DisplayRenderer = Pick<
  PointCloudRenderer,
  | "setPointBudget"
  | "setAutoPointBudgetEnabled"
  | "setBackgroundMode"
  | "setGridEnabled"
  | "setEdlEnabled"
  | "setAnimationEnabled"
  | "setRenderScale"
  | "setCenterPriorityStrength"
  | "setMinCenterPriorityWeight"
>;

export interface DisplaySettings {
  readonly pointBudget: number;
  readonly autoPointBudgetEnabled: boolean;
  readonly backgroundMode: BackgroundMode;
  readonly gridEnabled: boolean;
  readonly edlEnabled: boolean;
  readonly animationEnabled: boolean;
  readonly renderScale: number;
  readonly centerPriorityStrength: number;
  readonly minCenterPriorityWeight: number;
}

export interface DisplayContext {
  settings: Store<DisplaySettings>;
  stats: Store<RenderStats | null>;
  getRenderer: () => DisplayRenderer | null;
}

export function createDisplayContext(defaults: DeviceDefaults, animationEnabled: boolean, getRenderer: () => DisplayRenderer | null): DisplayContext {
  return {
    settings: createStore<DisplaySettings>({
      pointBudget: defaults.pointBudgetStart,
      autoPointBudgetEnabled: true,
      backgroundMode: DEFAULT_BACKGROUND_MODE,
      gridEnabled: DEFAULT_GRID_ENABLED,
      edlEnabled: defaults.edlEnabled,
      animationEnabled,
      renderScale: defaults.renderScale,
      centerPriorityStrength: DEFAULT_CENTER_PRIORITY_STRENGTH,
      minCenterPriorityWeight: DEFAULT_MIN_CENTER_PRIORITY_WEIGHT,
    }),
    stats: createStore<RenderStats | null>(null),
    getRenderer,
  };
}

function changeSettings(display: DisplayContext, change: Partial<DisplaySettings>): void {
  display.settings.set({ ...display.settings.get(), ...change });
}

export function receiveStats(display: DisplayContext, stats: RenderStats): void {
  display.stats.set(stats);
  const { pointBudget, autoPointBudgetEnabled } = display.settings.get();
  if (stats.pointBudget === pointBudget && stats.autoPointBudgetEnabled === autoPointBudgetEnabled) return;
  changeSettings(display, { pointBudget: stats.pointBudget, autoPointBudgetEnabled: stats.autoPointBudgetEnabled });
}

export function setPointBudget(display: DisplayContext, pointBudget: number): void {
  changeSettings(display, { pointBudget, autoPointBudgetEnabled: false });
  display.getRenderer()?.setPointBudget(pointBudget);
}

export function setAutoPointBudgetEnabled(display: DisplayContext, autoPointBudgetEnabled: boolean): void {
  changeSettings(display, { autoPointBudgetEnabled });
  display.getRenderer()?.setAutoPointBudgetEnabled(autoPointBudgetEnabled);
}

export function setBackgroundMode(display: DisplayContext, backgroundMode: BackgroundMode): void {
  changeSettings(display, { backgroundMode });
  display.getRenderer()?.setBackgroundMode(backgroundMode);
}

export function setGridEnabled(display: DisplayContext, gridEnabled: boolean): void {
  changeSettings(display, { gridEnabled });
  display.getRenderer()?.setGridEnabled(gridEnabled);
}

export function setEdlEnabled(display: DisplayContext, edlEnabled: boolean): void {
  changeSettings(display, { edlEnabled });
  display.getRenderer()?.setEdlEnabled(edlEnabled);
}

export function setAnimationEnabled(display: DisplayContext, animationEnabled: boolean): void {
  changeSettings(display, { animationEnabled });
  applyMotionAttribute(document.documentElement, animationEnabled);
  display.getRenderer()?.setAnimationEnabled(animationEnabled);
  storeAnimationEnabled(getLocalStorage(), animationEnabled);
}

export function setRenderScale(display: DisplayContext, renderScale: number): void {
  changeSettings(display, { renderScale });
  display.getRenderer()?.setRenderScale(renderScale);
}

export function setCenterPriorityStrength(display: DisplayContext, centerPriorityStrength: number): void {
  changeSettings(display, { centerPriorityStrength });
  display.getRenderer()?.setCenterPriorityStrength(centerPriorityStrength);
}

export function setMinCenterPriorityWeight(display: DisplayContext, minCenterPriorityWeight: number): void {
  changeSettings(display, { minCenterPriorityWeight });
  display.getRenderer()?.setMinCenterPriorityWeight(minCenterPriorityWeight);
}
