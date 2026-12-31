import { beforeEach, describe, expect, it, vi } from "vitest";

const opfsMock = vi.hoisted(() => ({
  findCachedOutput: vi.fn(),
  findCachedMultiOutput: vi.fn(),
  isOpfsAvailable: vi.fn(),
  ensurePersistentStorage: vi.fn(),
  estimateQuota: vi.fn(),
  getOpfsUsageBreakdown: vi.fn(),
  isPersisted: vi.fn(),
  getConvertedFile: vi.fn(),
}));
const headerMock = vi.hoisted(() => ({ isCopcFile: vi.fn() }));

vi.mock("./opfs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./opfs")>()),
  ...opfsMock,
}));
vi.mock("./copc-header", () => headerMock);
vi.mock("./point-count-estimate", () => ({
  estimatePointCountForLasFile: vi.fn(async () => 1000),
  estimatePointCountForPcdFile: vi.fn(async () => 1000),
  estimatePointCountForPlyFile: vi.fn(async () => 1000),
  estimatePointCountForE57File: vi.fn(async () => 1000),
}));

import type { WorkerLike } from "./recovering-worker";
import { WebSource } from "./web";
import { webPreviewRequestOf } from "./web-conversion";
import type { ConversionPreview } from "../api/DataSource";
import { StaleNodeRequestError } from "../api/stale-node-error";
import { DEFAULT_MAX_POINTS_PER_NODE, type ConvertDoneResponse, type WorkerRequest, type WorkerResponse } from "./web-protocol";
import type { ConversionStageBreakdownDto } from "../api/conversion-dto";

class FakeWorker implements WorkerLike {
  readonly sent: WorkerRequest[] = [];
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  postMessage(message: unknown): void {
    this.sent.push(message as WorkerRequest);
  }
  respond(response: WorkerResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<WorkerResponse>);
  }
}

const stageTimingsDto: ConversionStageBreakdownDto = {
  source_read_and_decode_secs: 1,
  spill_write_secs: 1,
  lod_index_build_secs: 1,
  node_compression_secs: 1,
  header_and_hierarchy_write_secs: 1,
  total_secs: 5,
  opfs_io_secs: null,
  opfs_read_at_calls: null,
  opfs_cache_hits: null,
  opfs_cache_misses: null,
  opfs_bytes_read_from_opfs: null,
  opfs_read_secs: null,
  opfs_seq_read_calls: null,
  opfs_seq_read_secs: null,
  point_count: 10,
  file_size_bytes: 4,
  input_file_count: 1,
};

function doneResponse(id: number, extra: Partial<ConvertDoneResponse> = {}): WorkerResponse {
  return {
    type: "convert-done",
    id,
    outputName: "hash.copc.laz",
    suggestedFileName: "a.copc.laz",
    pointCount: 10,
    stageTimings: stageTimingsDto,
    ...extra,
  };
}

async function waitForRequest(worker: FakeWorker): Promise<number> {
  await vi.waitFor(() => expect(worker.sent).toHaveLength(1));
  return worker.sent[0].id;
}

const options = { tempDir: null, isMobile: false };

function makeSource(): { source: WebSource; worker: FakeWorker } {
  const worker = new FakeWorker();
  return { source: new WebSource(() => worker), worker };
}

beforeEach(() => {
  vi.resetAllMocks();
  headerMock.isCopcFile.mockResolvedValue(false);
  opfsMock.findCachedOutput.mockResolvedValue(null);
  opfsMock.findCachedMultiOutput.mockResolvedValue(null);
  opfsMock.isOpfsAvailable.mockResolvedValue(true);
  opfsMock.ensurePersistentStorage.mockResolvedValue({ kind: "already" });
  opfsMock.estimateQuota.mockResolvedValue({ quota: 1024 ** 4, usage: 0 });
  opfsMock.getOpfsUsageBreakdown.mockResolvedValue({ cachedConversionsTotalBytes: 0, staleScratchTotalBytes: 0 });
  opfsMock.isPersisted.mockResolvedValue(true);
  URL.createObjectURL = vi.fn(() => "blob:test");
});

