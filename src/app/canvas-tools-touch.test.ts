// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachOrbitControls, OrbitCamera } from "../renderer/orbit-camera";
import type { ViewerLayer } from "../state/layers";
import { createCanvasTools, listenToCanvas, sampleCameraEveryFrame, toggleLayerTool, type CanvasTools } from "./canvas-tools";
import type { PointCloudToolsContext } from "./point-cloud-tools";

vi.mock("./point-cloud-tools", () => ({ extractFromLayer: vi.fn(async () => {}) }));

let canvas: HTMLCanvasElement;
let camera: OrbitCamera;
let tools: CanvasTools;
let detach: () => void;
let stopListening: () => void;
let now: number;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  now = 1000;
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
    getToolContext: () => toolContext,
  });
  detach = attachOrbitControls(canvas, camera);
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
  pointer("pointermove", x + 3, y + 2);
  pointer("pointerup", x + 3, y + 2);
  pointer("click", x + 3, y + 2);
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
