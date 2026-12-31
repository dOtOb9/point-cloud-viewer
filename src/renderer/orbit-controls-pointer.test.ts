// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachOrbitControls, OrbitCamera } from "./orbit-camera";

let canvas: HTMLCanvasElement;
let camera: OrbitCamera;
let detach: () => void;
let now: number;
let flyAllowed: boolean;
const flyTo = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  now = 1000;
  flyAllowed = true;
  canvas = document.createElement("canvas");
  canvas.setPointerCapture = () => {};
  canvas.releasePointerCapture = () => {};
  camera = new OrbitCamera([0, 0, 0], 100);
  detach = attachOrbitControls(canvas, camera, { onFlyTo: flyTo, isDoubleTapFlyAllowed: () => flyAllowed });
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
    pointer("pointermove", 100, 100, { kind });
    now += 16;
    pointer("pointerup", 100, 100, { kind });
    camera.update(16);
    expect(view()).toEqual(before);
  });

  it.each([
    ["touch", 11],
    ["pen", 11],
    ["mouse", 6],
  ])("no longer holds the camera once %s has moved %d px", (kind, distance) => {
    const before = view();
    pointer("pointerdown", 100, 100, { kind });
    pointer("pointermove", 100 + distance, 100, { kind });
    pointer("pointermove", 100, 100, { kind });
    expect(view()).not.toEqual(before);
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

describe("double tap", () => {
  function tap(x: number, y: number) {
    pointer("pointerdown", x, y);
    now += 30;
    pointer("pointerup", x, y);
    now += 100;
  }

  it("flies to the point", () => {
    tap(50, 60);
    tap(50, 60);
    expect(flyTo).toHaveBeenCalledTimes(1);
  });

  it("does not fly while not allowed", () => {
    flyAllowed = false;
    tap(50, 60);
    tap(50, 60);
    expect(flyTo).not.toHaveBeenCalled();
  });

  it("does not pair a tap made while not allowed with a later one", () => {
    flyAllowed = false;
    tap(50, 60);
    flyAllowed = true;
    tap(50, 60);
    expect(flyTo).not.toHaveBeenCalled();
  });
});

describe("coasting after leaving the click tolerance", () => {
  function moveAfter(ms: number, x: number) {
    now += ms;
    pointer("pointermove", x, 100);
  }

  function coastedAfterRelease(x: number) {
    pointer("pointerup", x, 100);
    const released = camera.yaw;
    camera.update(16);
    return camera.yaw - released;
  }

  it("does not count the movement inside the tolerance as speed", () => {
    pointer("pointerdown", 100, 100);
    moveAfter(16, 130);
    moveAfter(16, 130);
    expect(coastedAfterRelease(130)).toBe(0);
  });

  it("measures the speed from where the finger left the tolerance", () => {
    pointer("pointerdown", 100, 100);
    moveAfter(16, 130);
    moveAfter(16, 150);
    expect(coastedAfterRelease(150)).toBeLessThan(0);
  });
});

describe("a release far from the press without a movement in between", () => {
  it("is not a tap", () => {
    pointer("pointerdown", 50, 60);
    pointer("pointerup", 75, 60);
    now += 100;
    pointer("pointerdown", 75, 60);
    pointer("pointerup", 75, 60);
    expect(flyTo).not.toHaveBeenCalled();
  });
});

describe("double tap after other gestures", () => {
  it("does not pair taps around a drag", () => {
    const tap = () => {
      pointer("pointerdown", 50, 60);
      now += 30;
      pointer("pointerup", 50, 60);
      now += 40;
    };
    tap();
    pointer("pointerdown", 100, 100);
    pointer("pointermove", 160, 100);
    now += 30;
    pointer("pointerup", 160, 100);
    now += 30;
    tap();
    expect(flyTo).not.toHaveBeenCalled();
  });

  type Gesture = "tap" | "drag" | "dragAndBack" | "longPress" | "tapWhileNotAllowed";
  const GESTURES: readonly Gesture[] = ["tap", "drag", "dragAndBack", "longPress", "tapWhileNotAllowed"];
  const PRESS_MS: Record<Gesture, number> = { tap: 30, drag: 30, dragAndBack: 30, longPress: 400, tapWhileNotAllowed: 30 };

  function perform(gesture: Gesture) {
    flyAllowed = gesture !== "tapWhileNotAllowed";
    pointer("pointerdown", 50, 60);
    if (gesture === "drag" || gesture === "dragAndBack") pointer("pointermove", 110, 60);
    if (gesture === "dragAndBack") pointer("pointermove", 50, 60);
    now += PRESS_MS[gesture];
    pointer("pointerup", gesture === "drag" ? 110 : 50, 60);
    now += 40;
  }

  function seededGestures(seed: number, length: number): Gesture[] {
    let state = seed;
    return Array.from({ length }, () => {
      state = (state * 48271) % 2147483647;
      return GESTURES[state % GESTURES.length];
    });
  }

  it.each(Array.from({ length: 50 }, (_, i) => i + 1))("flies only on a tap that directly follows an unused tap (seed %i)", (seed) => {
    let unusedTap = false;
    for (const gesture of seededGestures(seed, 30)) {
      const expected: boolean = gesture === "tap" && unusedTap;
      flyTo.mockClear();
      perform(gesture);
      expect(flyTo).toHaveBeenCalledTimes(expected ? 1 : 0);
      unusedTap = gesture === "tap" && !expected;
    }
  });
});