describe("WebSource.prepareToOpen", () => {
  it("a string item is rejected (the Web build opens Files only)", async () => {
    const { source } = makeSource();
    await expect(source.prepareToOpen(["file:3"], options)).rejects.toThrow();
  });

  it("a COPC file is registered and ready without converting", async () => {
    headerMock.isCopcFile.mockResolvedValue(true);
    const { source, worker } = makeSource();
    const outcome = await source.prepareToOpen([new File([new Uint8Array(4)], "a.copc.laz")], options);
    expect(outcome).toEqual({ kind: "ready", path: "file:0", conversion: null });
    expect(worker.sent).toHaveLength(0);
  });

  it("a cached conversion is ready, with no conversion result", async () => {
    opfsMock.findCachedOutput.mockResolvedValue(new File([new Uint8Array(4)], "out.copc.laz"));
    const { source, worker } = makeSource();
    const outcome = await source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], options);
    expect(outcome).toEqual({ kind: "ready", path: "file:0", conversion: null });
    expect(worker.sent).toHaveLength(0);
  });

  it("a raw LAS waits for the Worker and resolves with the conversion result", async () => {
    opfsMock.getConvertedFile.mockResolvedValue(new File([new Uint8Array(4)], "hash.copc.laz"));
    const { source, worker } = makeSource();
    const onConverting = vi.fn();
    const promise = source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], { ...options, onConverting });
    const id = await waitForRequest(worker);
    expect(worker.sent.map((r) => r.type)).toEqual(["convertStart"]);
    expect(onConverting).toHaveBeenCalledTimes(1);

    worker.respond(doneResponse(id));
    const outcome = await promise;
    expect(outcome.kind).toBe("ready");
    if (outcome.kind !== "ready" || !outcome.conversion) throw new Error("expected a conversion result");
    expect(outcome.path).toBe("file:0");
    expect(outcome.conversion).toMatchObject({
      outputName: "a.copc.laz",
      platform: "web",
      sourceFormat: "las",
      warnings: [],
      download: { url: "blob:test", fileName: "a.copc.laz" },
    });
    expect(outcome.conversion.stageTimings.totalSecs).toBe(5);
  });

  it("the warnings of the done message come back in the conversion result", async () => {
    opfsMock.getConvertedFile.mockResolvedValue(new File([new Uint8Array(4)], "hash.copc.laz"));
    const { source, worker } = makeSource();
    const promise = source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], options);
    const id = await waitForRequest(worker);
    worker.respond(doneResponse(id, { warnings: ["CRS が無いファイルを通しました"] }));
    const outcome = await promise;
    if (outcome.kind !== "ready" || !outcome.conversion) throw new Error("expected a conversion result");
    expect(outcome.conversion.warnings).toEqual(["CRS が無いファイルを通しました"]);
  });

  it("progress messages go to onProgress", async () => {
    opfsMock.getConvertedFile.mockResolvedValue(new File([new Uint8Array(4)], "hash.copc.laz"));
    const { source, worker } = makeSource();
    const onProgress = vi.fn();
    const promise = source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], { ...options, onProgress });
    const id = await waitForRequest(worker);
    worker.respond({
      type: "convert-progress",
      id,
      progress: { phase: "reading", points_read: 5, total_points: 10, elapsed_secs: 1 },
    });
    expect(onProgress).toHaveBeenCalledWith({ phase: "reading", pointsRead: 5, totalPoints: 10, elapsedSecs: 1 });
    worker.respond(doneResponse(id));
    await promise;
  });

  it("a failed conversion resolves as failed with the prefixed log text", async () => {
    const { source, worker } = makeSource();
    const promise = source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], options);
    const id = await waitForRequest(worker);
    worker.respond({ type: "convert-failed", id, message: "boom", cancelled: false });
    expect(await promise).toEqual({ kind: "failed", summary: "boom", details: "変換に失敗しました: boom" });
  });

  it("a cancelled conversion resolves as cancelled, and cancelConversion sends the cancel message", async () => {
    const { source, worker } = makeSource();
    const promise = source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], options);
    const id = await waitForRequest(worker);
    source.cancelConversion();
    expect(worker.sent.map((r) => r.type)).toEqual(["convertStart", "convertCancel"]);
    worker.respond({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
    expect(await promise).toEqual({ kind: "cancelled" });
  });

  it("cancelConversion does nothing when no conversion is running", () => {
    const { source, worker } = makeSource();
    source.cancelConversion();
    expect(worker.sent).toHaveLength(0);
  });

  it("an output that cannot be read back from OPFS resolves as failed", async () => {
    opfsMock.getConvertedFile.mockResolvedValue(null);
    const { source, worker } = makeSource();
    const promise = source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], options);
    const id = await waitForRequest(worker);
    worker.respond(doneResponse(id));
    const text = "変換結果をOPFSから読み出せませんでした";
    expect(await promise).toEqual({ kind: "failed", summary: text, details: text });
  });

  it("a PLY starts the point-file conversion route", async () => {
    opfsMock.getConvertedFile.mockResolvedValue(new File([new Uint8Array(4)], "hash.copc.laz"));
    const { source, worker } = makeSource();
    const promise = source.prepareToOpen([new File([new Uint8Array(4)], "a.ply")], options);
    const id = await waitForRequest(worker);
    expect(worker.sent.map((r) => r.type)).toEqual(["pointFileConvertStart"]);
    worker.respond(doneResponse(id));
    const outcome = await promise;
    if (outcome.kind !== "ready" || !outcome.conversion) throw new Error("expected a conversion result");
    expect(outcome.conversion.sourceFormat).toBe("ply");
  });

  it("OPFS unavailable fails with the single-file text", async () => {
    opfsMock.isOpfsAvailable.mockResolvedValue(false);
    const { source } = makeSource();
    const outcome = await source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], options);
    const text =
      "お使いのブラウザはOPFS(File System Access API)に対応していないため、Web版では変換できません。デスクトップ版でCOPC(.copc.laz)に変換してから開いてください。";
    expect(outcome).toEqual({ kind: "failed", summary: text, details: text });
  });

  it("insufficient space fails with the short summary and the long details", async () => {
    opfsMock.estimateQuota.mockResolvedValue({ quota: 1, usage: 0 });
    const { source, worker } = makeSource();
    const outcome = await source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], options);
    expect(outcome.kind).toBe("failed");
    if (outcome.kind !== "failed") return;
    expect(outcome.summary).toBe("空き容量が足りません");
    expect(outcome.details.length).toBeGreaterThan(outcome.summary.length);
    expect(worker.sent).toHaveLength(0);
  });

  it("several files take the merge route", async () => {
    const { source, worker } = makeSource();
    const files = [new File([new Uint8Array(4)], "a.las"), new File([new Uint8Array(4)], "b.las")];
    opfsMock.getConvertedFile.mockResolvedValue(new File([new Uint8Array(4)], "hash.copc.laz"));
    const promise = source.prepareToOpen(files, options);
    const id = await waitForRequest(worker);
    expect(worker.sent.map((r) => r.type)).toEqual(["convertMultiStart"]);
    expect(opfsMock.findCachedMultiOutput).toHaveBeenCalledTimes(1);
    worker.respond(doneResponse(id, { stageTimings: { ...stageTimingsDto, input_file_count: 2 } }));
    const outcome = await promise;
    if (outcome.kind !== "ready" || !outcome.conversion) throw new Error("expected a conversion result");
    expect(outcome.conversion.sourceFormat).toBe("las/laz(複数ファイル)");
  });

  it("several files with a PLY take the point merge route, sorted by name, one format each", async () => {
    const { source, worker } = makeSource();
    const files = [
      new File([new Uint8Array(4)], "c.ply"),
      new File([new Uint8Array(4)], "a.las"),
      new File([new Uint8Array(4)], "b.pcd"),
    ];
    opfsMock.getConvertedFile.mockResolvedValue(new File([new Uint8Array(4)], "hash.copc.laz"));
    const promise = source.prepareToOpen(files, options);
    const id = await waitForRequest(worker);
    expect(worker.sent.map((r) => r.type)).toEqual(["pointFileConvertStart"]);
    const request = worker.sent[0];
    if (request.type !== "pointFileConvertStart") throw new Error("unexpected request");
    expect(request.files.map((f) => f.name)).toEqual(["a.las", "b.pcd", "c.ply"]);
    expect(request.formats).toEqual(["lasLaz", "pcd", "ply"]);
    expect(opfsMock.findCachedMultiOutput).toHaveBeenCalledTimes(1);
    expect(opfsMock.findCachedOutput).not.toHaveBeenCalled();
    worker.respond(
      doneResponse(id, {
        warnings: ["w"],
        stageTimings: { ...stageTimingsDto, input_file_count: 3 },
      }),
    );
    const outcome = await promise;
    if (outcome.kind !== "ready" || !outcome.conversion) throw new Error("expected a conversion result");
    expect(outcome.conversion.sourceFormat).toBe("複数ファイル(形式混在)");
    expect(outcome.conversion.warnings).toEqual(["w"]);
  });

  it("several LAS/LAZ files still take the LAS merge route (attributes are kept)", async () => {
    const { source, worker } = makeSource();
    const files = [new File([new Uint8Array(4)], "a.las"), new File([new Uint8Array(4)], "b.laz")];
    const promise = source.prepareToOpen(files, options);
    await waitForRequest(worker);
    expect(worker.sent.map((r) => r.type)).toEqual(["convertMultiStart"]);
    worker.respond({ type: "convert-failed", id: worker.sent[0].id, message: "stop", cancelled: true });
    await promise;
  });

  it("a cached point merge is ready without converting", async () => {
    opfsMock.findCachedMultiOutput.mockResolvedValue(new File([new Uint8Array(4)], "out.copc.laz"));
    const { source, worker } = makeSource();
    const files = [new File([new Uint8Array(4)], "a.las"), new File([new Uint8Array(4)], "b.ply")];
    const outcome = await source.prepareToOpen(files, options);
    expect(outcome).toEqual({ kind: "ready", path: "file:0", conversion: null });
    expect(worker.sent).toHaveLength(0);
  });

  it("a point merge with OPFS unavailable fails with the multi-file text", async () => {
    opfsMock.isOpfsAvailable.mockResolvedValue(false);
    const { source } = makeSource();
    const files = [new File([new Uint8Array(4)], "a.las"), new File([new Uint8Array(4)], "b.ply")];
    const outcome = await source.prepareToOpen(files, options);
    expect(outcome.kind).toBe("failed");
    if (outcome.kind !== "failed") return;
    expect(outcome.details).toContain("デスクトップ版でまとめてCOPC");
  });

  it("a point merge with too little space fails before starting the Worker", async () => {
    opfsMock.estimateQuota.mockResolvedValue({ quota: 1, usage: 0 });
    const { source, worker } = makeSource();
    const files = [new File([new Uint8Array(4)], "a.las"), new File([new Uint8Array(4)], "b.e57")];
    const outcome = await source.prepareToOpen(files, options);
    expect(outcome.kind).toBe("failed");
    expect(worker.sent).toHaveLength(0);
  });

  it("several files with OPFS unavailable fail with the multi-file text", async () => {
    opfsMock.isOpfsAvailable.mockResolvedValue(false);
    const { source } = makeSource();
    const files = [new File([new Uint8Array(4)], "a.las"), new File([new Uint8Array(4)], "b.las")];
    const outcome = await source.prepareToOpen(files, options);
    expect(outcome.kind).toBe("failed");
    if (outcome.kind !== "failed") return;
    expect(outcome.details).toContain("デスクトップ版でまとめてCOPC");
  });
});

