import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversionPreviewDto } from "../../shared/conversion-preview";
import type { DecompressRequest, DecompressResponse } from "./laz-decompress.worker";
import type { WorkerRequest, WorkerResponse } from "../web-protocol";

const RECORD_WIDTH = 4;
const SEQUENTIAL_POINTS = 4 * 64 * 1024;
const PARALLEL_POINTS = 600_000;

class FakeStore {
  generation = 0;
  changed = false;
  freed = 0;
  constructor(
    readonly conversionId: number,
    readonly cap: number,
  ) {}
  publish(): ConversionPreviewDto | null {
    if (!this.changed) return null;
    this.changed = false;
    this.generation++;
    return {
      conversion_id: this.conversionId,
      total_points: 0,
      has_color: false,
      bounds_min: [0, 0, 0],
      bounds_max: [1, 1, 1],
      nodes: [{ key: `cell-0-0@g${this.generation}`, position_key: "cell-0-0", point_count: 1, bounds_min: [0, 0, 0], bounds_max: [1, 1, 1] }],
      replacements: [],
    };
  }
  readNode(key: string): Uint8Array | undefined {
    return key === `cell-0-0@g${this.generation}` ? new Uint8Array([this.generation]) : undefined;
  }
  free(): void {
    this.freed++;
  }
}

const world = vi.hoisted(() => ({
  totalPoints: 0,
  failOnFeed: null as number | null,
  feedError: new Error("read failed") as Error,
  stores: [] as FakeStore[],
  pushedBytes: 0,
}));

class FakeConverter {
  private fed = 0;
  private feeds = 0;
  private store: FakeStore | null = null;
  totalPoints(): number {
    return world.totalPoints;
  }
  recordWidth(): number {
    return RECORD_WIDTH;
  }
  startPreview(conversionId: number, cap: number): FakeStore {
    this.store = new FakeStore(conversionId, cap);
    world.stores.push(this.store);
    return this.store;
  }
  feed(batchSize: number) {
    this.feeds++;
    if (world.failOnFeed === this.feeds) throw world.feedError;
    const count = Math.min(batchSize, world.totalPoints - this.fed);
    this.fed += count;
    if (count > 0 && this.store) this.store.changed = true;
    return { points_read: this.fed, total_points: world.totalPoints, done: count === 0 };
  }
  pushSerializedRecords(bytes: Uint8Array): void {
    world.pushedBytes += bytes.byteLength;
    if (this.store) this.store.changed = true;
  }
  finish() {
    return { point_count: this.fed, stage_timings: {}, warnings: [] };
  }
  openNextFile(): void {}
  setDeclaredTotals(): void {}
  free(): void {}
}

vi.mock("../../../wasm/pcv-wasm/pcv_wasm.js", () => ({
  default: async () => {},
  init_panic_hook: () => {},
  inspectLasHeaderSummary: () => ({ declared_points: 1_000, layout_key: "format 6", crs_label: "Missing", file_size_bytes: 10 }),
  lastAllocationFailureMessage: () => null,
  opfsScratchPoolSize: () => 1,
  WasmConverter: FakeConverter,
  WasmExtractor: class {},
  WasmRasterizer: class {},
  WasmRasterPreview: class {},
  WasmSectionLine: class {},
  WasmCopcFile: class {},
  WasmPointFileConverter: class {},
  WasmThinFilter: class {},
  WasmDtm: class {},
}));

vi.mock("../opfs", () => ({
  withConversionLock: async (_locks: unknown, callback: () => Promise<unknown>) => ({ kind: "acquired", result: await callback() }),
  outputFileNameFor: () => "out.copc.laz",
  outputFileNameForMulti: () => "merged.copc.laz",
  writeMultiCacheMeta: async () => {},
  multiDisplayNameFor: (names: string[]) => names.join("+"),
  cleanupStaleScratchDirsWithoutStoppingTheJob: async () => {},
  createScratchPool: async () => ({ dirName: "scratch", handles: [] }),
  createOutputHandle: async () => ({}),
  writeCacheMeta: async () => {},
  closeHandles: () => {},
  removeScratchDir: async () => {},
  removeOutputFile: async () => {},
}));

