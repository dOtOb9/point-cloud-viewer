import { beforeEach, describe, expect, it, vi } from "vitest";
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
  newest().answerOpen();
  return (await opened).cloudId;
}

async function startThinning(): Promise<{ result: Promise<unknown> }> {
  const result = source.thinCopc(newFile(), THIN);
  result.catch(() => {});
  await vi.waitFor(() => newest().last("thinStart"));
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
  newest().respond({ type: "close-result", id: newest().last("close").id, ok: true });
  await closed;
}

describe("WebSource after a wasm trap", () => {
  it("keeps reading from the same worker after a job trapped, so the preview stays readable", async () => {
    const cloudId = await openCloud();
    newest().trap("job");
    const node = source.readNode(cloudId, "0-0-0-0");
    newest().answerReadNode();
    await node;
    expect(workers).toHaveLength(1);
  });

  it("starts the next job in a new worker, and the interrupted node read is asked again", async () => {
    const cloudId = await openCloud();
    newest().trap("job");
    const interrupted = source.readNode(cloudId, "0-0-0-0");
    interrupted.catch(() => {});
    await startThinning();
    expect(workers).toHaveLength(2);
    expect(workers[0].terminated).toBe(true);
    expect(newest().sent.map((r) => r.type)).toEqual(["open", "thinStart"]);
    await expect(interrupted).rejects.toBeInstanceOf(StaleNodeRequestError);
  });

  it("replaces the worker at the next read when a read trapped", async () => {
    const cloudId = await openCloud();
    newest().trap("read");
    source.readNode(cloudId, "0-0-0-0").catch(() => {});
    expect(workers).toHaveLength(2);
  });

  it("does not stop a running job to replace the worker, not even when it is cancelled", async () => {
    const cloudId = await openCloud();
    await startThinning();
    newest().trap("read");
    source.readNode(cloudId, "0-0-0-0").catch(() => {});
    source.cancelConversion();
    expect(workers).toHaveLength(1);
    expect(newest().last("convertCancel").id).toBe(newest().last("thinStart").id);
  });
});
