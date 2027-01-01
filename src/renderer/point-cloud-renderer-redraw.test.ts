// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_HEADER_BYTES, NODE_MAGIC, NODE_POINT_STRIDE, NODE_VERSION, type ParsedNode } from "../datasource/api/node-format";
import type { DrawFrameOptions, NodePortion } from "./draw-options";
import { GpuErrorLog } from "./gpu-error-log";
import type { CachedNode } from "./node-cache";
import type { LayerHierarchyNode } from "./node-selection";

const gpuLog = vi.hoisted(() => ({
  draws: [] as { keys: string[]; drawnPoints: number; options: DrawFrameOptions }[],
  colorWrites: 0,
  recovered: () => {},
  reportError: (() => {}) as (message: string) => void,
}));

vi.mock("./gpu-resources", () => {
  function fakeMapTiles() {
    const images = new Set<string>();
    let version = 0;
    return {
      get version() {
        return version;
      },
      isEmpty: () => images.size === 0,
      hasImage: (key: string) => images.has(key),
      setCurrent: () => {},
      addImage: (tile: { key: string }) => {
        images.add(tile.key);
        version++;
      },
      clear: () => {
        images.clear();
        version++;
      },
    };
  }

  return {
    GpuResources: class {
      readonly mapTiles = fakeMapTiles();
      constructor(reportError: (message: string) => void, onDeviceRecovered: () => void) {
        gpuLog.reportError = reportError;
        gpuLog.recovered = onDeviceRecovered;
      }
      init() {
        return Promise.resolve();
      }
      isReady() {
        return true;
      }
      resize() {}
      dispose() {}
      createColorSettingsBuffer() {
        return { destroy() {} };
      }
      writeColorSettings() {
        gpuLog.colorWrites++;
      }
      createCachedNode(key: string, node: ParsedNode): CachedNode {
        const cell = { firstPoint: 0, pointCount: node.pointCount, boundsMin: [-1, -1, -1], boundsMax: [1, 1, 1] };
        return {
          key,
          origin: node.origin,
          pointCount: node.pointCount,
          cells: [cell] as unknown as CachedNode["cells"],
          occupiedArea: 4,
          pointBuffer: { destroy() {} } as unknown as GPUBuffer,
          uniformBuffer: { destroy() {} } as unknown as GPUBuffer,
          bindGroup: {} as GPUBindGroup,
          firstDrawnAtMs: null,
        };
      }
      drawFrame(_viewProj: unknown, _w: number, _h: number, nodes: CachedNode[], options: DrawFrameOptions) {
        const portions: NodePortion[] = nodes.map((n) => options.nodePortion(n));
        gpuLog.draws.push({ keys: nodes.map((n) => n.key), drawnPoints: portions.reduce((s, p) => s + p.drawnPoints, 0), options });
      }
      readDepthWindow(_x0: number, _y0: number, size: number) {
        const depths = new Float32Array(size * size).fill(1);
        depths[Math.floor((size * size) / 2)] = 0.5;
        return Promise.resolve(depths);
      }
      renderDepthWindow() {
        return Promise.resolve(null);
      }
    },
  };
});

const { PointCloudRenderer } = await import("./point-cloud-renderer");
type Renderer = InstanceType<typeof PointCloudRenderer>;

const FRAME_MS = 16;
const SETTLE_MS = 1000;

function nodeBuffer(points: number): ArrayBuffer {
  const buffer = new ArrayBuffer(NODE_HEADER_BYTES + points * NODE_POINT_STRIDE);
  const view = new DataView(buffer);
  for (let i = 0; i < NODE_MAGIC.length; i++) view.setUint8(i, NODE_MAGIC.charCodeAt(i));
  view.setUint32(4, NODE_VERSION, true);
  view.setUint32(8, points, true);
  view.setUint32(12, NODE_POINT_STRIDE, true);
  view.setUint16(NODE_HEADER_BYTES + 16, 100, true);
  return buffer;
}

function hierarchyNode(key: string, points = 4): LayerHierarchyNode {
  return { key, pointCount: points, boundsMin: [-1, -1, -1], boundsMax: [1, 1, 1] };
}

