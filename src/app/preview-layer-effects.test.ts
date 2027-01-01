import { basenameOfPath } from "../datasource/shared/file-name";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { ConversionPreview, DataSource, PrepareOptions, PrepareOutcome } from "../datasource/api/DataSource";
import { NODE_HEADER_BYTES, NODE_MAGIC, NODE_POINT_STRIDE, NODE_VERSION, type ParsedNode } from "../datasource/api/node-format";
import type { CachedNode } from "../renderer/node-cache";
import { arrangePointsInCells } from "../renderer/point-cells";
import type { ViewerLayer } from "../state/layers";
import type { ViewerStatus } from "../state/viewer-status";
import { openFiles, type OpenFilesContext } from "./open-files";
import { fakeCloudLayer, layersWithFakeRenderer } from "./fake-layers";
import { createDisplayContext } from "./display-settings";
import { receiveFrameStats } from "./frame-stats";
import { createViewContext } from "./view";
import { createPreviewProgram, previewViewerLayer, removeLayerOrPreview, samplePreviewSwitch, type PreviewLayerContext } from "./preview-layer-effects";

function cellsAndAreaOf(node: ParsedNode): Pick<CachedNode, "cells" | "occupiedArea"> {
  const { cells, occupiedArea } = arrangePointsInCells(node.pointsBytes, node.origin);
  return { cells, occupiedArea };
}

vi.mock("../datasource/api/conversion-breakdown", () => ({ formatConversionBreakdown: () => "BREAKDOWN" }));

vi.mock("../renderer/gpu-resources", () => {
  const buffer = () => ({ destroy() {} });
  return {
    GpuResources: class {
      isReady() {
        return true;
      }
      resize() {}
      dispose() {}
      createColorSettingsBuffer() {
        return buffer();
      }
      writeColorSettings() {}
      createCachedNode(key: string, node: ParsedNode): CachedNode {
        return {
          key,
          origin: node.origin,
          pointCount: node.pointCount,
          ...cellsAndAreaOf(node),
          pointBuffer: buffer() as unknown as GPUBuffer,
          uniformBuffer: buffer() as unknown as GPUBuffer,
          bindGroup: {} as GPUBindGroup,
          firstDrawnAtMs: null,
        };
      }
      readonly mapTiles = { isEmpty: () => true };
      drawFrame() {}
      readDepthWindow() {
        return Promise.resolve(new Float32Array(1));
      }
      renderDepthWindow() {
        return Promise.resolve(null);
      }
    },
  };
});

const { PointCloudRenderer } = await import("../renderer/point-cloud-renderer");
type Renderer = InstanceType<typeof PointCloudRenderer>;

