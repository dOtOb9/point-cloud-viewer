// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewerLayer } from "../state/layers";
import { confirmSection, createCanvasTools, finishPolygon, listenToCanvas, sampleCameraEveryFrame, toggleLayerTool, toggleMeasure, type CanvasTools } from "./canvas-tools";
import { extractFromLayer, type PointCloudToolsContext } from "./point-cloud-tools";

vi.mock("./point-cloud-tools", () => ({ extractFromLayer: vi.fn(async () => {}) }));

const VIEW = Array.from({ length: 16 }, (_, i) => i);
const CLOUD = { id: "layer-1", sourcePath: "C:/a.copc.laz" } as unknown as ViewerLayer;

let canvas: HTMLCanvasElement;
let tools: CanvasTools;
let viewProj: number[];
let layers: ViewerLayer[];
let selectedLayerId: string;
let stopListening: () => void;
const pickPoint = vi.fn(async (x: number, y: number) => ({ point: [x, y, 0] as const }));
const addMeasurement = vi.fn();
const reportError = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientWidth", { value: 100 });
  Object.defineProperty(canvas, "clientHeight", { value: 50 });
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20 }) as DOMRect;
  document.body.appendChild(canvas);
  viewProj = VIEW;
  layers = [CLOUD];
  selectedLayerId = "layer-1";
  const toolContext = { getLayersState: () => ({ layers, selectedLayerId }), reportError } as unknown as PointCloudToolsContext;
  tools = createCanvasTools({
    getCanvas: () => canvas,
    getViewSnapshot: () => ({ viewProj: [...viewProj], up: [0, 0, 2] }),
    pickPoint,
    addMeasurement,
    selectLayer: (id) => (selectedLayerId = id),
    setDoubleTapFlyAllowed: vi.fn(),
    getToolContext: () => toolContext,
  });
  stopListening = listenToCanvas(tools, canvas);
});

afterEach(() => {
  stopListening();
  canvas.remove();
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

function press(x: number, y: number, init: { button?: number; isPrimary?: boolean } = {}) {
  const event = new MouseEvent("pointerdown", { clientX: x, clientY: y, button: init.button ?? 0 });
  Object.defineProperty(event, "isPrimary", { value: init.isPrimary ?? true });
  canvas.dispatchEvent(event);
}

function release(x: number, y: number, detail = 1) {
  canvas.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, detail }));
}

function click(x: number, y: number) {
  press(x, y);
  release(x, y);
}

function key(name: string, target: EventTarget = document.body) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
}

const polygonSize = () => tools.layerTool.getModel().polygon?.vertices.length ?? 0;

describe("which clicks on the canvas count", () => {
  beforeEach(() => toggleLayerTool(tools, "select"));

  it("takes a click in place, in canvas coordinates", () => {
    press(30, 40);
    release(33, 44);
    expect(tools.layerTool.getModel().polygon?.vertices).toEqual([{ x: 23, y: 24 }]);
  });

  it("ignores a camera drag, the second click of a double click, other buttons, a second finger, and a click without a press", () => {
    press(30, 40);
    release(34, 44.1);
    press(30, 40);
    release(30, 40, 2);
    press(30, 40, { button: 2 });
    release(30, 40);
    press(30, 40, { isPrimary: false });
    release(30, 40);
    release(30, 40);
    expect(polygonSize()).toBe(0);
  });

  it("stops listening when asked", () => {
    stopListening();
    click(30, 40);
    key("Escape");
    expect(polygonSize()).toBe(0);
    expect(tools.layerTool.getModel().mode).toBe("select");
  });
});

describe("only one tool at a time", () => {
  it("stops the other tool when one is chosen", () => {
    toggleMeasure(tools, "area");
    toggleLayerTool(tools, "section");
    expect([tools.measure.getModel().mode, tools.layerTool.getModel().mode]).toEqual([null, "section"]);
    toggleMeasure(tools, "distance");
    expect([tools.measure.getModel().mode, tools.layerTool.getModel().mode]).toEqual(["distance", null]);
  });
});

describe("double click and keys", () => {
  it("keeps the camera from flying only while a tool is active", () => {
    const flyTo = vi.fn();
    canvas.addEventListener("dblclick", flyTo);
    canvas.dispatchEvent(new MouseEvent("dblclick"));
    expect(flyTo).toHaveBeenCalledTimes(1);
    toggleMeasure(tools, "area");
    canvas.dispatchEvent(new MouseEvent("dblclick"));
    expect(flyTo).toHaveBeenCalledTimes(1);
  });

  it("Escape leaves the active tool, but not while typing in a field", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    toggleMeasure(tools, "area");
    key("Escape", input);
    expect(tools.measure.getModel().mode).toBe("area");
    key("Escape");
    expect(tools.measure.getModel().mode).toBeNull();
    toggleLayerTool(tools, "section");
    key("Escape");
    expect(tools.layerTool.getModel().mode).toBeNull();
    input.remove();
  });

  it("does nothing on Enter or Escape while no tool is active", () => {
    const before = [tools.measure.getModel(), tools.layerTool.getModel()];
    key("Enter");
    key("Escape");
    expect(tools.measure.getModel()).toBe(before[0]);
    expect(tools.layerTool.getModel()).toBe(before[1]);
  });
});

