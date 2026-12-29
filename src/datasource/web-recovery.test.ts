import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversionPreviewDto } from "./conversion-preview";
import type { ConversionPreview } from "./DataSource";
import type { WorkerLike } from "./recovering-worker";
import { StaleNodeRequestError } from "./stale-node-error";
import { WebSource } from "./web";
import type { TrappedDuring, WorkerRequest, WorkerResponse } from "./web-protocol";

vi.mock("./opfs", () => ({
  findCachedOutput: async () => null,
  isOpfsAvailable: async () => true,
  ensurePersistentStorage: async () => {},
  requiredBytesForPointCount: () => 0,
  requiredScratchBytes: () => 0,
  estimateQuota: async () => ({ quota: 1, usage: 0 }),
  hasEnoughQuota: () => true,
}));

const previewWithoutNodes = (conversionId: number): ConversionPreviewDto => ({ conversion_id: conversionId, total_points: 0, has_color: false, bounds_min: [0, 0, 0], bounds_max: [1, 1, 1], nodes: [], replacements: [] });
const THIN = { method: "grid" } as never;

class FakeWorker implements WorkerLike {
  readonly sent: WorkerRequest[] = [];
  terminated = false;
  onmessage: WorkerLike["onmessage"] = null;
  onerror: ((event: ErrorEvent) => void) | null = null;

  postMessage(message: unknown): void {
    this.sent.push(message as WorkerRequest);
  }
  terminate(): void {
    this.terminated = true;
  }
  respond(response: WorkerResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<WorkerResponse>);
  }
  crash(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }
  trap(during: TrappedDuring): void {
    this.respond({ type: "wasm-trapped", during });
  }
  last<T extends WorkerRequest["type"]>(type: T): Extract<WorkerRequest, { type: T }> {
    const found = this.sent.filter((r) => r.type === type).pop();
    if (!found) throw new Error(`no ${type} was sent`);
    return found as Extract<WorkerRequest, { type: T }>;
  }
  answerOpen(): void {
    const { id, cloudId } = this.last("open");
    this.respond({
      type: "open-result",
      id,
      ok: true,
      info: { point_count: 1, min: [0, 0, 0], max: [1, 1, 1], scale: [1, 1, 1], offset: [0, 0, 0], has_color: false, crs: { name: "", kind: "none" } },
      nodes: [],
      bytesRead: 0,
      generation: cloudId,
    });
  }
  answerReadNode(): void {
    this.respond({ type: "readNode-result", id: this.last("readNode").id, ok: true, buffer: new ArrayBuffer(4), bytesRead: 0 });
  }
}

let workers: FakeWorker[];
let source: WebSource;
const newest = () => workers[workers.length - 1];
const display = () => workers[0];
const processing = () => workers[1];