function nodeBuffer(points: number): ArrayBuffer {
  const buffer = new ArrayBuffer(NODE_HEADER_BYTES + points * NODE_POINT_STRIDE);
  const view = new DataView(buffer);
  for (let i = 0; i < NODE_MAGIC.length; i++) view.setUint8(i, NODE_MAGIC.charCodeAt(i));
  view.setUint32(4, NODE_VERSION, true);
  view.setUint32(8, points, true);
  view.setUint32(12, NODE_POINT_STRIDE, true);
  return buffer;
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
function runFrames(renderer: Renderer, frames: number): void {
  for (let i = 0; i < frames; i++) {
    clock += 100;
    renderer["renderOnce"](clock);
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function previewOf(conversionId: number, generation: number, cells: number, discard: () => Promise<void>): ConversionPreview {
  return {
    conversionId,
    totalPoints: 5_000_000,
    hasColor: true,
    boundsMin: [0, 0, 0],
    boundsMax: [100, 100, 100],
    nodes: Array.from({ length: cells }, (_, i) => ({
      key: `cell-${i}-0@g${generation}`,
      positionKey: `cell-${i}-0`,
      pointCount: 4,
      boundsMin: [i, 0, 0],
      boundsMax: [i + 1, 10, 10],
    })),
    replacements:
      generation === 1 ? [] : Array.from({ length: cells - 1 }, (_, i) => ({ oldKey: `cell-${i}-0@g${generation - 1}`, newKey: `cell-${i}-0@g${generation}` })),
    readNode: () => Promise.resolve(nodeBuffer(4)),
    discard,
  };
}

interface Harness {
  renderer: Renderer;
  layers: ViewerLayer[];
  errors: string[];
  statuses: ViewerStatus[];
  cancel: Mock<() => void>;
  discard: Mock<() => Promise<void>>;
  ctx: OpenFilesContext;
  options: () => PrepareOptions;
  finish: (outcome: PrepareOutcome) => void;
}

function makeHarness(): Harness {
  const renderer = new PointCloudRenderer(fakeCanvas());
  const layers: ViewerLayer[] = [];
  const errors: string[] = [];
  const statuses: ViewerStatus[] = [];
  const cancel = vi.fn<() => void>();
  const discard = vi.fn<() => Promise<void>>(() => Promise.resolve());
  let finish: (outcome: PrepareOutcome) => void = () => {};
  const prepareToOpen = vi.fn<(items: string[] | File[], options: PrepareOptions) => Promise<PrepareOutcome>>(
    () => new Promise<PrepareOutcome>((resolve) => (finish = resolve)),
  );
  const source = {
    prepareToOpen,
    fileNameOf: async (path: string) => basenameOfPath(path),
    open: vi.fn(async () => ({
      cloudId: 3,
      info: { pointCount: 5_000_000, min: [0, 0, 0], max: [100, 100, 100], scale: [1, 1, 1], offset: [0, 0, 0], hasColor: true, crs: { name: "", kind: "none" } },
      nodes: [{ key: "0-0-0-0", pointCount: 1000, boundsMin: [0, 0, 0], boundsMax: [400, 400, 400] }],
    })),
    readNode: vi.fn(() => Promise.resolve(nodeBuffer(1000))),
    cancelConversion: cancel,
    reportToBackendConsole: vi.fn(async () => {}),
  } as unknown as DataSource;
  const previewCtx: PreviewLayerContext = {
    getRenderer: () => renderer,
    getSource: () => source,
    addLayerToList: (layer) => layers.push(layer),
    removeLayer: (id) => {
      renderer.removeLayer(id);
      layers.splice(layers.findIndex((l) => l.id === id), 1);
    },
    reportError: (message) => errors.push(message),
    pointShape: "square",
  };
  let nextId = 1;
  const ctx: OpenFilesContext = {
    getSource: () => source,
    getRenderer: () => renderer,
    setStatus: (s) => statuses.push(s),
    reportError: (message) => errors.push(message),
    setConversionProgress: () => {},
    setConvertingFileName: () => {},
    addLayerToList: (layer) => layers.push(layer),
    nextLayerId: () => `layer-${nextId++}`,
    getTempDir: () => null,
    isMobile: false,
    pointShape: "square",
    refreshOpfsStorageInfo: async () => {},
    openLock: { busy: false },
    preview: createPreviewProgram(previewCtx),
  };
  return {
    renderer,
    layers,
    errors,
    statuses,
    cancel,
    discard,
    ctx,
    options: () => prepareToOpen.mock.calls[prepareToOpen.mock.calls.length - 1][1],
    finish: (outcome) => finish(outcome),
  };
}

function cameraOf(renderer: Renderer): { eye: number[]; target: number[] } {
  return { eye: [...renderer["camera"].eye()], target: [...renderer["camera"].target] };
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("the preview layer on the real renderer (PF-1c AC-3)", () => {
  it("aims at the input bounds at the first preview, then keeps the camera through many replacements, the COPC and the switch", async () => {
    const h = makeHarness();
    const opening = openFiles(h.ctx, ["C:/data/beer.laz"]);
    await flushMicrotasks();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));

    expect(cameraOf(h.renderer).target).toEqual([50, 50, 50]);
    expect(h.layers.map((l) => [l.id, l.name, l.provisional])).toEqual([["preview-4", "beer.laz", true]]);
    runFrames(h.renderer, 10);
    await flushMicrotasks();
    runFrames(h.renderer, 10);
    const settled = cameraOf(h.renderer);

    for (let generation = 2; generation <= 25; generation++) {
      h.options().onPreview?.(previewOf(4, generation, 2 + generation, h.discard));
      runFrames(h.renderer, 3);
      await flushMicrotasks();
      runFrames(h.renderer, 3);
      expect(cameraOf(h.renderer), `after preview ${generation}`).toEqual(settled);
    }
    expect(h.layers.map((l) => l.id)).toEqual(["preview-4"]);

    h.finish({ kind: "ready", path: "C:/tmp/beer.copc.laz", conversion: null });
    await opening;
    expect(h.layers.map((l) => l.id)).toEqual(["preview-4", "layer-1"]);
    runFrames(h.renderer, 30);
    expect(cameraOf(h.renderer)).toEqual(settled);

    samplePreviewSwitch(h.ctx.preview, h.renderer);
    expect(h.layers.map((l) => l.id)).toEqual(["preview-4", "layer-1"]);
    await flushMicrotasks();
    runFrames(h.renderer, 1);
    samplePreviewSwitch(h.ctx.preview, h.renderer);
    expect(h.layers.map((l) => l.id)).toEqual(["layer-1"]);
    expect(h.renderer.getLayerStats("preview-4")).toBeNull();
    expect(h.discard).toHaveBeenCalledTimes(1);
    runFrames(h.renderer, 30);
    expect(cameraOf(h.renderer)).toEqual(settled);
    expect(h.statuses[h.statuses.length - 1]).toEqual({ kind: "ready" });
  });

  it("switches from the preview to the COPC through the frame stats the viewer receives (F19)", async () => {
    const h = makeHarness();
    const display = createDisplayContext(
      { isMobile: false, renderScale: 1, movingRenderScale: null, pixelRatio: 1, pickReachCssPx: 4, pointShape: "square", edlEnabled: false, glassEnabled: false, pointBudgetMax: 5_000_000, pointBudgetStart: 5_000_000, movingFrameTargetMs: null, loadMultipliers: { stillLoad: 2, retained: 2 } },
      false,
      () => h.renderer,
    );
    const viewContext = createViewContext();
    h.renderer.onStatsUpdate((stats) => receiveFrameStats({ display, viewContext, preview: h.ctx.preview, getRenderer: () => h.renderer }, stats));
    const opening = openFiles(h.ctx, ["C:/data/beer.laz"]);
    await flushMicrotasks();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));
    runFrames(h.renderer, 10);
    await flushMicrotasks();
    h.finish({ kind: "ready", path: "C:/tmp/beer.copc.laz", conversion: null });
    await opening;
    expect(h.layers.map((l) => l.id)).toEqual(["preview-4", "layer-1"]);

    for (let i = 0; i < 6 && h.layers.length > 1; i++) {
      runFrames(h.renderer, 5);
      await flushMicrotasks();
    }

    expect(h.layers.map((l) => l.id)).toEqual(["layer-1"]);
    expect(h.discard).toHaveBeenCalledTimes(1);
    runFrames(h.renderer, 5);
    expect(display.stats.get()?.layerCount).toBe(1);
    expect(viewContext.state.get().rendererHasLayers).toBe(true);
  });

  it("fits the COPC as before when no preview came (PF-1c AC-6)", async () => {
    const h = makeHarness();
    const opening = openFiles(h.ctx, ["C:/data/small.las"]);
    await flushMicrotasks();
    h.finish({ kind: "ready", path: "C:/tmp/small.copc.laz", conversion: null });
    await opening;
    expect(h.layers.map((l) => [l.id, l.provisional])).toEqual([["layer-1", undefined]]);
    expect(cameraOf(h.renderer).target).toEqual([200, 200, 200]);
  });
});