describe("what the tools do at the end", () => {
  it("measures an area on Enter, with the up direction as a unit vector", async () => {
    toggleMeasure(tools, "area");
    click(10, 20);
    click(20, 20);
    click(20, 30);
    key("Enter");
    await settle();
    expect(addMeasurement).toHaveBeenCalledWith({ kind: "area", points: [[0, 0, 0], [10, 0, 0], [10, 10, 0]], up: [0, 0, 1] });
  });

  it("cuts the selected layer with the polygon on a double click", () => {
    toggleLayerTool(tools, "select");
    click(10, 20);
    click(110, 20);
    click(60, 70);
    canvas.dispatchEvent(new MouseEvent("dblclick"));
    const filter = { kind: "screenPolygon", viewProj: VIEW, polygonNdc: [[-1, 1], [1, 1], [0, -1]] };
    expect(extractFromLayer).toHaveBeenCalledWith(tools.context.getToolContext(), "layer-1", filter, "カット");
  });

  it.each([
    ["a measurement", { ...CLOUD, measurement: {} }],
    ["a layer without a file", { ...CLOUD, sourcePath: undefined }],
  ])("does not cut %s", (_name, layer) => {
    layers = [layer as unknown as ViewerLayer];
    toggleLayerTool(tools, "select");
    for (const x of [20, 30, 40]) click(x, x);
    finishPolygon(tools);
    expect(extractFromLayer).not.toHaveBeenCalled();
    expect(tools.layerTool.getModel().notice?.text).toBe("点群のレイヤーを選んでから操作してください");
  });

  it("makes a section from the two picked points", async () => {
    toggleLayerTool(tools, "section");
    click(10, 20);
    click(20, 20);
    await settle();
    confirmSection(tools, { thickness: 1, heightMin: 0, heightMax: 5, linePreset: "steep" });
    const section = { a: [0, 0, 0], b: [10, 0, 0], up: [0, 0, 2], thickness: 1, sourceLayerId: "layer-1", linePreset: "steep" };
    expect(extractFromLayer).toHaveBeenCalledWith(tools.context.getToolContext(), "layer-1", expect.objectContaining({ kind: "orientedBox" }), "断面", expect.any(Array), section);
  });

  it("shows a failure of the extraction instead of dropping it", async () => {
    vi.mocked(extractFromLayer).mockRejectedValueOnce(new Error("boom"));
    toggleLayerTool(tools, "select");
    for (const [x, y] of [[10, 20], [60, 20], [60, 60]]) click(x, y);
    finishPolygon(tools);
    await settle();
    expect(reportError).toHaveBeenCalledWith("画面の操作を続けられませんでした: Error: boom", "tool");
  });
});

describe("over time", () => {
  it("throws the polygon away on the first frame with a moved camera", () => {
    toggleLayerTool(tools, "select");
    click(30, 40);
    const stopSampling = sampleCameraEveryFrame(tools);
    vi.advanceTimersByTime(50);
    expect(polygonSize()).toBe(1);
    viewProj = VIEW.map((v) => v + 1);
    vi.advanceTimersByTime(50);
    expect(polygonSize()).toBe(0);
    stopSampling();
  });

  it("hides a notice after its time", () => {
    toggleMeasure(tools, "area");
    key("Enter");
    vi.advanceTimersByTime(2499);
    expect(tools.measure.getModel().notice).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(tools.measure.getModel().notice).toBeNull();
  });
});

describe("starting a cut or a section while a measurement is selected", () => {
  const OTHER_CLOUD = { id: "layer-2", sourcePath: "C:/b.copc.laz" } as unknown as ViewerLayer;
  const MEASUREMENT = { id: "layer-3", measurement: {}, measuredLayerId: "layer-2" } as unknown as ViewerLayer;

  beforeEach(() => {
    layers = [CLOUD, OTHER_CLOUD, MEASUREMENT];
    selectedLayerId = "layer-3";
  });

  it.each(["select", "section"] as const)("selects the point cloud that was measured (%s)", (mode) => {
    toggleLayerTool(tools, mode);
    expect(selectedLayerId).toBe("layer-2");
  });

  it("cuts the point cloud that was measured", () => {
    toggleLayerTool(tools, "select");
    click(20, 30);
    click(60, 30);
    click(60, 60);
    finishPolygon(tools);
    expect(vi.mocked(extractFromLayer).mock.calls.map(([, layerId]) => layerId)).toEqual(["layer-2"]);
  });

  it("selects a remaining point cloud when the measured one is gone", () => {
    layers = [CLOUD, MEASUREMENT];
    toggleLayerTool(tools, "select");
    expect(selectedLayerId).toBe("layer-1");
  });

  it("does not pick a file still being converted when the measured cloud is gone", () => {
    layers = [{ ...OTHER_CLOUD, id: "layer-4", provisional: true }, CLOUD, MEASUREMENT];
    toggleLayerTool(tools, "select");
    expect(selectedLayerId).toBe("layer-1");
  });

  it("selects the measured point cloud again when switching from one tool to the other", () => {
    toggleLayerTool(tools, "select");
    selectedLayerId = "layer-3";
    toggleLayerTool(tools, "section");
    expect(selectedLayerId).toBe("layer-2");
  });

  it("keeps the measurement selected when the tool is turned off", () => {
    toggleLayerTool(tools, "select");
    selectedLayerId = "layer-3";
    toggleLayerTool(tools, "select");
    expect(selectedLayerId).toBe("layer-3");
  });

  it("does not choose a point cloud when nothing is selected", () => {
    selectedLayerId = "";
    toggleLayerTool(tools, "select");
    expect(selectedLayerId).toBe("");
  });

  it("keeps a selected point cloud", () => {
    selectedLayerId = "layer-1";
    toggleLayerTool(tools, "select");
    expect(selectedLayerId).toBe("layer-1");
  });
});
