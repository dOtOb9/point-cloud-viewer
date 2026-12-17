import type { DrawFrameOptions } from "./draw-options";
import { cameraBasis, multiply, type Mat4 } from "./mat4";
import type { OrbitCamera } from "./orbit-camera";
import { COARSE_HALF, REFINE_HALF, nearestHit, unprojectWindowSample, windowViewProj } from "./pick-math";
import { eyeDistanceFromDepth, orthoCursorZoomDirection, refinedProjection, type Projection } from "./projection";
import { screenPointToWorldRay } from "./raycast";

type Vec3 = [number, number, number];

export interface LastFrame {
  view: Mat4;
  viewProj: Mat4;
  projection: Projection;
  drawOptions: DrawFrameOptions;
}

export interface CanvasSize {
  width: number;
  height: number;
}

export interface DepthWindows {
  readDrawn(x0: number, y0: number, size: number): Promise<Float32Array | null>;
  redraw(viewProj: Mat4, size: number): Promise<Float32Array | null>;
}

export function cssToCanvasPixels(canvas: HTMLCanvasElement, cssX: number, cssY: number): [number, number] {
  const rect = canvas.getBoundingClientRect();
  return [(cssX / Math.max(rect.width, 1)) * canvas.width, (cssY / Math.max(rect.height, 1)) * canvas.height];
}

export function cursorDirection(frame: LastFrame, camera: OrbitCamera, canvas: CanvasSize, x: number, y: number): Vec3 | null {
  const ray = screenPointToWorldRay(frame.viewProj, x, y, canvas.width, canvas.height);
  if (!ray) return null;
  if (frame.projection.mode !== "orthographic") return ray.direction;
  const ndcX = (x / canvas.width) * 2 - 1;
  const ndcY = 1 - (y / canvas.height) * 2;
  const aspect = canvas.width / Math.max(canvas.height, 1);
  const { right, up } = cameraBasis(camera.eye(), camera.target, camera.getUpAxis());
  return orthoCursorZoomDirection(right, up, ndcX, ndcY, aspect, frame.projection.halfHeight, camera.distance);
}

export async function pickPointAt(
  frame: LastFrame,
  { width, height }: CanvasSize,
  px: number,
  py: number,
  depth: DepthWindows,
): Promise<{ point: Vec3; refined: boolean } | null> {
  const coarseSize = 2 * COARSE_HALF + 1;
  const coarse = await depth.readDrawn(px - COARSE_HALF, py - COARSE_HALF, coarseSize);
  const hit = coarse ? nearestHit(coarse, coarseSize) : null;
  if (!hit) return null;
  const coarseViewProj = windowViewProj(frame.viewProj, px, py, coarseSize, width, height);
  const coarsePoint = unprojectWindowSample(coarseViewProj, hit.ix, hit.iy, coarseSize, hit.depth);

  const hitX = px - COARSE_HALF + hit.ix;
  const hitY = py - COARSE_HALF + hit.iy;
  const refined = refinedProjection(frame.projection, width / Math.max(height, 1), eyeDistanceFromDepth(frame.projection, hit.depth));
  const refineSize = 2 * REFINE_HALF + 1;
  const refineViewProj = windowViewProj(multiply(refined.matrix, frame.view), hitX, hitY, refineSize, width, height);
  const fine = await depth.redraw(refineViewProj, refineSize);
  const fineHit = fine ? nearestHit(fine, refineSize) : null;
  const finePoint = fineHit ? unprojectWindowSample(refineViewProj, fineHit.ix, fineHit.iy, refineSize, fineHit.depth) : null;
  if (finePoint) return { point: finePoint, refined: true };
  return coarsePoint ? { point: coarsePoint, refined: false } : null;
}
