import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HierarchyNodeInfo } from "../datasource/api/DataSource";
import { NODE_HEADER_BYTES, NODE_MAGIC, NODE_POINT_STRIDE, NODE_VERSION, parseNodeBuffer, type ParsedNode } from "../datasource/api/node-format";
import type { CachedNode } from "./node-cache";
import { arrangePointsInCells } from "./point-cells";
import type { LayerHierarchyNode } from "./node-selection";
import type { RenderStats } from "./render-stats";

interface FakeBuffer {
  destroyed: boolean;
  destroy(): void;
}

function fakeBuffer(): FakeBuffer {
  return {
    destroyed: false,
    destroy() {
      this.destroyed = true;
    },
  };
}

const gpuLog = vi.hoisted(() => ({
  drawnFrames: [] as string[][],
  intensityRanges: [] as ({ min: number; max: number } | null)[],
  hiddenClasses: [] as { buffer: unknown; hidden: bigint }[],
  createdNodes: 0,
  depthWindowNodes: [] as string[][],
}));

function cellsAndAreaOf(node: ParsedNode): Pick<CachedNode, "cells" | "occupiedArea"> {
  const { cells, occupiedArea } = arrangePointsInCells(node.pointsBytes, node.origin);
  return { cells, occupiedArea };
}

vi.mock("./gpu-resources", () => ({
  GpuResources: class {
    isReady() {
      return true;
    }
    resize() {}
    dispose() {}
    createColorSettingsBuffer() {
      return fakeBuffer();
    }
    writeColorSettings(buffer: unknown, _mode: unknown, _elevation: unknown, intensity: { min: number; max: number } | null, hidden: bigint) {
      gpuLog.hiddenClasses.push({ buffer, hidden });
      gpuLog.intensityRanges.push(intensity);
    }
    createCachedNode(key: string, node: ParsedNode): CachedNode {
      gpuLog.createdNodes++;
      return {
        key,
        origin: node.origin,
        pointCount: node.pointCount,
        ...cellsAndAreaOf(node),
        pointBuffer: fakeBuffer() as unknown as GPUBuffer,
        uniformBuffer: fakeBuffer() as unknown as GPUBuffer,
        bindGroup: {} as GPUBindGroup,
        firstDrawnAtMs: null,
      };
    }
    readonly mapTiles = { isEmpty: () => true };
    drawFrame(_viewProj: unknown, _w: number, _h: number, nodes: CachedNode[]) {
      gpuLog.drawnFrames.push(nodes.map((n) => n.key));
    }
    readDepthWindow(_x0: number, _y0: number, size: number) {
      const depths = new Float32Array(size * size);
      depths[Math.floor((size * size) / 2)] = 0.5;
      return Promise.resolve(depths);
    }
    renderDepthWindow(_viewProj: unknown, _size: number, nodes: CachedNode[]) {
      gpuLog.depthWindowNodes.push(nodes.map((n) => n.key));
      return Promise.resolve(null);
    }
  },
}));

const { PointCloudRenderer } = await import("./point-cloud-renderer");
const { MOBILE_RETAINED_POINTS_MULTIPLIER } = await import("./device-profile");
type Renderer = InstanceType<typeof PointCloudRenderer>;

function nodeBuffer(intensities: number[], classes: number[] = []): ArrayBuffer {
  const buffer = new ArrayBuffer(NODE_HEADER_BYTES + intensities.length * NODE_POINT_STRIDE);
  const view = new DataView(buffer);
  for (let i = 0; i < NODE_MAGIC.length; i++) view.setUint8(i, NODE_MAGIC.charCodeAt(i));
  view.setUint32(4, NODE_VERSION, true);
  view.setUint32(8, intensities.length, true);
  view.setUint32(12, NODE_POINT_STRIDE, true);
  intensities.forEach((value, i) => view.setUint16(NODE_HEADER_BYTES + i * NODE_POINT_STRIDE + 16, value, true));
  classes.forEach((code, i) => view.setUint8(NODE_HEADER_BYTES + i * NODE_POINT_STRIDE + 18, code));
  return buffer;
}

