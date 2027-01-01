import { describe, expect, it } from "vitest";
import { asFirefoxWheel } from "./fake-firefox-wheel";
import { wheelZoomFactor } from "./wheel-zoom";

const wheel = (deltaY: number, deltaMode = 0) => ({ deltaY, deltaMode, ctrlKey: false });
const pinch = (deltaY: number, deltaMode = 0) => ({ deltaY, deltaMode, ctrlKey: true });

describe("the zoom factor of a wheel event", () => {
  it("makes a wheel notch about 10 percent, in lines and pages too", () => {
    expect(wheelZoomFactor(wheel(-100))).toBeCloseTo(1.105, 3);
    expect(wheelZoomFactor(wheel(100))).toBeCloseTo(1 / 1.105, 3);
    expect(wheelZoomFactor(wheel(-3, 1))).toBeCloseTo(wheelZoomFactor(wheel(-100)));
    expect(wheelZoomFactor(wheel(-1, 2))).toBeCloseTo(wheelZoomFactor(wheel(-400)));
  });

  it("reads deltaMode before deltaY, so a Firefox notch of 3 lines is the same 10 percent", () => {
    const notch = asFirefoxWheel({ deltaY: 0, deltaMode: 0, ctrlKey: false }, -3);
    expect(wheelZoomFactor(notch)).toBeCloseTo(1.105, 3);
  });

  it("does not zoom without vertical movement", () => {
    expect(wheelZoomFactor(wheel(0))).toBe(1);
    expect(wheelZoomFactor(pinch(0))).toBe(1);
  });

  it("zooms a small pinch step in the direction of the fingers, without doubling in 10 events", () => {
    for (const deltaY of [-1, -3, -5]) {
      const tenEvents = wheelZoomFactor(pinch(deltaY)) ** 10;
      expect(tenEvents).toBeGreaterThan(1);
      expect(tenEvents).toBeLessThan(2);
    }
    expect(wheelZoomFactor(pinch(3))).toBeLessThan(1);
    expect(wheelZoomFactor(pinch(-3))).toBeGreaterThan(wheelZoomFactor(wheel(-3)));
  });

  it("limits a ctrl+wheel notch to the step of a plain notch", () => {
    expect(wheelZoomFactor(pinch(-100))).toBeCloseTo(wheelZoomFactor(wheel(-100)), 6);
    expect(wheelZoomFactor(pinch(100))).toBeCloseTo(wheelZoomFactor(wheel(100)), 6);
  });
});
