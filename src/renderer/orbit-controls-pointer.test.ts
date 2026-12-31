// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attachOrbitControls, OrbitCamera } from "./orbit-camera";

let canvas: HTMLCanvasElement;
let camera: OrbitCamera;
let detach: () => void;
let now: number;

beforeEach(() => {
  now = 1000;
  canvas = document.createElement("canvas");
  canvas.setPointerCapture = () => {};
  canvas.releasePointerCapture = () => {};
  camera = new OrbitCamera([0, 0, 0], 100);
  detach = attachOrbitControls(canvas, camera);
});

afterEach(() => detach());

function pointer(type: string, x: number, y: number, init: { id?: number; kind?: string; button?: number } = {}) {
  const event = new MouseEvent(type, { clientX: x, clientY: y, button: init.button ?? 0 });
  Object.defineProperties(event, {
    pointerId: { value: init.id ?? 1 },
    pointerType: { value: init.kind ?? "touch" },
    timeStamp: { value: now },
  });
  canvas.dispatchEvent(event);
}

const view = () => Array.from(camera.viewMatrix());

describe("a press that stays within the click tolerance", () => {
  it.each([
    ["touch", 10],
    ["pen", 10],
    ["mouse", 5],
  ])("does not move the camera for %s up to %d px", (kind, tolerance) => {
    const before = view();
    pointer("pointerdown", 100, 100, { kind });
    pointer("pointermove", 100 + tolerance, 100, { kind });
    now += 16;
    pointer("pointerup", 100 + tolerance, 100, { kind });
    camera.update(16);
    expect(view()).toEqual(before);
  });

  it("does not pan with the middle button either", () => {
    const before = view();
    pointer("pointerdown", 100, 100, { kind: "mouse", button: 1 });
    pointer("pointermove", 103, 104, { kind: "mouse", button: 1 });
    pointer("pointerup", 103, 104, { kind: "mouse", button: 1 });
    expect(view()).toEqual(before);
  });
});

describe("a drag beyond the click tolerance", () => {
  it.each(["touch", "mouse"])("starts turning from where it left the tolerance, without a jump (%s)", (kind) => {
    const before = view();
    pointer("pointerdown", 100, 100, { kind });
    pointer("pointermove", 112, 100, { kind });
    expect(view()).toEqual(before);
    pointer("pointermove", 122, 100, { kind });
    expect(camera.yaw).toBeCloseTo(-10 * 0.005);
    pointer("pointermove", 123, 100, { kind });
    expect(camera.yaw).toBeCloseTo(-11 * 0.005);
  });

  it("keeps coasting after the finger leaves", () => {
    pointer("pointerdown", 100, 100);
    for (let x = 120; x <= 180; x += 20) {
      now += 16;
      pointer("pointermove", x, 100);
    }
    pointer("pointerup", 180, 100);
    const released = camera.yaw;
    camera.update(16);
    expect(camera.yaw).toBeLessThan(released);
  });
});

describe("two fingers", () => {
  it("zoom from the first movement", () => {
    pointer("pointerdown", 100, 100, { id: 1 });
    pointer("pointerdown", 200, 100, { id: 2 });
    pointer("pointermove", 204, 100, { id: 2 });
    expect(camera.distance).toBeLessThan(100);
  });

  it("leave the remaining finger turning from its first movement", () => {
    pointer("pointerdown", 100, 100, { id: 1 });
    pointer("pointerdown", 200, 100, { id: 2 });
    pointer("pointerup", 200, 100, { id: 2 });
    pointer("pointermove", 103, 100, { id: 1 });
    expect(camera.yaw).toBeCloseTo(-3 * 0.005);
  });
});