function cell(key: string, positionKey?: string, min = -1, max = 1): LayerHierarchyNode {
  return {
    key,
    pointCount: 2,
    boundsMin: [min, min, min],
    boundsMax: [max, max, max],
    ...(positionKey === undefined ? {} : { positionKey }),
  };
}

class ControlledReader {
  readonly requested: string[] = [];
  private readonly waiting = new Map<string, (buffer: ArrayBuffer) => void>();
  intensitiesFor: (key: string) => number[] = () => [100, 200];
  classesFor: (key: string) => number[] = () => [];

  readonly readNode = (key: string): Promise<ArrayBuffer> => {
    this.requested.push(key);
    return new Promise((resolve) => this.waiting.set(key, resolve));
  };

  async deliver(key: string): Promise<void> {
    const resolve = this.waiting.get(key);
    if (!resolve) throw new Error(`readNode("${key}") is not waiting`);
    this.waiting.delete(key);
    resolve(nodeBuffer(this.intensitiesFor(key), this.classesFor(key)));
    await flushMicrotasks();
  }

  async deliverAll(): Promise<void> {
    for (const key of [...this.waiting.keys()]) await this.deliver(key);
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

function fakeCanvas(): HTMLCanvasElement {
  return {
    width: 800,
    height: 600,
    clientWidth: 800,
    clientHeight: 600,
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
  } as unknown as HTMLCanvasElement;
}

let clock = 0;
function renderFrame(renderer: Renderer): string[] {
  clock += 1000;
  renderer["renderOnce"](clock);
  return gpuLog.drawnFrames[gpuLog.drawnFrames.length - 1] ?? [];
}

function addLayer(renderer: Renderer, id: string, hierarchy: HierarchyNodeInfo[], reader: ControlledReader): void {
  renderer.addLayer(id, {
    hierarchy,
    readNode: reader.readNode,
    boundsMin: [-1, -1, -1],
    boundsMax: [1, 1, 1],
    colorMode: "intensity",
    visible: true,
  });
}

function cachedEntry(renderer: Renderer, key: string): CachedNode | undefined {
  return renderer["cache"].peek(key);
}

beforeEach(() => {
  gpuLog.drawnFrames.length = 0;
  gpuLog.intensityRanges.length = 0;
  gpuLog.depthWindowNodes.length = 0;
  gpuLog.hiddenClasses.length = 0;
  gpuLog.createdNodes = 0;
});

describe("PointCloudRenderer.replaceLayerHierarchy", () => {
  it("keeps the layer id, the camera and the other layers", async () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    const readerA = new ControlledReader();
    const readerB = new ControlledReader();
    addLayer(renderer, "a", [cell("c0@g1", "c0")], readerA);
    addLayer(renderer, "b", [cell("0-0-0-0")], readerB);
    renderFrame(renderer);
    await readerA.deliverAll();
    await readerB.deliverAll();
    for (let i = 0; i < 5; i++) renderFrame(renderer);
    const eyeBefore = renderer["camera"].eye();
    const targetBefore = [...renderer["camera"].target];
    const focusedBefore = renderer["focusedLayerId"];
    const otherHierarchy = renderer["layers"].byId.get("b")?.hierarchy;

    renderer.replaceLayerHierarchy("a", [cell("c0@g1", "c0"), cell("c0@g2", "c0", -3, 3)], [{ oldKey: "c0@g1", newKey: "c0@g2" }]);
    for (let i = 0; i < 5; i++) renderFrame(renderer);

    expect(renderer.getLayerStats("a")).not.toBeNull();
    expect(renderer["camera"].eye()).toEqual(eyeBefore);
    expect([...renderer["camera"].target]).toEqual(targetBefore);
    expect(renderer["focusedLayerId"]).toBe(focusedBefore);
    expect(renderer["layers"].byId.get("b")?.hierarchy).toBe(otherHierarchy);
    expect(renderer["layers"].byId.get("a")?.sceneBounds?.max).toEqual([3, 3, 3]);
    expect([...(renderer["layers"].byId.get("a")?.hierarchyByKey.keys() ?? [])].sort()).toEqual(["c0@g1", "c0@g2"]);
  });

  it("draws the old key until the new key is loaded, then draws only the new key with the old first-drawn time", async () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    const reader = new ControlledReader();
    addLayer(renderer, "a", [cell("c0@g1", "c0")], reader);
    renderFrame(renderer);
    await reader.deliver("c0@g1");
    renderFrame(renderer);
    const old = cachedEntry(renderer, "1:c0@g1");
    const firstDrawn = old?.firstDrawnAtMs;
    expect(firstDrawn).not.toBeNull();

    renderer.replaceLayerHierarchy("a", [cell("c0@g1", "c0"), cell("c0@g2", "c0")], [{ oldKey: "c0@g1", newKey: "c0@g2" }]);
    expect(renderFrame(renderer)).toEqual(["1:c0@g1"]);
    expect(renderFrame(renderer)).toEqual(["1:c0@g1"]);

    await reader.deliver("c0@g2");

    expect(renderFrame(renderer)).toEqual(["1:c0@g2"]);
    expect(cachedEntry(renderer, "1:c0@g2")?.firstDrawnAtMs).toBe(firstDrawn);
    expect((old?.pointBuffer as unknown as FakeBuffer).destroyed).toBe(true);
    expect(cachedEntry(renderer, "1:c0@g1")).toBeUndefined();
  });

  it("does not hand the depth pick a node whose buffers the replacement destroyed before the next frame", async () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    const reader = new ControlledReader();
    addLayer(renderer, "a", [cell("c0@g1", "c0")], reader);
    renderFrame(renderer);
    await reader.deliver("c0@g1");
    expect(renderFrame(renderer)).toEqual(["1:c0@g1"]);
    renderer.replaceLayerHierarchy("a", [cell("c0@g1", "c0"), cell("c0@g2", "c0")], [{ oldKey: "c0@g1", newKey: "c0@g2" }]);
    renderFrame(renderer);
    await reader.deliver("c0@g2");

    await renderer.pickPoint(400, 300);

    expect(gpuLog.depthWindowNodes).toEqual([[]]);
  });