describe("removing the preview through the open flow (PF-1c AC-5)", () => {
  it("cancels the conversion, discards the preview and does not open the COPC that still came back", async () => {
    const h = makeHarness();
    const opening = openFiles(h.ctx, ["C:/data/beer.laz"]);
    await flushMicrotasks();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));
    const { layers, renderer } = layersWithFakeRenderer(fakeCloudLayer("preview-4"));

    removeLayerOrPreview(h.ctx.preview, layers, "preview-4");
    expect(h.ctx.preview.getModel().confirmingRemovalOf).toBe("preview-4");
    expect(h.cancel).not.toHaveBeenCalled();
    h.ctx.preview.dispatch({ type: "previewRemovalConfirmed" });

    expect(h.cancel).toHaveBeenCalledTimes(1);
    expect(h.discard).toHaveBeenCalledTimes(1);
    expect(h.layers).toEqual([]);
    h.finish({ kind: "ready", path: "C:/tmp/beer.copc.laz", conversion: null });
    await opening;
    expect(h.layers).toEqual([]);
    expect(h.statuses[h.statuses.length - 1]).toEqual({ kind: "idle" });
    expect(h.errors).toEqual(["変換をキャンセルしました"]);
    expect(renderer.removeLayer).not.toHaveBeenCalled();
  });

  it("leaves the preview and keeps nothing else when the user dismisses the confirmation", async () => {
    const h = makeHarness();
    const opening = openFiles(h.ctx, ["C:/data/beer.laz"]);
    await flushMicrotasks();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));

    removeLayerOrPreview(h.ctx.preview, layersWithFakeRenderer().layers, "preview-4");
    h.ctx.preview.dispatch({ type: "previewRemovalDismissed" });

    expect(h.cancel).not.toHaveBeenCalled();
    expect(h.discard).not.toHaveBeenCalled();
    expect(h.layers.map((l) => l.id)).toEqual(["preview-4"]);
    h.finish({ kind: "cancelled" });
    await opening;
  });

  it("removes any other layer at once, as before", () => {
    const h = makeHarness();
    const { layers, renderer } = layersWithFakeRenderer(fakeCloudLayer("layer-1"));
    removeLayerOrPreview(h.ctx.preview, layers, "layer-1");
    expect(layers.state.get().layers).toEqual([]);
    expect(renderer.removeLayer).toHaveBeenCalledWith("layer-1");
    expect(h.ctx.preview.getModel().confirmingRemovalOf).toBeNull();
  });

  it("keeps the preview and shows the error when the conversion fails", async () => {
    const h = makeHarness();
    const opening = openFiles(h.ctx, ["C:/data/beer.laz"]);
    await flushMicrotasks();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));
    h.finish({ kind: "failed", summary: "変換に失敗しました", details: "詳しく" });
    await opening;
    expect(h.layers.map((l) => l.id)).toEqual(["preview-4"]);
    expect(h.errors).toEqual(["詳しく"]);
    expect(h.statuses[h.statuses.length - 1]).toEqual({ kind: "error", message: "変換に失敗しました" });
    expect(h.discard).not.toHaveBeenCalled();
  });
});

