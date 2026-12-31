import type { DrawFrameOptions } from "./draw-options";
import { floorMod, type GroundGrid } from "./ground-grid";
import { cameraBasis } from "./mat4";
import { FOV_Y_RADIANS } from "./projection";
import type { SkyBackground } from "./sky";
import { horizontalBasis, type Vec3 } from "./up-axis";

export function drawBackground(
  sky: SkyBackground,
  grid: GroundGrid,
  device: GPUDevice,
  pass: GPURenderPassEncoder,
  options: DrawFrameOptions,
  width: number,
  height: number,
): void {
  if (options.backgroundMode !== "sky" && !options.gridEnabled) return;

  const upAxis = options.upAxis;
  const eye = options.cameraEye;

  const { forward, right, up } = cameraBasis(eye, options.cameraTarget, upAxis);
  const aspect = width / Math.max(height, 1);
  const tanHalfFovY = Math.tan(FOV_Y_RADIANS / 2);
  const rightScaled: Vec3 = [right[0] * aspect * tanHalfFovY, right[1] * aspect * tanHalfFovY, right[2] * aspect * tanHalfFovY];
  const upScaled: Vec3 = [up[0] * tanHalfFovY, up[1] * tanHalfFovY, up[2] * tanHalfFovY];
  const orthographic = options.projection.mode === "orthographic";
  const halfHeight = options.projection.halfHeight;
  const lineWidthPx = Math.max(1, options.canvasPixelsPerCssPixel);
  const gridRightScaled: Vec3 = orthographic
    ? [right[0] * aspect * halfHeight, right[1] * aspect * halfHeight, right[2] * aspect * halfHeight]
    : rightScaled;
  const gridUpScaled: Vec3 = orthographic ? [up[0] * halfHeight, up[1] * halfHeight, up[2] * halfHeight] : upScaled;

  if (options.backgroundMode === "sky") {
    sky.draw(device, pass, forward, rightScaled, upScaled, upAxis, lineWidthPx);
  }
  if (options.gridEnabled) {
    const { right: gridRight, forward: gridForward } = horizontalBasis(upAxis);
    const eyeHeight = eye[0] * upAxis[0] + eye[1] * upAxis[1] + eye[2] * upAxis[2];
    const eyeGridRight = eye[0] * gridRight[0] + eye[1] * gridRight[1] + eye[2] * gridRight[2];
    const eyeGridForward = eye[0] * gridForward[0] + eye[1] * gridForward[1] + eye[2] * gridForward[2];
    grid.draw(
      device,
      pass,
      forward,
      gridRightScaled,
      gridUpScaled,
      upAxis,
      gridRight,
      gridForward,
      options.gridGroundHeight - eyeHeight,
      options.gridCellSize,
      options.gridFadeDistance,
      floorMod(eyeGridRight, options.gridCellSize),
      floorMod(eyeGridForward, options.gridCellSize),
      lineWidthPx,
      orthographic,
    );
  }
}
