// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Dialog } from "./Dialog";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function openDialog(buttonNames: string[]) {
  act(() => {
    root.render(
      <Dialog open title="テスト" onClose={() => {}}>
        {buttonNames.map((name) => (
          <button key={name} type="button">
            {name}
          </button>
        ))}
      </Dialog>,
    );
  });
  const panel = container.querySelector('[role="dialog"]') as HTMLElement;
  return { panel, buttons: Array.from(panel.querySelectorAll("button")) };
}

function pressTab(from: HTMLElement, shiftKey: boolean) {
  from.focus();
  const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
  act(() => {
    from.dispatchEvent(event);
  });
  return event;
}

describe("focus inside an open dialog", () => {
  it("wraps from the last control to the first on Tab", () => {
    const { buttons } = openDialog(["a", "b", "c"]);
    const event = pressTab(buttons[2], false);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("wraps from the first control to the last on Shift+Tab", () => {
    const { buttons } = openDialog(["a", "b", "c"]);
    const event = pressTab(buttons[0], true);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(buttons[2]);
  });

  it("moves from the panel to the last control on Shift+Tab", () => {
    const { panel, buttons } = openDialog(["a", "b", "c"]);
    const event = pressTab(panel, true);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(buttons[2]);
  });

  it.each([false, true])("leaves Tab to the browser between controls (shift: %s)", (shiftKey) => {
    const { buttons } = openDialog(["a", "b", "c"]);
    const event = pressTab(buttons[1], shiftKey);
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(buttons[1]);
  });

  it("focuses the panel and keeps Tab on it when there are no controls", () => {
    const { panel } = openDialog([]);
    expect(document.activeElement).toBe(panel);
    const event = pressTab(panel, false);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(panel);
  });
});