let clock = 0;
let renderer: Renderer;

function frame(afterMs = FRAME_MS): number {
  const before = gpuLog.draws.length;
  clock += afterMs;
  renderer["renderOnce"](clock);
  return gpuLog.draws.length - before;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function addLayer(id: string, keys: string[]): void {
  renderer.addLayer(id, {
    hierarchy: keys.map((key) => hierarchyNode(key)),
    readNode: () => Promise.resolve(nodeBuffer(4)),
    boundsMin: [-1, -1, -1],
    boundsMax: [1, 1, 1],
    colorMode: "intensity",
    visible: true,
  });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    frame(SETTLE_MS);
    await flush();
  }
}

function drawsInQuietFrames(count = 30): number {
  let draws = 0;
  for (let i = 0; i < count; i++) draws += frame();
  return draws;
}

function lastDraw() {
  return gpuLog.draws[gpuLog.draws.length - 1];
}

const tile = { key: "t", corners: [] } as unknown as Parameters<Renderer["addMapTileImage"]>[0];

beforeEach(async () => {
  gpuLog.draws.length = 0;
  gpuLog.colorWrites = 0;
  clock = 0;
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 600;
  renderer = new PointCloudRenderer(canvas);
  await renderer.init();
  addLayer("a", ["0-0-0-0"]);
  await settle();
});

afterEach(() => {
  renderer.dispose();
  vi.unstubAllGlobals();
});