class FakeDecompressWorker {
  onmessage: ((event: MessageEvent<DecompressResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  private remaining = 0;
  postMessage(request: DecompressRequest): void {
    setTimeout(() => {
      if (request.type === "init") {
        this.remaining = request.count;
        this.respond({ type: "decompress-ready", id: request.id });
        return;
      }
      const count = Math.min(request.batchSize, this.remaining);
      this.remaining -= count;
      this.respond(count === 0 ? { type: "decompress-done", id: request.id } : { type: "decompress-batch", id: request.id, bytes: new ArrayBuffer(count * RECORD_WIDTH) });
    }, 0);
  }
  private respond(response: DecompressResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<DecompressResponse>);
  }
  terminate(): void {}
}

const scope = vi.hoisted(() => ({
  onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  posted: [] as WorkerResponse[],
  postMessage(message: WorkerResponse) {
    scope.posted.push(message);
  },
}));

beforeAll(async () => {
  vi.stubGlobal("self", scope);
  vi.stubGlobal("navigator", { locks: {}, hardwareConcurrency: 2 });
  vi.stubGlobal("Worker", FakeDecompressWorker);
  await import("./copc.worker");
});

beforeEach(() => {
  scope.posted = [];
  world.totalPoints = SEQUENTIAL_POINTS;
  world.failOnFeed = null;
  world.feedError = new Error("read failed");
  world.stores = [];
  world.pushedBytes = 0;
});

afterEach(() => vi.clearAllMocks());

function send(request: WorkerRequest): void {
  scope.onmessage?.({ data: request } as MessageEvent<WorkerRequest>);
}

async function convert(id: number, previewPointCap: number | null): Promise<WorkerResponse[]> {
  const from = scope.posted.length;
  send({ type: "convertStart", id, file: new File([], "a.laz"), maxPointsPerNode: 100_000, isMobile: false, previewPointCap });
  await vi.waitFor(() => expect(scope.posted.slice(from).some((m) => (m.type === "convert-done" || m.type === "convert-failed") && m.id === id)).toBe(true));
  return scope.posted.slice(from).filter((m) => "id" in m && m.id === id);
}

function previewKeys(messages: WorkerResponse[]): string[] {
  return messages.flatMap((m) => (m.type === "convert-preview" ? [m.preview.nodes[0].key] : []));
}

function indexOfType(messages: WorkerResponse[], type: WorkerResponse["type"]): number {
  return messages.findIndex((m) => m.type === type);
}

async function ask(request: WorkerRequest): Promise<WorkerResponse> {
  const from = scope.posted.length;
  send(request);
  await vi.waitFor(() => expect(scope.posted.slice(from).some((m) => "id" in m && m.id === request.id)).toBe(true));
  return scope.posted.slice(from).find((m) => "id" in m && m.id === request.id) as WorkerResponse;
}

describe("copc.worker: the preview of a single LAS/LAZ conversion (PF-1d AC-4, AC-5)", () => {
  it("builds the store with the cap and sends the first preview while reading, before the reading ends", async () => {
    const messages = await convert(1, 838_860);
    expect(world.stores.map((s) => s.cap)).toEqual([838_860]);
    const firstPreview = indexOfType(messages, "convert-preview");
    const lastReading = messages.map((m) => m.type === "convert-progress" && m.progress.phase === "reading").lastIndexOf(true);
    expect(firstPreview).toBeGreaterThanOrEqual(0);
    expect(firstPreview).toBeLessThan(lastReading);
  });

  it("sends the changes of the last batches at the end of reading without waiting for the interval, before convert-done", async () => {
    const messages = await convert(2, 4_000_000);
    const keys = previewKeys(messages);
    const store = world.stores[0];
    expect(keys[keys.length - 1]).toBe(`cell-0-0@g${store.generation}`);
    expect(store.changed).toBe(false);
    expect(messages.map((m) => m.type).lastIndexOf("convert-preview")).toBeLessThan(indexOfType(messages, "convert-done"));
  });

  it("sends what changed since the last preview before convert-failed when reading fails", async () => {
    world.failOnFeed = 3;
    const messages = await convert(3, 4_000_000);
    expect(previewKeys(messages)).toEqual(["cell-0-0@g1", "cell-0-0@g2"]);
    expect(messages.map((m) => m.type).lastIndexOf("convert-preview")).toBeLessThan(indexOfType(messages, "convert-failed"));
  });

  it("builds no store and sends no preview without a cap", async () => {
    const messages = await convert(4, null);
    expect(world.stores).toEqual([]);
    expect(previewKeys(messages)).toEqual([]);
  });

  it("sends previews on the parallel reading path too, where the decompress workers' bytes come in", async () => {
    world.totalPoints = PARALLEL_POINTS;
    const messages = await convert(5, 4_000_000);
    expect(world.pushedBytes).toBe(PARALLEL_POINTS * RECORD_WIDTH);
    expect(previewKeys(messages).length).toBeGreaterThan(0);
    expect(world.stores[0].changed).toBe(false);
  });

  it("answers the nodes of the last preview, stale for others, and frees the store on discard", async () => {
    await convert(6, 4_000_000);
    const store = world.stores[0];
    const node = await ask({ type: "previewReadNode", id: 60, conversionId: 6, key: `cell-0-0@g${store.generation}` });
    expect(node.type).toBe("preview-node");
    if (node.type === "preview-node") expect(new Uint8Array(node.buffer)).toEqual(new Uint8Array([store.generation]));
    expect(await ask({ type: "previewReadNode", id: 61, conversionId: 6, key: "cell-0-0@g999" })).toEqual({ type: "readNode-stale", id: 61 });
    expect(await ask({ type: "previewDiscard", id: 62, conversionId: 6 })).toEqual({ type: "preview-discarded", id: 62 });
    expect(store.freed).toBe(1);
  });

  it("marks a conversion ended when it finishes, so a later start frees the older ended stores", async () => {
    await convert(7, 4_000_000);
    await convert(8, 4_000_000);
    await convert(9, 4_000_000);
    expect(world.stores.map((s) => s.freed)).toEqual([1, 0, 0]);
  });

  it("hands the end of a merge tool to the tool as tool-done, not as convert-done (translateForTool)", async () => {
    world.totalPoints = 1_000;
    const from = scope.posted.length;
    send({ type: "toolMergeStart", id: 90, files: [new File([], "a.copc.laz"), new File([], "b.copc.laz")], isMobile: false, label: "合成" });
    await vi.waitFor(() => expect(scope.posted.slice(from).some((m) => (m.type === "tool-done" || m.type === "tool-failed" || m.type === "convert-done") && m.id === 90)).toBe(true));
    const types = scope.posted.slice(from).filter((m) => "id" in m && m.id === 90).map((m) => m.type);
    expect(types).toContain("tool-done");
    expect(types).not.toContain("convert-done");
  });
});

describe("copc.worker: telling the page that wasm trapped (RF-9)", () => {
  it("sends wasm-trapped once, after the failure of the conversion", async () => {
    world.failOnFeed = 2;
    world.feedError = new WebAssembly.RuntimeError("memory access out of bounds");
    const messages = await convert(901, null);
    expect(messages.map((m) => m.type)).toContain("convert-failed");
    await vi.waitFor(() => expect(scope.posted.filter((m) => m.type === "wasm-trapped")).toEqual([{ type: "wasm-trapped", during: "job" }]));
    expect(indexOfType(scope.posted, "wasm-trapped")).toBeGreaterThan(indexOfType(scope.posted, "convert-failed"));
  });

  it("does not send it for an ordinary failure", async () => {
    world.failOnFeed = 2;
    await convert(902, null);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(indexOfType(scope.posted, "wasm-trapped")).toBe(-1);
  });
});