function previewResponse(conversionId: number, key: string): WorkerResponse {
  return {
    type: "convert-preview",
    id: conversionId,
    preview: {
      conversion_id: conversionId,
      total_points: 2_000_000,
      has_color: true,
      bounds_min: [0, 0, 0],
      bounds_max: [10, 10, 1],
      nodes: [{ key, position_key: "cell-0-0", point_count: 5, bounds_min: [0, 0, 0], bounds_max: [1, 1, 1] }],
      replacements: [{ old_key: "cell-0-0@g1", new_key: key }],
    },
  };
}

describe("WebSource.prepareToOpen: what each conversion asks the Worker for", () => {
  const las = new File([new Uint8Array(4)], "a.las");
  const laz = new File([new Uint8Array(4)], "b.laz");
  const e57 = new File([new Uint8Array(4)], "c.e57");
  const common = { maxPointsPerNode: DEFAULT_MAX_POINTS_PER_NODE, isMobile: true };

  it.each([
    [[las], { type: "convertStart", file: las, previewPointCap: null, ...common }],
    [[las, laz], { type: "convertMultiStart", files: [las, laz], ...common }],
    [[e57], { type: "pointFileConvertStart", files: [e57], formats: ["e57"], ...common }],
  ])("case %#", async (files, request) => {
    const { source, worker } = makeSource();
    void source.prepareToOpen(files, { ...options, isMobile: true });
    await vi.waitFor(() => expect(worker.sent).toHaveLength(1));
    expect(worker.sent[0]).toEqual({ id: worker.sent[0].id, ...request });
  });
});

