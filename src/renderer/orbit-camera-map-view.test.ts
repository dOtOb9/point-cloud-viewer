import { describe, expect, it } from "vitest";
import { multiply, transformPoint } from "./mat4";
import { attachOrbitControls, OrbitCamera } from "./orbit-camera";
import { buildProjection } from "./projection";
import type { Vec3 } from "./up-axis";

const Z_UP: Vec3 = [0, 0, 1];
const Y_UP: Vec3 = [0, 1, 0];
const VIEW_HEIGHT = 600;
const VIEW_WIDTH = 900;

function mapCamera(up: Vec3 = Z_UP): OrbitCamera {
  const camera = new OrbitCamera([1000, 2000, 50], 800);
  camera.setUpAxis(up);
  camera.setViewportHeightCss(VIEW_HEIGHT);
  camera.yaw = 0.7;
  camera.pitch = 0.4;
  camera.setMapView(true);
  return camera;
}

function screenOf(camera: OrbitCamera, point: Vec3): [number, number] {
  const projection = buildProjection("orthographic", VIEW_WIDTH / VIEW_HEIGHT, camera.distance, 2000);
  const [x, y, , w] = transformPoint(multiply(projection.matrix, camera.viewMatrix()), point);
  return [((x / w + 1) / 2) * VIEW_WIDTH, ((1 - y / w) / 2) * VIEW_HEIGHT];
}

function canvasDraggedBy(camera: OrbitCamera, button: number, dx: number, dy: number): void {
  const canvas = Object.assign(new EventTarget(), {
    style: {},
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  }) as unknown as HTMLCanvasElement;
  attachOrbitControls(canvas, camera);
  const pointer = (type: string, x: number, y: number) =>
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: "mouse", button, clientX: x, clientY: y }));
  const pastClickTolerance = 120;
  pointer("pointerdown", 100, 100);
  pointer("pointermove", pastClickTolerance, 100);
  pointer("pointermove", pastClickTolerance + dx, 100 + dy);
}

describe("the map view of the camera", () => {
  it("draws points 500 m apart in height at the same place on the screen", () => {
    const camera = mapCamera();
    const low = screenOf(camera, [1200, 1900, 0]);
    const high = screenOf(camera, [1200, 1900, 500]);
    expect(high[0]).toBeCloseTo(low[0], 6);
    expect(high[1]).toBeCloseTo(low[1], 6);
  });

  it("has north at the top and east at the right, whatever the yaw was", () => {
    const camera = mapCamera();
    const centre = screenOf(camera, [1000, 2000, 50]);
    const north = screenOf(camera, [1000, 2100, 50]);
    const east = screenOf(camera, [1100, 2000, 50]);
    expect(north[0]).toBeCloseTo(centre[0], 6);
    expect(north[1]).toBeLessThan(centre[1]);
    expect(east[0]).toBeGreaterThan(centre[0]);
    expect(east[1]).toBeCloseTo(centre[1], 6);
  });

  it("has north (-Z) at the top when Y is up", () => {
    const camera = mapCamera(Y_UP);
    const centre = screenOf(camera, [1000, 2000, 50]);
    const north = screenOf(camera, [1000, 2000, -50]);
    expect(north[0]).toBeCloseTo(centre[0], 6);
    expect(north[1]).toBeLessThan(centre[1]);
  });

  it("a left drag moves the map with the pointer and does not turn it", () => {
    const camera = mapCamera();
    const point: Vec3 = [1050, 2050, 10];
    const before = screenOf(camera, point);
    canvasDraggedBy(camera, 0, 40, -25);
    const after = screenOf(camera, point);
    expect(after[0] - before[0]).toBeCloseTo(40, 6);
    expect(after[1] - before[1]).toBeCloseTo(-25, 6);
    expect([camera.yaw, camera.pitch]).toEqual([0.7, 0.4]);
  });

  it("a left drag still turns the camera in 3D", () => {
    const camera = mapCamera();
    camera.setMapView(false);
    canvasDraggedBy(camera, 0, 40, 0);
    expect(camera.yaw).not.toBe(0.7);
    expect(camera.target).toEqual([1000, 2000, 50]);
  });

  it("leaving the map brings back the angles from before", () => {
    const camera = new OrbitCamera([0, 0, 0], 100);
    camera.yaw = 0.7;
    const eye = camera.eye();
    camera.setMapView(true);
    camera.rotate(1, 1);
    camera.setMapView(false);
    expect(camera.eye()).toEqual(eye);
  });
});