describe("drawing only when something on screen changes", () => {
  it("stops drawing and stops writing colors once loading and fading are over", () => {
    expect(lastDraw().keys).toEqual(["1:0-0-0-0"]);
    const colorWrites = gpuLog.colorWrites;
    expect(drawsInQuietFrames()).toBe(0);
    expect(gpuLog.colorWrites).toBe(colorWrites);
  });

  it.each<[string, (r: Renderer) => void]>([
    ["the camera turns", (r) => r["camera"].rotate(0.1, 0)],
    ["the camera zooms", (r) => (r["camera"].distance *= 2)],
    ["the camera target moves", (r) => (r["camera"].target[0] += 0.1)],
    ["the projection changes", (r) => r.setProjectionMode("orthographic")],
    ["the map view is entered", (r) => r.enterMapView()],
    ["the element is resized", (r) => r.resize(400, 300)],
    ["the element is resized to the same size, which clears the canvas", (r) => r.resize(800, 600)],
    ["the resolution changes", (r) => r.setRenderScale(0.5)],
    ["the layer is hidden", (r) => r.setLayerVisible("a", false)],
    ["the layer is removed", (r) => r.removeLayer("a")],
    ["the color mode changes", (r) => r.setLayerColorMode("a", "rgb")],
    ["the point shape changes", (r) => r.setLayerPointShape("a", r.getPointShape() === "round" ? "square" : "round")],
    ["the point size changes", (r) => r.setLayerPointSize("a", 9)],
    ["a class is hidden", (r) => r.setLayerHiddenClasses("a", 1n << 6n)],
    ["the background changes", (r) => r.setBackgroundMode("sky")],
    ["the grid is turned off", (r) => r.setGridEnabled(false)],
    ["EDL is switched", (r) => r.setEdlEnabled(!r.getEdlEnabled())],
    ["the animation setting changes", (r) => r.setAnimationEnabled(false)],
    ["the point budget hides points", (r) => r.setPointBudget(1)],
    ["a map tile arrives", (r) => r.addMapTileImage(tile, {} as ImageBitmap)],
    ["the map tiles are cleared", (r) => r.clearMapTiles()],
    ["the page becomes visible again", () => document.dispatchEvent(new Event("visibilitychange"))],
  ])("draws the next frame when %s", (_, change) => {
    change(renderer);
    expect(frame()).toBe(1);
  });

  it("draws once when a class is hidden and once when it is shown again", () => {
    renderer.setLayerHiddenClasses("a", 1n << 6n);
    expect(frame()).toBe(1);
    expect(drawsInQuietFrames()).toBe(0);
    renderer.setLayerHiddenClasses("a", 0n);
    expect(frame()).toBe(1);
    expect(drawsInQuietFrames()).toBe(0);
  });

  it("draws the next frame after the GPU device was recovered, even when no points are shown", () => {
    renderer.removeLayer("a");
    frame();
    expect(drawsInQuietFrames()).toBe(0);
    gpuLog.recovered();
    expect(frame()).toBe(1);
  });

  it("draws the next frame after a GPU error, because the frame it came from may not be on screen", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    gpuLog.reportError("out of memory");
    expect(frame()).toBe(1);
    expect(drawsInQuietFrames()).toBe(0);
  });

  it("keeps drawing while each drawn frame fails, and the error list stays at one counted entry", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const errors = new GpuErrorLog();
    renderer.onGpuErrorReported((message) => errors.report(message));
    gpuLog.reportError("invalid pipeline");
    for (let i = 0; i < 30; i++) {
      expect(frame()).toBe(1);
      gpuLog.reportError("invalid pipeline");
    }
    expect(errors.list().map(({ message, count }) => ({ message, count }))).toEqual([{ message: "invalid pipeline", count: 31 }]);
  });

  it("keeps the intervals of skipped frames out of the ones that move the point budget", () => {
    const skippedIntervalMs = 7;
    for (let i = 0; i < 30; i++) expect(frame(skippedIntervalMs)).toBe(0);
    expect(renderer["autoBudget"].allFrameDeltasMs).toContain(skippedIntervalMs);
    expect(renderer["autoBudget"].recentFrameDeltasMs).not.toContain(skippedIntervalMs);
  });

  it("stops watching the page once disposed", () => {
    const remove = vi.spyOn(document, "removeEventListener");
    renderer.dispose();
    expect(remove).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
  });

  it("does not start watching the page when disposed before init finished", async () => {
    const add = vi.spyOn(document, "addEventListener");
    const disposedEarly = new PointCloudRenderer(document.createElement("canvas"));
    const initialising = disposedEarly.init();
    disposedEarly.dispose();
    await initialising;
    expect(add).not.toHaveBeenCalledWith("visibilitychange", expect.any(Function));
  });

  it("draws a layer that is added, and each step of its fade, then stops", async () => {
    addLayer("b", ["0-0-0-0"]);
    frame();
    await flush();
    let draws = 0;
    for (let i = 0; i < 25; i++) draws += frame();
    expect(lastDraw().keys).toHaveLength(2);
    expect(draws).toBeGreaterThanOrEqual(15);
    expect(drawsInQuietFrames()).toBe(0);
  });

  it("draws when a loaded node widens the intensity range", async () => {
    const colorWrites = gpuLog.colorWrites;
    renderer["layers"].byId.get("a")!.intensityRange = { min: 0, max: 5000 };
    expect(frame()).toBe(1);
    expect(gpuLog.colorWrites).toBeGreaterThan(colorWrites);
  });

  it("still goes on to draw the larger point budget that follows a stop", async () => {
    renderer["camera"].rotate(0.1, 0);
    frame();
    renderer["autoBudget"] = { ...renderer["autoBudget"], budget: 4, max: 100 };
    addLayer("b", ["0-0-0-0"]);
    renderer["camera"].cancelMotion();
    frame();
    await flush();
    renderer["camera"].rotate(0.1, 0);
    frame();
    const whileMoving = lastDraw().drawnPoints;
    let draws = 0;
    for (let i = 0; i < 40; i++) draws += frame();
    expect(draws).toBeGreaterThan(0);
    expect(lastDraw().drawnPoints).toBeGreaterThan(whileMoving);
  });

  it("picks the same point while frames are being skipped", async () => {
    gpuLog.draws.length = 0;
    renderer["camera"].rotate(0.1, 0);
    frame();
    const afterDrawing = await renderer.pickPoint(100, 100);
    await settle();
    drawsInQuietFrames();
    expect(frame()).toBe(0);
    expect(await renderer.pickPoint(100, 100)).toEqual(afterDrawing);
    expect(afterDrawing).not.toBeNull();
  });
});