  it("drops a result that arrives for a key the replacement removed, so it never enters the cache", async () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    const reader = new ControlledReader();
    addLayer(renderer, "a", [cell("c0"), cell("c1", undefined, 2, 3)], reader);
    renderFrame(renderer);
    expect(reader.requested.sort()).toEqual(["c0", "c1"]);

    renderer.replaceLayerHierarchy("a", [cell("c0")], []);
    await reader.deliver("c1");
    renderer["handleNodeLoaded"]("1:c1", parseNodeBuffer(nodeBuffer([1, 2])));

    expect(cachedEntry(renderer, "1:c1")).toBeUndefined();
    expect(renderer["cache"].size).toBe(0);
    await reader.deliver("c0");
    expect(renderer["cache"].size).toBe(1);
  });

  it("only widens the intensity range across replacements and never resets it", async () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    const reader = new ControlledReader();
    reader.intensitiesFor = (key) => (key === "c0@g1" ? [10, 500] : [200, 300]);
    addLayer(renderer, "a", [cell("c0@g1", "c0")], reader);
    renderFrame(renderer);
    await reader.deliver("c0@g1");

    renderer.replaceLayerHierarchy("a", [cell("c0@g1", "c0"), cell("c0@g2", "c0")], [{ oldKey: "c0@g1", newKey: "c0@g2" }]);
    renderFrame(renderer);
    expect(gpuLog.intensityRanges[gpuLog.intensityRanges.length - 1]).toEqual({ min: 10, max: 500 });
    await reader.deliver("c0@g2");
    renderFrame(renderer);

    expect(gpuLog.intensityRanges[gpuLog.intensityRanges.length - 1]).toEqual({ min: 10, max: 500 });
  });

  it("fits the ground grid to the replaced hierarchy", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("c0")], new ControlledReader());
    const cellSizeBefore = renderer["gridPlacement"].gridCellSize;

    renderer.replaceLayerHierarchy("a", [cell("c0"), cell("c1", undefined, -500, 500)], []);

    expect(renderer["gridPlacement"].gridCellSize).toBeGreaterThan(cellSizeBefore);
  });

  it("drops without throwing a result that arrives for a layer that was removed", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("c0")], new ControlledReader());
    renderer.removeLayer("a");

    expect(() => renderer["handleNodeLoaded"]("1:c0", parseNodeBuffer(nodeBuffer([1, 2])))).not.toThrow();
    expect(renderer["cache"].size).toBe(0);
  });

  it("does nothing for a layer that is gone", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());

    expect(() => renderer.replaceLayerHierarchy("missing", [cell("c0")], [])).not.toThrow();
  });
});

