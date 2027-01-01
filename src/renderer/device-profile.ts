import { NODE_POINT_STRIDE } from "../datasource/api/node-format";
import { CACHE_BUDGET_MULTIPLIER, pointBudgetMaxFromMemoryBudget, type PointLoadMultipliers } from "./point-budget";

export type PointShape = "round" | "square";

export interface DeviceProfileInput {
  deviceMemoryGiB: number | undefined;
  pointerCoarse: boolean;
  devicePixelRatio?: number;
}

export const MOBILE_LOW_MEMORY_THRESHOLD_GIB = 4;

export function isMobileDevice(input: DeviceProfileInput): boolean {
  if (input.pointerCoarse) return true;
  if (input.deviceMemoryGiB !== undefined && input.deviceMemoryGiB <= MOBILE_LOW_MEMORY_THRESHOLD_GIB) {
    return true;
  }
  return false;
}

export const DESKTOP_RENDER_SCALE = 1.0;
export const MOBILE_RENDER_SCALE = 1.0;
export const MOBILE_MOVING_RENDER_SCALE = 0.5;
export const MOBILE_MAX_PIXEL_RATIO = 2;

export const DESKTOP_LOAD_MULTIPLIERS: PointLoadMultipliers = { stillLoad: CACHE_BUDGET_MULTIPLIER, retained: CACHE_BUDGET_MULTIPLIER };
export const MOBILE_STILL_LOAD_MULTIPLIER = 3;
export const MOBILE_RETAINED_POINTS_MULTIPLIER = 3;
export const MOBILE_LOAD_MULTIPLIERS: PointLoadMultipliers = { stillLoad: MOBILE_STILL_LOAD_MULTIPLIER, retained: MOBILE_RETAINED_POINTS_MULTIPLIER };

export const DESKTOP_PICK_REACH_CSS_PX = 4;
export const MOBILE_PICK_REACH_CSS_PX = 8;

export const DESKTOP_MOVING_FRAME_TARGET_MS = null;
export const MOBILE_MOVING_FRAME_TARGET_MS = 25;

export const DESKTOP_POINT_CACHE_MEMORY_BUDGET_BYTES = 1024 * 1024 * 1024;

export const MOBILE_POINT_CACHE_MEMORY_FRACTION = 1 / 64;

export const MOBILE_FALLBACK_DEVICE_MEMORY_GIB = 4;

export interface RenderDefaults {
  isMobile: boolean;
  renderScale: number;
  movingRenderScale: number | null;
  pixelRatio: number;
  pickReachCssPx: number;
  pointShape: PointShape;
  edlEnabled: boolean;
  glassEnabled: boolean;
  pointBudgetMax: number;
  pointBudgetStart: number;
  movingFrameTargetMs: number | null;
  loadMultipliers: PointLoadMultipliers;
}

export function defaultRenderSettings(input: DeviceProfileInput): RenderDefaults {
  const isMobile = isMobileDevice(input);

  if (!isMobile) {
    const pointBudgetMax = pointBudgetMaxFromMemoryBudget(
      DESKTOP_POINT_CACHE_MEMORY_BUDGET_BYTES,
      NODE_POINT_STRIDE,
      CACHE_BUDGET_MULTIPLIER,
    );
    return {
      isMobile: false,
      renderScale: DESKTOP_RENDER_SCALE,
      movingRenderScale: null,
      pixelRatio: 1,
      pickReachCssPx: DESKTOP_PICK_REACH_CSS_PX,
      pointShape: "round",
      edlEnabled: true,
      glassEnabled: true,
      pointBudgetMax,
      pointBudgetStart: pointBudgetMax,
      movingFrameTargetMs: DESKTOP_MOVING_FRAME_TARGET_MS,
      loadMultipliers: DESKTOP_LOAD_MULTIPLIERS,
    };
  }

  const deviceMemoryGiB = input.deviceMemoryGiB ?? MOBILE_FALLBACK_DEVICE_MEMORY_GIB;
  const memoryBudgetBytes = deviceMemoryGiB * 1024 * 1024 * 1024 * MOBILE_POINT_CACHE_MEMORY_FRACTION;
  const pointBudgetMax = pointBudgetMaxFromMemoryBudget(memoryBudgetBytes, NODE_POINT_STRIDE, CACHE_BUDGET_MULTIPLIER);
  return {
    isMobile: true,
    renderScale: MOBILE_RENDER_SCALE,
    movingRenderScale: MOBILE_MOVING_RENDER_SCALE,
    pixelRatio: Math.min(input.devicePixelRatio ?? 1, MOBILE_MAX_PIXEL_RATIO),
    pickReachCssPx: MOBILE_PICK_REACH_CSS_PX,
    pointShape: "square",
    edlEnabled: false,
    glassEnabled: false,
    pointBudgetMax,
    pointBudgetStart: pointBudgetMax,
    movingFrameTargetMs: MOBILE_MOVING_FRAME_TARGET_MS,
    loadMultipliers: MOBILE_LOAD_MULTIPLIERS,
  };
}

export function readDeviceProfileInput(): DeviceProfileInput {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const pointerCoarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  return { deviceMemoryGiB: nav.deviceMemory, pointerCoarse, devicePixelRatio: globalThis.devicePixelRatio };
}
