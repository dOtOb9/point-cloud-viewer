// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { NODE_HEADER_BYTES, NODE_MAGIC, NODE_POINT_STRIDE, NODE_VERSION } from "../datasource/api/node-format";
import type { LayerHierarchyNode } from "./node-selection";
import { PointCloudRenderer } from "./point-cloud-renderer";
import { createRecordingGpu } from "./recording-gpu-device";

type NotAScreenChange =
  | "init"
  | "start"
  | "stop"
  | "dispose"
  | "pickPoint"
  | "getViewSnapshot"
  | "getLayerStats"
  | "getPointBudget"
  | "getAutoPointBudgetEnabled"
  | "getAutoPointBudgetMax"
  | "getEdlEnabled"
  | "getRenderScale"
  | "getPointShape"
  | "getIsMobile"
  | "shownMapAreas"
  | "hasMapTileImage"
  | "onStatsUpdate"
  | "onGpuErrorReported"
  | "onLayerClassesReported"
  | "onNodeLoadErrorReported";

type ScreenChange = Exclude<keyof PointCloudRenderer, NotAScreenChange>;

const SEEDS = [1, 2, 3, 4, 5, 6];
const STEPS_PER_SEED = 500;
const CHANCE_OF_A_CHANGE = 0.25;
const FRAME_INTERVALS_MS = [16, 16, 16, 120, 600];
const NODE_POINTS = 40;
const MOST_LAYERS = 4;

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function nodeBuffer(points: number, random: () => number): ArrayBuffer {
  const buffer = new ArrayBuffer(NODE_HEADER_BYTES + points * NODE_POINT_STRIDE);
  const view = new DataView(buffer);
  for (let i = 0; i < NODE_MAGIC.length; i++) view.setUint8(i, NODE_MAGIC.charCodeAt(i));
  view.setUint32(4, NODE_VERSION, true);
  view.setUint32(8, points, true);
  view.setUint32(12, NODE_POINT_STRIDE, true);
  for (let point = 0; point < points; point++) {
    const at = NODE_HEADER_BYTES + point * NODE_POINT_STRIDE;
    for (let axis = 0; axis < 3; axis++) view.setFloat32(at + axis * 4, random() * 2 - 1, true);
    view.setUint16(at + 16, Math.floor(random() * 60000), true);
  }
  return buffer;
}

function hierarchyOf(keys: readonly string[]): LayerHierarchyNode[] {
  return keys.map((key) => ({ key, pointCount: NODE_POINTS, boundsMin: [-1, -1, -1], boundsMax: [1, 1, 1] }));
}

async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

async function startRenderer(coarsePointer: boolean) {
  const gpu = createRecordingGpu();
  vi.stubGlobal("GPUTextureUsage", new Proxy({}, { get: () => 1 }));
  vi.stubGlobal("GPUBufferUsage", new Proxy({}, { get: () => 1 }));
  vi.stubGlobal("GPUShaderStage", new Proxy({}, { get: () => 1 }));
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: coarsePointer && query.includes("coarse") }));
  vi.stubGlobal("devicePixelRatio", 1.75);
  vi.stubGlobal("navigator", {
    userAgent: "test",
    gpu: { requestAdapter: () => Promise.resolve({ requestDevice: () => Promise.resolve(gpu.device) }), getPreferredCanvasFormat: () => "bgra8unorm" },
  });
  const canvas = document.createElement("canvas");
  canvas.getContext = (() => gpu.context) as unknown as HTMLCanvasElement["getContext"];
  canvas.getBoundingClientRect = () => ({ width: 800, height: 600 }) as DOMRect;
  const renderer = new PointCloudRenderer(canvas);
  await renderer.init();
  renderer.resize(800, 600);
  return { gpu, canvas, renderer };
}