describe("PointCloudRenderer.getLayerStats", () => {
  it("returns the counts of one layer, and the totals stay the sum of the layers", async () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    const readerA = new ControlledReader();
    const readerB = new ControlledReader();
    addLayer(renderer, "a", [cell("c0"), cell("c1", undefined, 0, 1)], readerA);
    addLayer(renderer, "b", [cell("c0")], readerB);
    let totals: RenderStats | null = null;
    renderer.onStatsUpdate((stats) => (totals = stats));
    renderFrame(renderer);
    await readerA.deliver("c0");
    await readerB.deliver("c0");
    renderFrame(renderer);

    const a = renderer.getLayerStats("a");
    const b = renderer.getLayerStats("b");

    expect(a).toEqual({ drawnPoints: 2, drawnNodes: 1, loadingNodes: 1, queuedNodes: 0 });
    expect(b).toEqual({ drawnPoints: 2, drawnNodes: 1, loadingNodes: 0, queuedNodes: 0 });
    const last = totals as RenderStats | null;
    expect(last?.drawnPoints).toBe(4);
    expect(last?.drawnNodes).toBe(2);
    expect(last?.loadingNodes).toBe(1);
  });

  it("returns null for a layer that was removed", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("c0")], new ControlledReader());

    renderer.removeLayer("a");

    expect(renderer.getLayerStats("a")).toBeNull();
  });
});

describe("PointCloudRenderer.addLayer camera", () => {
  function addFarLayer(renderer: Renderer, id: string, camera: "fitNodes" | "keep"): void {
    renderer.addLayer(id, {
      hierarchy: [cell("0-0-0-0", undefined, 100, 140)],
      readNode: new ControlledReader().readNode,
      boundsMin: [100, 100, 100],
      boundsMax: [140, 140, 140],
      colorMode: "intensity",
      visible: true,
      camera,
    });
  }

  it("keeps the camera and the focused layer, even after the frames run, when asked to keep it", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("0-0-0-0")], new ControlledReader());
    for (let i = 0; i < 5; i++) renderFrame(renderer);
    const eyeBefore = renderer["camera"].eye();

    addFarLayer(renderer, "b", "keep");
    for (let i = 0; i < 30; i++) renderFrame(renderer);

    expect(renderer["camera"].eye()).toEqual(eyeBefore);
    expect(renderer["focusedLayerId"]).toBe("a");
  });

  it("moves to the new layer by default", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("0-0-0-0")], new ControlledReader());
    for (let i = 0; i < 5; i++) renderFrame(renderer);
    const eyeBefore = renderer["camera"].eye();

    addFarLayer(renderer, "b", "fitNodes");
    for (let i = 0; i < 30; i++) renderFrame(renderer);

    expect(renderer["camera"].eye()).not.toEqual(eyeBefore);
    expect(renderer["focusedLayerId"]).toBe("b");
  });

  it("moves to a layer when asked to focus it", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("0-0-0-0")], new ControlledReader());
    addFarLayer(renderer, "b", "keep");
    renderer.focusLayer("b");
    for (let i = 0; i < 60; i++) renderFrame(renderer);
    expect([...renderer["camera"].target]).toEqual([120, 120, 120]);
    expect(renderer["focusedLayerId"]).toBe("b");
  });

  it("moves to the input bounds of a layer that has no nodes yet when asked to focus it", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("0-0-0-0")], new ControlledReader());
    renderer.addLayer("empty", {
      hierarchy: [],
      readNode: new ControlledReader().readNode,
      boundsMin: [200, 200, 200],
      boundsMax: [220, 220, 220],
      colorMode: "intensity",
      visible: true,
      camera: "keep",
    });
    renderer.focusLayer("empty");
    for (let i = 0; i < 60; i++) renderFrame(renderer);
    expect([...renderer["camera"].target]).toEqual([210, 210, 210]);
  });

  it("aims at the input bounds, not at the few nodes there are yet, when asked to fit the input bounds", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    renderer.addLayer("p", {
      hierarchy: [cell("cell-0-0@g1", "cell-0-0", 0, 1)],
      readNode: new ControlledReader().readNode,
      boundsMin: [0, 0, 0],
      boundsMax: [100, 100, 100],
      colorMode: "rgb",
      visible: true,
      camera: "fitInputBounds",
    });

    expect([...renderer["camera"].target]).toEqual([50, 50, 50]);
  });
});