describe("WebSource.prepareToOpen: the preview of a single LAS/LAZ (PF-1d AC-4)", () => {
  it("asks the worker for a preview with the cap, and hands each preview to onPreview with the conversion's id", async () => {
    opfsMock.getConvertedFile.mockResolvedValue(new File([new Uint8Array(4)], "hash.copc.laz"));
    const { source, worker } = makeSource();
    const onPreview = vi.fn<(preview: ConversionPreview) => void>();
    const promise = source.prepareToOpen([new File([new Uint8Array(4)], "a.laz")], { ...options, onPreview, previewPointCap: 838_860 });
    const id = await waitForRequest(worker);
    const start = worker.sent[0];
    if (start.type !== "convertStart") throw new Error(start.type);
    expect(start.previewPointCap).toBe(838_860);

    worker.respond(previewResponse(id, "cell-0-0@g2"));
    worker.respond(previewResponse(id + 100, "cell-0-0@g9"));
    expect(onPreview).toHaveBeenCalledTimes(1);
    const preview = onPreview.mock.calls[0][0];
    expect(preview).toMatchObject({
      conversionId: id,
      totalPoints: 2_000_000,
      hasColor: true,
      nodes: [{ key: "cell-0-0@g2", positionKey: "cell-0-0", pointCount: 5 }],
      replacements: [{ oldKey: "cell-0-0@g1", newKey: "cell-0-0@g2" }],
    });

    worker.respond(doneResponse(id));
    expect((await promise).kind).toBe("ready");
  });

  it("asks for no preview when nobody listens, or no cap was given", async () => {
    for (const extra of [{ previewPointCap: 4_000_000 }, { onPreview: () => {} }]) {
      const { source, worker } = makeSource();
      void source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], { ...options, ...extra });
      await waitForRequest(worker);
      const start = worker.sent[0];
      if (start.type !== "convertStart") throw new Error(start.type);
      expect(start.previewPointCap).toBeNull();
    }
  });

  it("reads a preview node and discards the preview through the worker, by the conversion's id", async () => {
    const { source, worker } = makeSource();
    const onPreview = vi.fn<(preview: ConversionPreview) => void>();
    void source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], { ...options, onPreview, previewPointCap: 4_000_000 });
    const id = await waitForRequest(worker);
    worker.respond(previewResponse(id, "cell-0-0@g2"));
    const preview = onPreview.mock.calls[0][0];

    const read = preview.readNode("cell-0-0@g2");
    const readRequest = worker.sent[1];
    expect(readRequest).toMatchObject({ type: "previewReadNode", conversionId: id, key: "cell-0-0@g2" });
    const buffer = new Uint8Array([1, 2, 3]).buffer;
    worker.respond({ type: "preview-node", id: readRequest.id, buffer });
    expect(await read).toBe(buffer);

    const stale = preview.readNode("cell-0-0@g1");
    worker.respond({ type: "readNode-stale", id: worker.sent[2].id });
    await expect(stale).rejects.toBeInstanceOf(StaleNodeRequestError);

    const discarded = preview.discard();
    expect(worker.sent[3]).toMatchObject({ type: "previewDiscard", conversionId: id });
    worker.respond({ type: "preview-discarded", id: worker.sent[3].id });
    await expect(discarded).resolves.toBeUndefined();
  });

  it("does not ask for a preview of several files or of PLY/PCD/E57", async () => {
    const onPreview = vi.fn();
    for (const files of [[new File([new Uint8Array(4)], "a.las"), new File([new Uint8Array(4)], "b.las")], [new File([new Uint8Array(4)], "a.ply")]]) {
      const { source, worker } = makeSource();
      void source.prepareToOpen(files, { ...options, onPreview, previewPointCap: 4_000_000 });
      await waitForRequest(worker);
      expect(worker.sent[0].type).not.toBe("convertStart");
      expect(JSON.stringify(worker.sent[0])).not.toContain("previewPointCap");
    }
  });
});