describe("how the open flow ends a preview (PF-1c AC-1)", () => {
  async function openWithPreviewThen(end: (h: Harness) => void): Promise<Harness> {
    const h = makeHarness();
    const opening = openFiles(h.ctx, ["C:/data/beer.laz"]);
    await flushMicrotasks();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));
    end(h);
    await opening;
    return h;
  }

  it.each([
    ["fails", (h: Harness) => h.finish({ kind: "failed", summary: "s", details: "d" })],
    ["is cancelled from the progress dialog", (h: Harness) => h.finish({ kind: "cancelled" })],
  ] as [string, (h: Harness) => void][])("stops the preview when the conversion %s, so removing it needs no confirmation", async (_name, end) => {
    const h = await openWithPreviewThen(end);
    expect(h.ctx.preview.getModel().runs.map((r) => r.phase)).toEqual(["stopped"]);
    removeLayerOrPreview(h.ctx.preview, layersWithFakeRenderer().layers, "preview-4");
    expect(h.ctx.preview.getModel().confirmingRemovalOf).toBeNull();
    expect(h.layers).toEqual([]);
    expect(h.cancel).not.toHaveBeenCalled();
  });

  it("stops the preview when opening the converted COPC throws", async () => {
    const h = makeHarness();
    (h.ctx.getSource() as unknown as { open: Mock }).open.mockRejectedValueOnce(new Error("open failed"));
    const opening = openFiles(h.ctx, ["C:/data/beer.laz"]);
    await flushMicrotasks();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));
    h.finish({ kind: "ready", path: "C:/tmp/beer.copc.laz", conversion: null });
    await opening;
    expect(h.ctx.preview.getModel().runs.map((r) => r.phase)).toEqual(["stopped"]);
    expect(h.layers.map((l) => l.id)).toEqual(["preview-4"]);
  });

  it("revokes the download of a conversion it drops after the user removed the preview", async () => {
    const revoke = vi.fn();
    vi.stubGlobal("URL", { revokeObjectURL: revoke });
    try {
      await openWithPreviewThen((h) => {
        removeLayerOrPreview(h.ctx.preview, layersWithFakeRenderer().layers, "preview-4");
        h.ctx.preview.dispatch({ type: "previewRemovalConfirmed" });
        h.finish({
          kind: "ready",
          path: "beer.copc.laz",
          conversion: { outputName: "beer.copc.laz", platform: "web", sourceFormat: "laz", stageTimings: {} as never, warnings: [], download: { url: "blob:x", fileName: "beer.copc.laz" } },
        });
      });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(revoke).toHaveBeenCalledWith("blob:x");
  });

  it("hands the later previews to the renderer as a replaced hierarchy of the same layer", async () => {
    const h = makeHarness();
    const opening = openFiles(h.ctx, ["C:/data/beer.laz"]);
    await flushMicrotasks();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));
    h.options().onPreview?.(previewOf(4, 2, 5, h.discard));
    expect([...(h.renderer["layers"].byId.get("preview-4")?.hierarchyByKey.keys() ?? [])]).toContain("cell-4-0@g2");
    h.finish({ kind: "cancelled" });
    await opening;
  });
});