describe("PointCloudRenderer.shownMapAreas", () => {
  it("lays the map under the layers that are shown, not under a hidden one far away", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    const reader = new ControlledReader();
    addLayer(renderer, "shown", [cell("c0")], reader);
    const areaOfTheShownLayer = renderer.shownMapAreas()[0];
    renderer.addLayer("hidden", {
      hierarchy: [cell("c0", undefined, 900_000, 900_001)],
      readNode: reader.readNode,
      boundsMin: [900_000, 900_000, -500],
      boundsMax: [900_001, 900_001, -499],
      colorMode: "intensity",
      visible: false,
    });
    expect(renderer.shownMapAreas()[0]).toEqual(areaOfTheShownLayer);
  });

  it("keeps the map while every layer is hidden", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("c0")], new ControlledReader());
    const areas = renderer.shownMapAreas();
    renderer.setLayerVisible("a", false);
    expect(areas).not.toEqual([]);
    expect(renderer.shownMapAreas()).toEqual(areas);
  });

  it("asks for no map while the camera looks up from under the ground", () => {
    const renderer = new PointCloudRenderer(fakeCanvas());
    addLayer(renderer, "a", [cell("c0")], new ControlledReader());
    vi.spyOn(renderer["camera"], "eye").mockReturnValue([0, 0, -1000]);
    expect(renderer.shownMapAreas()).toEqual([]);
  });
});

describe("memory limits of the renderer", () => {
  function rendererWithBudget(budget: number, max: number): Renderer {
    const renderer = new PointCloudRenderer(fakeCanvas());
    renderer["autoBudget"] = { ...renderer["autoBudget"], enabled: false, budget, max };
    return renderer;
  }

  it("keeps twice the highest point budget, so lowering the budget does not throw nodes away", () => {
    const renderer = rendererWithBudget(100, 1000);
    renderFrame(renderer);
    expect(renderer["cache"].maxPoints).toBe(2000);
  });

  it("does not request more points than the cache can keep", () => {
    const renderer = rendererWithBudget(2, 2);
    const reader = new ControlledReader();
    addLayer(renderer, "a", [cell("r1"), cell("r2"), cell("r3")], reader);
    renderFrame(renderer);
    expect(reader.requested).toHaveLength(2);
  });
});