function screenChanges(renderer: PointCloudRenderer, random: () => number): Record<ScreenChange, () => void> {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const onSomeLayer = (change: (id: string) => void) => () => {
    const ids = [...renderer["layers"].byId.keys()];
    if (ids.length > 0) change(pick(ids));
  };
  let layersMade = 0;
  let tilesMade = 0;
  return {
    addLayer: () => {
      if (renderer["layers"].byId.size >= MOST_LAYERS) return;
      renderer.addLayer(`L${layersMade++}`, {
        hierarchy: hierarchyOf(["0-0-0-0", "1-0-0-0", "1-1-0-0"]),
        readNode: () => Promise.resolve(nodeBuffer(NODE_POINTS, random)),
        boundsMin: [-1, -1, -1],
        boundsMax: [1, 1, 1],
        colorMode: "rgb",
        visible: true,
      });
    },
    removeLayer: onSomeLayer((id) => renderer.removeLayer(id)),
    replaceLayerHierarchy: onSomeLayer((id) => renderer.replaceLayerHierarchy(id, hierarchyOf(["0-0-0-0", "1-0-0-0"]), [])),
    setLayerVisible: onSomeLayer((id) => renderer.setLayerVisible(id, random() < 0.6)),
    setLayerColorMode: onSomeLayer((id) => renderer.setLayerColorMode(id, pick(["rgb", "elevation", "intensity", "classification"]))),
    setLayerPointShape: onSomeLayer((id) => renderer.setLayerPointShape(id, pick(["round", "square"]))),
    setLayerPointSize: onSomeLayer((id) => renderer.setLayerPointSize(id, 1 + Math.floor(random() * 6))),
    setLayerHiddenClasses: onSomeLayer((id) => renderer.setLayerHiddenClasses(id, pick([0n, 1n, 1n << 6n]))),
    focusLayer: onSomeLayer((id) => renderer.focusLayer(id)),
    focusBox: () => renderer.focusBox([-1, -1, -1], [1, 1, random()]),
    setViewPreset: () => renderer.setViewPreset(pick(["top", "front"])),
    fitAll: () => renderer.fitAll(),
    resize: () => renderer.resize(pick([400, 800]), 600),
    setRenderScale: () => renderer.setRenderScale(pick([0.5, 1])),
    setBackgroundMode: () => renderer.setBackgroundMode(pick(["sky", "solid-dark", "solid-light"])),
    setProjectionMode: () => renderer.setProjectionMode(pick(["perspective", "orthographic"])),
    setGridEnabled: () => renderer.setGridEnabled(random() < 0.5),
    setEdlEnabled: () => renderer.setEdlEnabled(random() < 0.5),
    setAnimationEnabled: () => renderer.setAnimationEnabled(random() < 0.5),
    setPointBudget: () => renderer.setPointBudget(pick([10, 60, 1_000_000])),
    setAutoPointBudgetEnabled: () => renderer.setAutoPointBudgetEnabled(random() < 0.5),
    setCenterPriorityStrength: () => renderer.setCenterPriorityStrength(random()),
    setMinCenterPriorityWeight: () => renderer.setMinCenterPriorityWeight(random()),
    setDoubleTapFlyAllowed: () => renderer.setDoubleTapFlyAllowed(random() < 0.5),
    enterMapView: () => renderer.enterMapView(),
    leaveMapView: () => renderer.leaveMapView(null),
    setMapTiles: () => renderer.setMapTiles(pick([["t0"], ["t1", "t2"], [], ["t3", "t4", "t0"]])),
    addMapTileImage: () =>
      renderer.addMapTileImage(
        { key: `t${tilesMade++ % 5}`, zoom: 1, corners: [0, 0, 1, 0, 1, 1, 0, 1] },
        { width: 4, height: 4 } as ImageBitmap,
      ),
    clearMapTiles: () => renderer.clearMapTiles(),
  };
}

function otherChanges(renderer: PointCloudRenderer, random: () => number): (() => void)[] {
  return [
    () => renderer["camera"].rotate(random() - 0.5, 0),
    () => (renderer["camera"].target[0] += random() - 0.5),
    () => renderer["handleDeviceRecovered"](),
  ];
}

function drawAnyway(renderer: PointCloudRenderer, canvas: HTMLCanvasElement): void {
  const frame = renderer["lastFrame"]!;
  for (const layer of renderer["layers"].byId.values()) {
    if (layer.visible) renderer["writeColors"](layer, renderer["colorsOf"](layer));
  }
  renderer["gpu"].drawFrame(frame.viewProj, canvas.width, canvas.height, renderer["lastDrawn"], frame.drawOptions);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("skipped frames", () => {
  it.each(SEEDS)("would have issued the same GPU commands as the last drawn frame, seed %i", async (seed) => {
    const random = seededRandom(seed * 7919);
    const { gpu, canvas, renderer } = await startRenderer(seed % 2 === 0);
    const changes = [...Object.entries(screenChanges(renderer, random)), ...otherChanges(renderer, random).map((change, i) => [`other ${i}`, change] as const)];
    let clock = 0;
    let lastDrawnCommands: string[] = [];
    let changesSinceDraw: string[] = [];
    let skipped = 0;
    const mismatches: string[] = [];

    for (let step = 0; step < STEPS_PER_SEED; step++) {
      if (random() < CHANCE_OF_A_CHANGE) {
        const [name, change] = changes[Math.floor(random() * changes.length)];
        change();
        changesSinceDraw.push(name);
      }
      await flush();
      gpu.takeCommands();
      clock += FRAME_INTERVALS_MS[Math.floor(random() * FRAME_INTERVALS_MS.length)];
      renderer["renderOnce"](clock);
      const commands = gpu.takeCommands();
      if (commands.includes("submit")) {
        lastDrawnCommands = commands;
        changesSinceDraw = [];
        continue;
      }
      skipped++;
      drawAnyway(renderer, canvas);
      if (gpu.takeCommands().join("\n") !== lastDrawnCommands.join("\n")) {
        mismatches.push(`step ${step} after ${changesSinceDraw.join(", ")}`);
      }
    }

    renderer.dispose();
    expect(skipped).toBeGreaterThan(STEPS_PER_SEED / 10);
    expect(mismatches.slice(0, 3)).toEqual([]);
  });
});
