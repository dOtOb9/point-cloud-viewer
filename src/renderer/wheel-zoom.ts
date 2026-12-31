export type WheelZoomInput = Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">;

const WHEEL_DELTA_MODE_LINE = 1;
const WHEEL_DELTA_MODE_PAGE = 2;
const PIXELS_PER_WHEEL_LINE = 100 / 3;
const PIXELS_PER_WHEEL_PAGE = 400;
const LOG_ZOOM_PER_WHEEL_PIXEL = 0.001;
const LOG_ZOOM_PER_PINCH_PIXEL = 0.01;
const MAX_PINCH_PIXELS_PER_EVENT = 10;

function readDeltaModeBeforeDeltaY(wheel: WheelZoomInput): Pick<WheelEvent, "deltaY" | "deltaMode"> {
  const deltaMode = wheel.deltaMode;
  return { deltaMode, deltaY: wheel.deltaY };
}

function wheelPixels(wheel: WheelZoomInput): number {
  const { deltaY, deltaMode } = readDeltaModeBeforeDeltaY(wheel);
  if (deltaMode === WHEEL_DELTA_MODE_LINE) return deltaY * PIXELS_PER_WHEEL_LINE;
  if (deltaMode === WHEEL_DELTA_MODE_PAGE) return deltaY * PIXELS_PER_WHEEL_PAGE;
  return deltaY;
}

export function wheelZoomFactor(wheel: WheelZoomInput): number {
  const pixels = wheelPixels(wheel);
  if (!wheel.ctrlKey) return Math.exp(-pixels * LOG_ZOOM_PER_WHEEL_PIXEL);
  const pinchPixels = Math.max(-MAX_PINCH_PIXELS_PER_EVENT, Math.min(MAX_PINCH_PIXELS_PER_EVENT, pixels));
  return Math.exp(-pinchPixels * LOG_ZOOM_PER_PINCH_PIXEL);
}