describe("points loaded while the camera is still", () => {
  const HIGHEST_BUDGET = 4;
  const POINTS_PER_NODE = 2;
  const FRAME_MS = 16;
  const REQUESTS_AT_ONCE_ON_ANY_CPU = 8;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function eightNodes(): HierarchyNodeInfo[] {
    return ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"].map((key) => cell(key));
  }

  function rendererOn({ touch }: { touch: boolean }) {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: touch && query === "(pointer: coarse)" }));
    vi.stubGlobal("navigator", { deviceMemory: touch ? 4 : 8 });
    const renderer = new PointCloudRenderer(fakeCanvas());
    renderer["autoBudget"] = { ...renderer["autoBudget"], enabled: false, budget: HIGHEST_BUDGET, max: HIGHEST_BUDGET };
    Object.assign(renderer["loader"]!, { maxConcurrent: REQUESTS_AT_ONCE_ON_ANY_CPU });
    const reader = new ControlledReader();
    addLayer(renderer, "a", eightNodes(), reader);
    return { renderer, reader };
  }

  function drawnPoints(renderer: Renderer): number {
    return renderer["drawnPointCounts"]().reduce((sum, node) => sum + node.pointCount, 0);
  }

  function moveThenStop(renderer: Renderer): void {
    renderer["camera"].rotate(0.01, 0);
    clock += FRAME_MS;
    renderer["renderOnce"](clock);
    renderFrame(renderer);
  }

  it("asks for three times the highest budget on a touch device that is still", () => {
    const { renderer, reader } = rendererOn({ touch: true });
    renderFrame(renderer);
    expect(reader.requested).toHaveLength((3 * HIGHEST_BUDGET) / POINTS_PER_NODE);
  });

  it("asks for twice the highest budget while the camera moves", () => {
    const { renderer, reader } = rendererOn({ touch: true });
    renderer["cameraStillness"] = { pose: { eye: [9, 9, 9], target: [9, 9, 9] }, movedAtMs: clock };
    clock += FRAME_MS;
    renderer["renderOnce"](clock);
    expect(reader.requested).toHaveLength((2 * HIGHEST_BUDGET) / POINTS_PER_NODE);
  });

  it("asks for twice the highest budget on a desktop even when still", () => {
    const { renderer, reader } = rendererOn({ touch: false });
    renderFrame(renderer);
    renderFrame(renderer);
    expect(reader.requested).toHaveLength((2 * HIGHEST_BUDGET) / POINTS_PER_NODE);
  });

  it("does not read a loaded node again when the camera moves and stops repeatedly", async () => {
    const { renderer, reader } = rendererOn({ touch: true });
    renderFrame(renderer);
    await reader.deliverAll();
    renderFrame(renderer);
    const readsBeforeMoving = reader.requested.length;

    for (let i = 0; i < 10; i++) moveThenStop(renderer);

    expect(reader.requested).toHaveLength(readsBeforeMoving);
    expect(renderer["cache"].totalCachedPoints()).toBe(3 * HIGHEST_BUDGET);
  });

  function addHiddenView(renderer: Renderer, reader: ControlledReader, id: string, keys: string[]): void {
    addLayer(renderer, id, keys.map((key) => cell(key)), reader);
    renderer.setLayerVisible(id, false);
  }

  function showOnly(renderer: Renderer, shown: string): void {
    for (const id of renderer["layers"].byId.keys()) renderer.setLayerVisible(id, id === shown);
  }

  it("still has the nodes of a still view after other nodes were loaded while moving", async () => {
    const { renderer, reader } = rendererOn({ touch: true });
    addHiddenView(renderer, reader, "b", ["s1", "s2"]);
    renderFrame(renderer);
    await reader.deliverAll();
    renderFrame(renderer);

    showOnly(renderer, "b");
    renderer["camera"].rotate(0.01, 0);
    clock += FRAME_MS;
    renderer["renderOnce"](clock);
    await reader.deliverAll();
    const readsWhileAway = reader.requested.length;
    showOnly(renderer, "a");
    renderFrame(renderer);

    expect(reader.requested).toHaveLength(readsWhileAway);
  });

  it("keeps no more than its limit of retained points", async () => {
    const { renderer, reader } = rendererOn({ touch: true });
    const otherViews = ["b", "c", "d"];
    for (const id of otherViews) addHiddenView(renderer, reader, id, ["1", "2", "3", "4", "5", "6"]);
    renderFrame(renderer);
    await reader.deliverAll();

    for (const id of otherViews) {
      showOnly(renderer, id);
      renderFrame(renderer);
      await reader.deliverAll();
      expect(renderer["cache"].totalCachedPoints()).toBeLessThanOrEqual(MOBILE_RETAINED_POINTS_MULTIPLIER * HIGHEST_BUDGET);
    }
    expect(renderer["cache"].totalCachedPoints()).toBe(MOBILE_RETAINED_POINTS_MULTIPLIER * HIGHEST_BUDGET);
  });

  it("draws no more points than the budget set by the user while more are loaded", async () => {
    const { renderer, reader } = rendererOn({ touch: true });
    renderer.setPointBudget(2 * HIGHEST_BUDGET);
    renderFrame(renderer);
    await reader.deliverAll();
    renderFrame(renderer);
    expect(renderer["cache"].totalCachedPoints()).toBeGreaterThan(2 * HIGHEST_BUDGET);
    expect(drawnPoints(renderer)).toBeLessThanOrEqual(2 * HIGHEST_BUDGET);
    expect(drawnPoints(renderer)).toBeGreaterThan(0);
  });
});

