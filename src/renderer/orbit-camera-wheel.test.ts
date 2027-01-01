import { describe, expect, it } from "vitest";
import { asFirefoxWheel } from "./fake-firefox-wheel";
import { attachOrbitControls, OrbitCamera } from "./orbit-camera";

const START_DISTANCE = 800;

function fakeCanvas(): HTMLCanvasElement {
  return Object.assign(new EventTarget(), {
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  }) as unknown as HTMLCanvasElement;
}

function wheelEvent(deltaY: number, ctrlKey = false, clientX = 0) {
  return Object.assign(new Event("wheel", { cancelable: true }), { deltaY, deltaMode: 0, ctrlKey, clientX, clientY: 0 });
}

function wheeledCamera() {
  const camera = new OrbitCamera([0, 0, 0], START_DISTANCE);
  camera.motionEnabled = false;
  const canvas = fakeCanvas();
  attachOrbitControls(canvas, camera);
  const wheel = (deltaY: number, ctrlKey = false) => {
    const event = wheelEvent(deltaY, ctrlKey);
    canvas.dispatchEvent(event);
    return event;
  };
  return { camera, canvas, wheel };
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

  it("moves the same 10 percent for a Firefox notch of 3 lines", () => {
    const { camera, canvas } = wheeledCamera();
    canvas.dispatchEvent(asFirefoxWheel(Object.assign(new Event("wheel"), { ctrlKey: false, clientX: 0, clientY: 0 }), -3));
    expect(camera.distance).toBeCloseTo(START_DISTANCE / 1.105, 0);
  });

  it("keeps zooming toward the cursor when a sideways scroll arrives during a smooth zoom", () => {
    const camera = new OrbitCamera([0, 0, 0], START_DISTANCE);
    const canvas = fakeCanvas();
    attachOrbitControls(canvas, camera, { getCursorDirection: (x) => (x === 0 ? [1, 0, 0] : [0, 1, 0]) });
    canvas.dispatchEvent(wheelEvent(-100, false, 0));
    canvas.dispatchEvent(wheelEvent(0, false, 200));
    camera.update(16);
    expect(camera.target[0]).toBeGreaterThan(0);
    expect(camera.target[1]).toBe(0);
  });
});
