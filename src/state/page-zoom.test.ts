// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { blockPageZoom } from "./page-zoom";

function wheelOn(element: Element, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  element.dispatchEvent(event);
  return event;
}

describe("blockPageZoom", () => {
  it("cancels a pinch anywhere in the page, even where a child stops the event, and leaves plain scrolling alone", () => {
    const child = document.body.appendChild(document.createElement("div"));
    child.addEventListener("wheel", (e) => e.stopPropagation());
    const release = blockPageZoom(window);
    expect(wheelOn(child, { ctrlKey: true, deltaY: 3 }).defaultPrevented).toBe(true);
    expect(wheelOn(child, { deltaY: 100 }).defaultPrevented).toBe(false);
    release();
    expect(wheelOn(child, { ctrlKey: true, deltaY: 3 }).defaultPrevented).toBe(false);
    child.remove();
  });
});