describe("the start of a conversion in the open flow (PF-1c audit R2 F-2)", () => {
  it("tells the preview program and the status when a conversion starts, so an ended preview the desktop let go is removed", async () => {
    const h = makeHarness();
    const first = openFiles(h.ctx, ["C:/data/a.laz"]);
    await flushMicrotasks();
    h.options().onConverting?.();
    h.options().onPreview?.(previewOf(4, 1, 2, h.discard));
    h.finish({ kind: "failed", summary: "s", details: "d" });
    await first;

    const second = openFiles(h.ctx, ["C:/data/b.laz"]);
    await flushMicrotasks();
    h.options().onConverting?.();
    h.finish({ kind: "cancelled" });
    await second;
    expect(h.layers.map((l) => l.id)).toEqual(["preview-4"]);

    const third = openFiles(h.ctx, ["C:/data/c.laz"]);
    await flushMicrotasks();
    h.options().onConverting?.();
    expect(h.statuses[h.statuses.length - 1]).toEqual({ kind: "converting" });
    expect(h.layers).toEqual([]);
    expect(h.discard).toHaveBeenCalledTimes(1);
    h.finish({ kind: "cancelled" });
    await third;
  });
});

describe("samplePreviewSwitch", () => {
  it("does nothing without a renderer", () => {
    const h = makeHarness();
    h.ctx.preview.dispatch({ type: "previewArrived", preview: previewOf(4, 1, 1, h.discard), name: "a.las" });
    h.ctx.preview.dispatch({ type: "conversionFinished" });
    h.ctx.preview.dispatch({ type: "copcLayerAdded", layerId: "layer-9" });
    expect(() => samplePreviewSwitch(h.ctx.preview, null)).not.toThrow();
    expect(h.ctx.preview.getModel().runs).toHaveLength(1);
  });
});

describe("failures of the preview effects", () => {
  it("shows a failed discard in the error log", async () => {
    const h = makeHarness();
    const failingDiscard = () => Promise.reject(new Error("gone"));
    h.ctx.preview.dispatch({ type: "previewArrived", preview: previewOf(4, 1, 1, failingDiscard), name: "a.las" });
    h.ctx.preview.dispatch({ type: "conversionFailed" });
    h.ctx.preview.dispatch({ type: "previewRemovalRequested", layerId: "preview-4" });
    await flushMicrotasks();
    expect(h.errors).toEqual(["下見を扱えませんでした: Error: gone"]);
  });

  it("reports, and does not loop, when reporting the failure fails too", async () => {
    const reported: string[] = [];
    let calls = 0;
    const program = createPreviewProgram({
      getRenderer: () => null,
      getSource: () => null,
      addLayerToList: () => {},
      removeLayer: () => {},
      reportError: (message) => {
        calls++;
        if (calls === 1) throw new Error("log is broken");
        reported.push(message);
      },
      pointShape: "square",
    });
    program.dispatch({ type: "previewArrived", preview: previewOf(4, 1, 1, () => Promise.reject(new Error("gone"))), name: "a.las" });
    program.dispatch({ type: "conversionFailed" });
    program.dispatch({ type: "previewRemovalRequested", layerId: "preview-4" });
    await flushMicrotasks();
    expect(reported).toEqual(["下見を扱えませんでした: Error: log is broken"]);
  });
});

describe("previewViewerLayer", () => {
  it("is a provisional layer without a file to close, with the input's points and bounds", () => {
    const layer = previewViewerLayer("preview-4", "beer.laz", previewOf(4, 1, 3, () => Promise.resolve()), "round");
    expect(layer).toMatchObject({
      id: "preview-4",
      name: "beer.laz",
      provisional: true,
      cloudId: -1,
      nodeCount: 3,
      colorMode: "rgb",
      pointShape: "round",
      info: { pointCount: 5_000_000, min: [0, 0, 0], max: [100, 100, 100], hasColor: true },
    });
    expect(layer.sourcePath).toBeUndefined();
  });
});