describe("PointCloudRenderer classifications", () => {
  const GROUND_AND_BUILDING = (1n << 2n) | (1n << 6n);

  async function twoLoadedLayers() {
    const renderer = new PointCloudRenderer(fakeCanvas());
    const reports: [string, bigint][] = [];
    renderer.onLayerClassesReported((id, found) => reports.push([id, found]));
    const readers = [new ControlledReader(), new ControlledReader()];
    readers[0].classesFor = (key) => (key === "0-0-0-0" ? [2, 6] : [6, 2]);
    readers[1].classesFor = () => [2, 6];
    addLayer(renderer, "a", [cell("0-0-0-0"), cell("1-0-0-0")], readers[0]);
    addLayer(renderer, "b", [cell("0-0-0-0")], readers[1]);
    renderFrame(renderer);
    await readers[0].deliverAll();
    await readers[1].deliverAll();
    renderFrame(renderer);
    return { renderer, reports, readers };
  }

  function lastHiddenOf(renderer: Renderer, id: string): bigint | undefined {
    const buffer = renderer["layers"].byId.get(id)?.colorBuffer;
    return [...gpuLog.hiddenClasses].reverse().find((written) => written.buffer === buffer)?.hidden;
  }

  it("reports the classes of a layer only when a loaded node adds one", async () => {
    const { reports } = await twoLoadedLayers();
    expect(reports).toEqual([
      ["a", GROUND_AND_BUILDING],
      ["b", GROUND_AND_BUILDING],
    ]);
  });

  it("hides a class in one layer without reading or building any node again, and leaves the other layer", async () => {
    const { renderer, readers } = await twoLoadedLayers();
    const requestedBefore = readers[0].requested.length;
    const createdBefore = gpuLog.createdNodes;
    const cachedBefore = cachedEntry(renderer, "1:0-0-0-0");

    renderer.setLayerHiddenClasses("a", 1n << 6n);
    renderFrame(renderer);

    expect(lastHiddenOf(renderer, "a")).toBe(1n << 6n);
    expect(lastHiddenOf(renderer, "b")).toBe(0n);
    expect(readers[0].requested).toHaveLength(requestedBefore);
    expect(gpuLog.createdNodes).toBe(createdBefore);
    expect(cachedEntry(renderer, "1:0-0-0-0")).toBe(cachedBefore);
  });

  it("writes the classes hidden while a layer was not shown once it is shown", async () => {
    const { renderer } = await twoLoadedLayers();
    renderer.setLayerVisible("a", false);
    renderFrame(renderer);
    renderer.setLayerHiddenClasses("a", 1n << 6n);
    renderFrame(renderer);
    expect(lastHiddenOf(renderer, "a")).toBe(0n);

    renderer.setLayerVisible("a", true);
    renderFrame(renderer);

    expect(lastHiddenOf(renderer, "a")).toBe(1n << 6n);
  });

  it("writes the hidden classes into the new buffer after the device is recovered", async () => {
    const { renderer } = await twoLoadedLayers();
    renderer.setLayerHiddenClasses("a", 1n << 6n);
    renderFrame(renderer);
    const lostBuffer = renderer["layers"].byId.get("a")?.colorBuffer;

    renderer["handleDeviceRecovered"]();
    renderFrame(renderer);

    expect(renderer["layers"].byId.get("a")?.colorBuffer).not.toBe(lostBuffer);
    expect(lastHiddenOf(renderer, "a")).toBe(1n << 6n);
  });
});
