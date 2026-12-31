// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachOrbitControls, OrbitCamera } from "../renderer/orbit-camera";
import type { ViewerLayer } from "../state/layers";
import { createCanvasTools, listenToCanvas, sampleCameraEveryFrame, toggleLayerTool, toggleMeasure, type CanvasTools } from "./canvas-tools";
import { extractFromLayer, type PointCloudToolsContext } from "./point-cloud-tools";

vi.mock("./point-cloud-tools", () => ({ extractFromLayer: vi.fn(async () => {}) }));

let canvas: HTMLCanvasElement;
let camera: OrbitCamera;
let tools: CanvasTools;
let detach: () => void;
let stopListening: () => void;
let now: number;
let flyAllowed: boolean;
const flyTo = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  now = 1000;
  flyAllowed = true;
  canvas = document.createElement("canvas");
  canvas.setPointerCapture = () => {};
  canvas.releasePointerCapture = () => {};
  document.body.appendChild(canvas);
  camera = new OrbitCamera([0, 0, 0], 100);
  const layers = [{ id: "layer-1", sourcePath: "C:/a.copc.laz" } as unknown as ViewerLayer];
  const toolContext = { getLayersState: () => ({ layers, selectedLayerId: "layer-1" }), reportError: vi.fn() } as unknown as PointCloudToolsContext;
  tools = createCanvasTools({
    getCanvas: () => canvas,
    getViewSnapshot: () => ({ viewProj: Array.from(camera.viewMatrix()), up: [0, 0, 1] }),
    pickPoint: vi.fn(async () => null),
    addMeasurement: vi.fn(),
    selectLayer: vi.fn(),
    setDoubleTapFlyAllowed: (allowed) => (flyAllowed = allowed),
    getToolContext: () => toolContext,
  });
  detach = attachOrbitControls(canvas, camera, { onFlyTo: flyTo, isDoubleTapFlyAllowed: () => flyAllowed });
  stopListening = listenToCanvas(tools, canvas);
});

afterEach(() => {
  stopListening();
  detach();
  canvas.remove();
  vi.useRealTimers();
});

function pointer(type: string, x: number, y: number, detail = type === "click" ? 1 : 0) {
  const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0, detail });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: "touch" },
    isPrimary: { value: true },
    timeStamp: { value: now },
  });
  canvas.dispatchEvent(event);
}

function jitteryTap(x: number, y: number) {
  now += 1000;
  pointer("pointerdown", x, y);
  pointer("pointermove", x + 6, y + 4);
  pointer("pointerup", x + 6, y + 4);
  pointer("click", x + 6, y + 4);
  vi.advanceTimersByTime(50);
}

describe("cutting by touch with a finger that moves a little on every tap", () => {
  it("keeps every vertex and cuts", () => {
    toggleLayerTool(tools, "select");
    jitteryTap(100, 100);
    const stopSampling = sampleCameraEveryFrame(tools);
    jitteryTap(200, 100);
    jitteryTap(200, 200);
    jitteryTap(100, 200);
    expect(tools.layerTool.getModel().polygon?.vertices).toHaveLength(4);
    stopSampling();
  });
});

describe("double tap while a tool is active", () => {
  function doubleTap(x: number, y: number) {
    jitteryTap(x, y);
    now += 100;
    pointer("pointerdown", x, y);
    pointer("pointerup", x, y);
    pointer("click", x, y, 2);
    pointer("dblclick", x, y, 2);
  }

  it("cuts with the vertices tapped so far, without flying", () => {
    toggleLayerTool(tools, "select");
    jitteryTap(100, 100);
    jitteryTap(200, 100);
    doubleTap(200, 200);
    expect(extractFromLayer).toHaveBeenCalledTimes(1);
    expect(vi.mocked(extractFromLayer).mock.calls[0][2]).toMatchObject({ polygonNdc: { length: 3 } });
    expect(flyTo).not.toHaveBeenCalled();
  });

  it("flies again once the tool is left", () => {
    toggleLayerTool(tools, "select");
    toggleLayerTool(tools, "select");
    doubleTap(100, 100);
    expect(flyTo).toHaveBeenCalledTimes(1);
  });

  it("is allowed again after the canvas is no longer listened to", () => {
    toggleLayerTool(tools, "section");
    expect(flyAllowed).toBe(false);
    stopListening();
    expect(flyAllowed).toBe(true);
  });
});

describe("a drag that comes back to where it started", () => {
  it("adds no vertex", () => {
    toggleLayerTool(tools, "select");
    pointer("pointerdown", 100, 100);
    pointer("pointermove", 140, 100);
    pointer("pointermove", 100, 100);
    pointer("pointerup", 100, 100);
    pointer("click", 100, 100);
    expect(tools.layerTool.getModel().polygon).toBeNull();
  });
});

describe("listening to the canvas and the tools", () => {
  it("does not reuse a press for a second click", () => {
    toggleLayerTool(tools, "select");
    jitteryTap(100, 100);
    pointer("click", 100, 100);
    expect(tools.layerTool.getModel().polygon?.vertices).toHaveLength(1);
  });

  it("stops the flight at once when a tool is already active", () => {
    stopListening();
    toggleLayerTool(tools, "select");
    stopListening = listenToCanvas(tools, canvas);
    expect(flyAllowed).toBe(false);
  });

  it.each(["distance", "height", "area"] as const)("stops the flight while measuring %s", (kind) => {
    toggleMeasure(tools, kind);
    expect(flyAllowed).toBe(false);
    toggleMeasure(tools, kind);
    expect(flyAllowed).toBe(true);
  });

  it("no longer follows the tools after it stops listening", () => {
    stopListening();
    toggleLayerTool(tools, "select");
    expect(flyAllowed).toBe(true);
  });
});
