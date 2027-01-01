// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasWorkToLose, pressBackButton, type BackButtonContext } from "./back-button";
import { createCanvasTools, toggleLayerTool, toggleMeasure, type CanvasTools } from "./canvas-tools";
import type { PointCloudToolsContext } from "./point-cloud-tools";
import { EMPTY_LAYERS } from "../state/layers";

let canvasTools: CanvasTools;
let hasWork: boolean;
const askBeforeExit = vi.fn();
const exitApp = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  hasWork = true;
  canvasTools = createCanvasTools({
    getCanvas: () => null,
    getViewSnapshot: () => null,
    pickPoint: async () => null,
    addMeasurement: () => {},
    selectLayer: () => {},
    setDoubleTapFlyAllowed: () => {},
    getToolContext: () => ({ getLayersState: () => EMPTY_LAYERS, reportError: () => {} }) as unknown as PointCloudToolsContext,
  });
});

afterEach(() => {
  document.body.innerHTML = "";
});

const context = (): BackButtonContext => ({ canvasTools, hasWorkToLose: () => hasWork, askBeforeExit, exitApp });

function showClosable(role: "dialog" | "menu") {
  const element = document.createElement("div");
  element.setAttribute("role", role);
  element.tabIndex = -1;
  const closed = vi.fn();
  element.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closed();
  });
  document.body.appendChild(element);
  return { element, closed };
}

describe("hasWorkToLose", () => {
  it.each([
    { layers: 0, kind: "idle", expected: false },
    { layers: 0, kind: "ready", expected: false },
    { layers: 0, kind: "opening", expected: true },
    { layers: 0, kind: "converting", expected: true },
    { layers: 1, kind: "ready", expected: true },
  ] as const)("is $expected with $layers layers while $kind", ({ layers, kind, expected }) => {
    expect(hasWorkToLose(layers, { kind })).toBe(expected);
  });
});

describe("pressBackButton", () => {
  it.each(["dialog", "menu"] as const)("closes an open %s and does nothing else", (role) => {
    const { closed } = showClosable(role);
    toggleMeasure(canvasTools, "distance");
    pressBackButton(context());
    expect(closed).toHaveBeenCalledTimes(1);
    expect(canvasTools.measure.getModel().mode).toBe("distance");
    expect(askBeforeExit).not.toHaveBeenCalled();
    expect(exitApp).not.toHaveBeenCalled();
  });

  it("closes the dialog that has the focus when several are open", () => {
    const focused = showClosable("dialog");
    const behind = showClosable("dialog");
    focused.element.focus();
    pressBackButton(context());
    expect([focused.closed.mock.calls.length, behind.closed.mock.calls.length]).toEqual([1, 0]);
  });

  it("closes the last dialog when none has the focus", () => {
    const first = showClosable("dialog");
    const last = showClosable("dialog");
    pressBackButton(context());
    expect([first.closed.mock.calls.length, last.closed.mock.calls.length]).toEqual([0, 1]);
  });

  it("closes a panel that covers the screen after dialogs and before tools", () => {
    const { element, closed } = showClosable("dialog");
    const closer = document.createElement("button");
    closer.setAttribute("data-closes-covering-panel", "true");
    const panelClosed = vi.fn(() => closer.remove());
    closer.addEventListener("click", panelClosed);
    document.body.appendChild(closer);
    toggleMeasure(canvasTools, "distance");
    pressBackButton(context());
    expect([closed.mock.calls.length, panelClosed.mock.calls.length]).toEqual([1, 0]);
    element.remove();
    pressBackButton(context());
    expect(panelClosed).toHaveBeenCalledTimes(1);
    expect(canvasTools.measure.getModel().mode).toBe("distance");
    pressBackButton(context());
    expect(canvasTools.measure.getModel().mode).toBeNull();
    expect(askBeforeExit).not.toHaveBeenCalled();
  });

  it("leaves the active measuring or layer tool before asking to exit", () => {
    toggleMeasure(canvasTools, "area");
    pressBackButton(context());
    expect(canvasTools.measure.getModel().mode).toBeNull();
    toggleLayerTool(canvasTools, "section");
    pressBackButton(context());
    expect(canvasTools.layerTool.getModel().mode).toBeNull();
    expect(askBeforeExit).not.toHaveBeenCalled();
    pressBackButton(context());
    expect(askBeforeExit).toHaveBeenCalledTimes(1);
    expect(exitApp).not.toHaveBeenCalled();
  });

  it("closes the topmost of two covering panels", () => {
    const clicked: string[] = [];
    for (const name of ["below", "above"]) {
      const closer = document.createElement("button");
      closer.setAttribute("data-closes-covering-panel", "true");
      closer.addEventListener("click", () => clicked.push(name));
      document.body.appendChild(closer);
    }
    pressBackButton(context());
    expect(clicked).toEqual(["above"]);
  });

  it("exits without asking when there is nothing to lose", () => {
    hasWork = false;
    pressBackButton(context());
    expect(exitApp).toHaveBeenCalledTimes(1);
    expect(askBeforeExit).not.toHaveBeenCalled();
  });
});
