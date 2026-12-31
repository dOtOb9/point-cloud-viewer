import { describe, expect, it } from "vitest";
import { attachOrbitControls, OrbitCamera } from "./orbit-camera";

const START_DISTANCE = 800;

function wheeledCamera(): { camera: OrbitCamera; wheel: (deltaY: number, ctrlKey?: boolean) => Event } {
  const camera = new OrbitCamera([0, 0, 0], START_DISTANCE);
  camera.motionEnabled = false;
  const canvas = Object.assign(new EventTarget(), {
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  }) as unknown as HTMLCanvasElement;
  attachOrbitControls(canvas, camera);
  const wheel = (deltaY: number, ctrlKey = false) => {
    const event = Object.assign(new Event("wheel", { cancelable: true }), { deltaY, deltaMode: 0, ctrlKey, clientX: 0, clientY: 0 });
    canvas.dispatchEvent(event);
    return event;
  };
  return { camera, wheel };
}

describe("the wheel over the point cloud", () => {
  it("moves about 10 percent per notch, closer when rolled up", () => {
    const { camera, wheel } = wheeledCamera();
    wheel(-100);
    expect(camera.distance).toBeCloseTo(START_DISTANCE / 1.105, 0);
    wheel(100);
    expect(camera.distance).toBeCloseTo(START_DISTANCE);
  });

  it("follows a pinch smoothly: ten small events stay under a factor of 2", () => {
    const { camera, wheel } = wheeledCamera();
    for (let i = 0; i < 10; i += 1) wheel(-4, true);
    expect(camera.distance).toBeLessThan(START_DISTANCE);
    expect(camera.distance).toBeGreaterThan(START_DISTANCE / 2);
    for (let i = 0; i < 20; i += 1) wheel(4, true);
    expect(camera.distance).toBeGreaterThan(START_DISTANCE);
  });

  it("does not zoom on a sideways scroll, but still keeps the page from moving", () => {
    const { camera, wheel } = wheeledCamera();
    const event = wheel(0);
    expect(camera.distance).toBe(START_DISTANCE);
    expect(event.defaultPrevented).toBe(true);
  });
});