describe("WebSource: an unexpected answer to a preview request", () => {
  it("rejects the node read and the discard instead of resolving with the wrong message", async () => {
    const { source, worker } = makeSource();
    const onPreview = vi.fn<(preview: ConversionPreview) => void>();
    void source.prepareToOpen([new File([new Uint8Array(4)], "a.las")], { ...options, onPreview, previewPointCap: 4_000_000 });
    const id = await waitForRequest(worker);
    worker.respond(previewResponse(id, "cell-0-0@g2"));
    const preview = onPreview.mock.calls[0][0];
    const read = preview.readNode("cell-0-0@g2");
    worker.respond({ type: "preview-discarded", id: worker.sent[1].id });
    await expect(read).rejects.toThrow("readPreviewNode()に対して予期しない応答: preview-discarded");
    const discarded = preview.discard();
    worker.respond({ type: "readNode-stale", id: worker.sent[2].id });
    await expect(discarded).rejects.toThrow("discardPreview()に対して予期しない応答: readNode-stale");
  });
});

describe("webPreviewRequestOf", () => {
  it("is null unless both a listener and a cap are given", () => {
    const onPreview = () => {};
    expect(webPreviewRequestOf(options)).toBeNull();
    expect(webPreviewRequestOf({ ...options, onPreview })).toBeNull();
    expect(webPreviewRequestOf({ ...options, previewPointCap: 1 })).toBeNull();
    expect(webPreviewRequestOf({ ...options, onPreview, previewPointCap: 0 })).toEqual({ pointCap: 0, onPreview });
  });
});