beforeEach(() => {
  vi.stubGlobal("navigator", { storage: {} });
  workers = [];
  source = new WebSource(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
});

const newFile = () => source.registerFile(new File([], "a.copc.laz"));

async function openCloud(): Promise<number> {
  const opened = source.open(newFile());
  display().answerOpen();
  return (await opened).cloudId;
}

async function startThinning(): Promise<{ result: Promise<unknown> }> {
  const thinStarts = () => workers.flatMap((w) => w.sent).filter((r) => r.type === "thinStart").length;
  const startsBefore = thinStarts();
  const result = source.thinCopc(newFile(), THIN);
  result.catch(() => {});
  await vi.waitFor(() => expect(thinStarts()).toBe(startsBefore + 1));
  return { result };
}

describe("WebSource when the worker crashes", () => {
  it("rejects a waiting open with the reason", async () => {
    const opened = source.open(newFile());
    newest().crash("script failed");
    await expect(opened).rejects.toThrow("script failed");
  });

  it("ends a waiting conversion as failed, not cancelled", async () => {
    const started = await source.startConversion(new File([], "a.las"), false, () => {});
    if (started.kind !== "converting") throw new Error(`unexpected start: ${started.kind}`);
    newest().crash("script failed");
    expect(await started.end).toMatchObject({ kind: "failed", cancelled: false, message: expect.stringContaining("script failed") });
  });

  it("rejects a waiting tool, raster export, and section line", async () => {
    const cloudId = await openCloud();
    const { result: thinned } = await startThinning();
    const raster = source.exportRasterGeoTiff(newFile(), {} as never);
    const line = source.computeSectionLine(cloudId, {} as never, {} as never);
    newest().crash("script failed");
    for (const waiting of [thinned, raster, line]) await expect(waiting).rejects.toThrow("script failed");
  });

  it("starts a new worker only when the next request comes, and opens the same clouds under the same ids first", async () => {
    const first = await openCloud();
    const second = await openCloud();
    await closeCloud(first);
    newest().crash("script failed");
    expect(workers).toHaveLength(1);
    expect(workers[0].terminated).toBe(true);

    const node = source.readNode(second, "0-0-0-0");
    expect(workers).toHaveLength(2);
    expect(newest().sent.map((r) => r.type)).toEqual(["open", "readNode"]);
    expect(newest().last("open").cloudId).toBe(second);
    newest().answerOpen();
    newest().answerReadNode();
    expect((await node).byteLength).toBe(4);
  });

  it("says why when a cloud cannot be opened again", async () => {
    const cloudId = await openCloud();
    newest().crash("script failed");
    source.readNode(cloudId, "0-0-0-0").catch(() => {});
    newest().respond({ type: "error", id: newest().last("open").id, ok: false, message: "file is gone" });
    await expect(source.readNode(cloudId, "0-0-0-0")).rejects.toThrow("file is gone");
  });
});

async function closeCloud(cloudId: number): Promise<void> {
  const closed = source.close(cloudId);
  display().respond({ type: "close-result", id: display().last("close").id, ok: true });
  await closed;
}

describe("WebSource after a wasm trap", () => {
  it("keeps the processing worker after a conversion trapped, so the preview stays readable", async () => {
    let preview: ConversionPreview | null = null;
    const started = await source.startConversion(new File([], "a.las"), false, () => {}, { pointCap: 10, onPreview: (p) => (preview = p) });
    if (started.kind !== "converting") throw new Error(`unexpected start: ${started.kind}`);
    const { id } = processing().last("convertStart");
    processing().respond({ type: "convert-preview", id, preview: previewWithoutNodes(id) });
    processing().trap("job");
    processing().respond({ type: "convert-failed", id, message: "out of memory", cancelled: false });
    await started.end;
    void preview!.readNode("cell-0-0@g1").catch(() => {});
    expect(workers).toHaveLength(2);
    expect(processing().last("previewReadNode").conversionId).toBe(id);
  });

  it("keeps the preview of a trapped conversion readable when a section of another layer is shown", async () => {
    const cloudId = await openCloud();
    const started = await source.startConversion(new File([], "a.las"), false, () => {}, { pointCap: 10, onPreview: () => {} });
    if (started.kind !== "converting") throw new Error(`unexpected start: ${started.kind}`);
    const { id } = processing().last("convertStart");
    processing().trap("job");
    processing().respond({ type: "convert-failed", id, message: "out of memory", cancelled: false });
    await started.end;
    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    expect(processing().terminated).toBe(false);
  });

  it("opens the cloud and computes its section line in the same new worker after a job trapped", async () => {
    const cloudId = await openCloud();
    const { result } = await startThinning();
    processing().respond({ type: "tool-failed", id: processing().last("thinStart").id, message: "out of memory", cancelled: false });
    await expect(result).rejects.toThrow("out of memory");
    processing().trap("job");
    source.computeSectionLine(cloudId, {} as never, {} as never).catch(() => {});
    expect(workers).toHaveLength(3);
    expect(newest().sent.map((r) => r.type)).toEqual(["open", "sectionLineStart"]);
  });

  it("ends a request that was waiting for the processing worker when a section line replaces that worker", async () => {
    const cloudId = await openCloud();
    const preview = source.openRasterPreview(newFile());
    processing().trap("job");
    source.computeSectionLine(cloudId, {} as never, {} as never).catch(() => {});
    await expect(preview).rejects.toThrow("Worker を作り直したため中断しました");
  });

  it("starts the next job in a new processing worker and leaves the node reads of the display worker alone", async () => {
    const cloudId = await openCloud();
    const { result } = await startThinning();
    processing().respond({ type: "tool-failed", id: processing().last("thinStart").id, message: "out of memory", cancelled: false });
    await expect(result).rejects.toThrow("out of memory");
    processing().trap("job");
    const node = source.readNode(cloudId, "0-0-0-0");
    await startThinning();
    expect(workers).toHaveLength(3);
    expect(processing().terminated).toBe(true);
    expect(newest().sent.map((r) => r.type)).toEqual(["thinStart"]);
    display().answerReadNode();
    expect((await node).byteLength).toBe(4);
  });

  it("asks an interrupted node read again when the display worker is replaced", async () => {
    const cloudId = await openCloud();
    const interrupted = source.readNode(cloudId, "0-0-0-0");
    interrupted.catch(() => {});
    display().trap("read");
    source.readNode(cloudId, "1-0-0-0").catch(() => {});
    expect(newest().sent.map((r) => r.type)).toEqual(["open", "readNode"]);
    await expect(interrupted).rejects.toBeInstanceOf(StaleNodeRequestError);
  });

  it("does not keep replacing the display worker for a cloud that traps whenever it is opened again", async () => {
    const readable = await openCloud();
    const broken = await openCloud();
    display().crash("script failed");
    source.readNode(readable, "0-0-0-0").catch(() => {});
    const [, reopenOfBroken] = newest().sent.filter((r) => r.type === "open");
    newest().respond({ type: "error", id: reopenOfBroken.id, ok: false, message: "out of memory" });
    newest().trap("read");

    for (let i = 0; i < 3; i++) source.readNode(readable, "0-0-0-0").catch(() => {});
    expect(workers).toHaveLength(3);
    expect(newest().sent.map((r) => r.type)).toEqual(["open", "readNode", "readNode", "readNode"]);
    await expect(source.readNode(broken, "0-0-0-0")).rejects.toThrow("out of memory");
  });

  it("replaces a trapped display worker while a job runs, without stopping the job", async () => {
    const cloudId = await openCloud();
    await startThinning();
    display().trap("read");
    source.readNode(cloudId, "0-0-0-0").catch(() => {});
    expect(workers).toHaveLength(3);
    expect(display().terminated).toBe(true);
    expect(processing().terminated).toBe(false);
  });

  it("does not replace the processing worker while its job runs, not even when the job is cancelled", async () => {
    const cloudId = await openCloud();
    await startThinning();
    processing().trap("read");
    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    source.cancelConversion();
    expect(workers).toHaveLength(2);
    expect(processing().last("convertCancel").id).toBe(processing().last("thinStart").id);
  });
});

describe("WebSource with a display worker and a processing worker", () => {
  it("starts the processing worker only for the first job and reads nodes from the display worker during it", async () => {
    const cloudId = await openCloud();
    expect(workers).toHaveLength(1);
    await startThinning();
    const node = source.readNode(cloudId, "0-0-0-0");
    display().answerReadNode();
    expect((await node).byteLength).toBe(4);
    expect(processing().sent.map((r) => r.type)).toEqual(["thinStart"]);
  });

  it("answers the map tiles from the display worker, so the map moves during a job", async () => {
    await startThinning();
    source.mapTilesCovering({} as never).catch(() => {});
    expect(display().sent.map((r) => r.type)).toEqual(["mapTiles"]);
  });

  it("opens a cloud in the processing worker once for its sections and closes it in both workers", async () => {
    const cloudId = await openCloud();
    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    source.computeSectionLine(cloudId, {} as never, {} as never).catch(() => {});
    expect(processing().sent.map((r) => r.type)).toEqual(["open", "sectionProfile", "sectionLineStart"]);
    expect(processing().last("open").cloudId).toBe(cloudId);

    const closed = source.close(cloudId);
    for (const worker of [display(), processing()]) {
      expect(worker.last("close").cloudId).toBe(cloudId);
      worker.respond({ type: "close-result", id: worker.last("close").id, ok: true });
    }
    await closed;
  });

  it("does not open a closed cloud again in a new processing worker, even when it was closed while opening", async () => {
    const cloudId = await openCloud();
    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    source.close(cloudId).catch(() => {});
    processing().answerOpen();
    processing().crash("script failed");
    await startThinning();
    expect(newest().sent.map((r) => r.type)).toEqual(["thinStart"]);
  });

  it("refuses a section of a closed cloud", async () => {
    const cloudId = await openCloud();
    await closeCloud(cloudId);
    await expect(source.readSectionProfile(cloudId, {} as never, 1)).rejects.toThrow("閉じられています");
  });

  it("gives the reason when the processing worker cannot open the cloud, and opens it again for the next section", async () => {
    const cloudId = await openCloud();
    const section = source.readSectionProfile(cloudId, {} as never, 1);
    processing().respond({ type: "error", id: processing().last("open").id, ok: false, message: "file is gone" });
    processing().respond({ type: "error", id: processing().last("sectionProfile").id, ok: false, message: "layer is closed" });
    await expect(section).rejects.toThrow("file is gone");
    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    expect(processing().sent.filter((r) => r.type === "open")).toHaveLength(2);
  });

  it("gives the reason when the cloud of a section line cannot be opened", async () => {
    const cloudId = await openCloud();
    const line = source.computeSectionLine(cloudId, {} as never, {} as never);
    processing().respond({ type: "error", id: processing().last("open").id, ok: false, message: "file is gone" });
    processing().respond({ type: "section-line-failed", id: processing().last("sectionLineStart").id, message: "layer is closed", cancelled: false });
    await expect(line).rejects.toThrow("file is gone");
  });

  it("opens the cloud once more for the next section after it could not be opened again", async () => {
    const cloudId = await openCloud();
    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    processing().answerOpen();
    processing().crash("script failed");
    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    newest().respond({ type: "error", id: newest().last("open").id, ok: false, message: "file is gone" });

    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    newest().answerOpen();
    source.readSectionProfile(cloudId, {} as never, 1).catch(() => {});
    expect(newest().sent.map((r) => r.type)).toEqual(["open", "sectionProfile", "open", "sectionProfile", "sectionProfile"]);
  });

  it("has nothing to cancel after a conversion failed", async () => {
    const started = await source.startConversion(new File([], "a.las"), false, () => {});
    if (started.kind !== "converting") throw new Error(`unexpected start: ${started.kind}`);
    processing().respond({ type: "convert-failed", id: processing().last("convertStart").id, message: "bad file", cancelled: false });
    await started.end;
    source.cancelConversion();
    expect(processing().sent.map((r) => r.type)).toEqual(["convertStart"]);
  });

  it("does not fail a job when the display worker crashes, nor a node read when the processing worker crashes", async () => {
    const cloudId = await openCloud();
    const { result: thinned } = await startThinning();
    let thinningEnded = false;
    thinned.catch(() => (thinningEnded = true));
    const lostRead = source.readNode(cloudId, "0-0-0-0");
    display().crash("display failed");
    await expect(lostRead).rejects.toThrow("display failed");
    expect(thinningEnded).toBe(false);

    const node = source.readNode(cloudId, "0-0-0-0");
    processing().crash("processing failed");
    await expect(thinned).rejects.toThrow("processing failed");
    newest().answerOpen();
    newest().answerReadNode();
    expect((await node).byteLength).toBe(4);
  });

  it("ends a job when the worker answers it with a plain error, as when its wasm cannot be loaded", async () => {
    const { result: thinned } = await startThinning();
    processing().respond({ type: "error", id: processing().last("thinStart").id, ok: false, message: "wasm failed" });
    await expect(thinned).rejects.toThrow("wasm failed");
    const started = await source.startConversion(new File([], "a.las"), false, () => {});
    if (started.kind !== "converting") throw new Error(`unexpected start: ${started.kind}`);
    processing().respond({ type: "error", id: processing().last("convertStart").id, ok: false, message: "wasm failed" });
    expect(await started.end).toMatchObject({ kind: "failed", cancelled: false, message: "wasm failed" });
  });
});
