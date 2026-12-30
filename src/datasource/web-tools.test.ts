import { beforeEach, describe, expect, it, vi } from "vitest";
import { sectionLineRequestFor } from "../app/csf-params";
import { multiDisplayNameFor } from "./opfs";
import type { WorkerLike } from "./recovering-worker";
import type { SectionLineInput } from "./section-profile";
import { WebSource } from "./web";
import type { WorkerRequest, WorkerResponse } from "./web-protocol";
import type { RasterExportRequest } from "./raster";

const download = vi.hoisted(() => ({ startDownload: vi.fn() }));
vi.mock("./download", () => download);

const dialog = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);

vi.mock("./opfs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./opfs")>()),
  isOpfsAvailable: async () => true,
  ensurePersistentStorage: async () => "granted",
  estimateQuota: async () => ({ quota: 1e12, usage: 0 }),
}));
vi.mock("./point-count-estimate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./point-count-estimate")>()),
  estimatePointCountForLasFile: async () => null,
}));

beforeEach(() => vi.clearAllMocks());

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

function makeSource(): { source: WebSource; worker: FakeWorker } {
  const worker = new FakeWorker();
  return { source: new WebSource(() => worker), worker };
}

const REQUEST = { cellSize: 1, value: "zMean", groundOnly: false, tiff: "colored", range: null } as unknown as RasterExportRequest;

describe("WebSource.tools.cancel", () => {
  it("sends the Worker's cancel for the running tool", async () => {
    const { source, worker } = makeSource();
    void source.tools.mergeCopcs([source.registerFile(new File([], "a.copc.laz")), source.registerFile(new File([], "b.copc.laz"))], {});
    await vi.waitFor(() => expect(worker.sent).toHaveLength(1));
    source.tools.cancel();
    expect(worker.sent[1]).toEqual({ type: "convertCancel", id: worker.sent[0].id });
  });

  it("sends nothing when no tool is running", () => {
    const { source, worker } = makeSource();
    source.tools.cancel();
    expect(worker.sent).toEqual([]);
  });
});

describe("WebSource.tools.saveDtmFile", () => {
  it("starts the download of the file made in the browser", async () => {
    const { source } = makeSource();
    await source.tools.saveDtmFile({ fileName: "地形-dtm.tif", path: null, downloadUrl: "blob:dtm" }, "geotiff");
    expect(download.startDownload).toHaveBeenCalledWith("blob:dtm", "地形-dtm.tif");
  });
});

describe("WebSource GeoTIFF export", () => {
  it("chooses the download without asking", async () => {
    const { source } = makeSource();
    expect(await source.tools.chooseGeoTiffDestination("地形-raster.tif")).toEqual({ kind: "download" });
    expect(dialog.save).not.toHaveBeenCalled();
  });

  it("starts the download only after the export has finished", async () => {
    const { source, worker } = makeSource();
    const onProgress = vi.fn();
    const file = new File([], "a.copc.laz");
    const path = source.registerFile(file);
    const running = source.tools.exportRasterGeoTiff(path, REQUEST, { kind: "download" }, { onProgress });
    const { id } = worker.sent[0];
    expect(worker.sent[0]).toEqual({ type: "rasterStart", id, file, options: REQUEST });
    worker.respond({ type: "tool-progress", id, pointsRead: 1, totalPoints: 2 });
    expect(onProgress).toHaveBeenCalledWith({ pointsRead: 1, totalPoints: 2 });
    await Promise.resolve();
    expect(download.startDownload).not.toHaveBeenCalled();
    worker.respond({ type: "raster-done", id, width: 1, height: 1, warnings: [], geotiff: new Uint8Array([1]) });
    const result = await running;
    expect(download.startDownload).toHaveBeenCalledWith(result.download?.url, "a-raster.tif");
    expect(dialog.save).not.toHaveBeenCalled();
  });
});

describe("WebSource.tools sends each tool to the Worker with its file and arguments", () => {
  const ARGUMENT = { some: "argument" } as never;
  it.each([
    ["extractToCopc", "extractStart", "抽出: a.copc.laz"],
    ["thinCopc", "thinStart", "間引き: a.copc.laz"],
    ["filterCopc", "filterStart", "フィルタ: a.copc.laz"],
    ["dtmCopc", "dtmStart", "DTM: a.copc.laz"],
  ] as const)("%s as %s", async (tool, type, label) => {
    const { source, worker } = makeSource();
    const file = new File([], "a.copc.laz");
    void source.tools[tool](source.registerFile(file), ARGUMENT, {});
    await vi.waitFor(() => expect(worker.sent).toHaveLength(1));
    expect(worker.sent[0]).toMatchObject({ type, file, label });
    expect(JSON.stringify(worker.sent[0])).toContain(JSON.stringify(ARGUMENT));
  });

  it("opens, renders, and closes a raster preview by the same session id", async () => {
    const { source, worker } = makeSource();
    const file = new File([], "a.copc.laz");
    const opened = source.tools.openRasterPreview(source.registerFile(file));
    expect(worker.sent[0]).toMatchObject({ type: "rasterPreviewOpen", file });
    worker.respond({ type: "raster-preview-open-result", id: worker.sent[0].id, info: ARGUMENT } as never);
    const session = await opened;
    source.tools.renderRasterPreview(session.id, ARGUMENT).catch(() => {});
    void source.tools.closeRasterPreview(session.id);
    expect(worker.sent.slice(1)).toMatchObject([
      { type: "rasterPreviewRender", sessionId: session.id, options: ARGUMENT },
      { type: "rasterPreviewClose", sessionId: session.id },
    ]);
  });
});

describe("WebSource.tools sends a section of an open cloud to the Worker", () => {
  const LINE: SectionLineInput = { a: [0, 0, 0], b: [10, 0, 0], up: [0, 0, 1] };

  async function openCloud(source: WebSource, worker: FakeWorker): Promise<{ cloudId: number; file: File }> {
    const file = new File([], "a.copc.laz");
    const opening = source.open(source.registerFile(file));
    worker.respond({
      type: "open-result",
      id: worker.sent[0].id,
      ok: true,
      info: { point_count: 0, min: [0, 0, 0], max: [0, 0, 0], scale: [1, 1, 1], offset: [0, 0, 0], has_color: false, crs: { name: "", kind: "none" } },
      nodes: [],
      bytesRead: 0,
      cloudId: 7,
    });
    return { cloudId: (await opening).cloudId, file };
  }

  it("asks for the points of the section with the line and the cap", async () => {
    const { source, worker } = makeSource();
    const { cloudId, file } = await openCloud(source, worker);
    void source.tools.readSectionProfile(cloudId, LINE, 1234);
    const [open, read] = worker.sent.slice(1);
    expect(open).toEqual({ type: "open", id: open.id, cloudId, file });
    expect(read).toEqual({ type: "sectionProfile", id: read.id, cloudId, line: LINE, cap: 1234 });
  });

  it("asks for the ground line with the line and the request", async () => {
    const { source, worker } = makeSource();
    const { cloudId } = await openCloud(source, worker);
    const request = sectionLineRequestFor("steep", { horizontalToMeter: 1, verticalToMeter: 1 }).request;
    void source.tools.computeSectionLine(cloudId, LINE, request, {});
    const start = worker.sent[2];
    expect(start).toEqual({ type: "sectionLineStart", id: start.id, cloudId, line: LINE, request });
  });
});

describe("WebSource.tools.saveText", () => {
  it("downloads the text without asking, and frees the URL later", async () => {
    vi.useFakeTimers();
    const revoked: string[] = [];
    const made: Blob[] = [];
    vi.stubGlobal("URL", {
      createObjectURL: (blob: Blob) => {
        made.push(blob);
        return "blob:x";
      },
      revokeObjectURL: (url: string) => revoked.push(url),
    });
    try {
      const { source } = makeSource();
      await source.tools.saveText("断面_1-断面線.csv", "s,z,X,Y\r\n", "csv");
      expect(download.startDownload).toHaveBeenCalledWith("blob:x", "断面_1-断面線.csv");
      expect(made[0].type).toBe("text/csv;charset=utf-8");
      expect(dialog.save).not.toHaveBeenCalled();
      expect(revoked).toEqual([]);
      vi.runAllTimers();
      expect(revoked).toEqual(["blob:x"]);

      await source.tools.saveText("断面_1-断面線.dxf", "0\r\nEOF\r\n", "dxf");
      expect(made[1].type).toBe("application/dxf");
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe("WebSource.tools.mergeCopcs", () => {
  async function sentMerge(isMobile: boolean | undefined): Promise<WorkerRequest | undefined> {
    const { source, worker } = makeSource();
    const a = source.registerFile(new File([new Uint8Array(4)], "a.copc.laz"));
    const b = source.registerFile(new File([new Uint8Array(4)], "b.copc.laz"));
    void source.tools.mergeCopcs([a, b], isMobile === undefined ? {} : { isMobile });
    await vi.waitFor(() => expect(worker.sent).toHaveLength(1));
    return worker.sent[0];
  }

  it("names the merged layer after its files", async () => {
    expect(await sentMerge(false)).toMatchObject({ label: `合成: ${multiDisplayNameFor(["a.copc.laz", "b.copc.laz"])}` });
  });

  it("puts isMobile: true into the Worker's merge request", async () => {
    expect(await sentMerge(true)).toMatchObject({ type: "toolMergeStart", isMobile: true });
  });

  it("puts isMobile: false when the option is false or missing", async () => {
    expect(await sentMerge(false)).toMatchObject({ type: "toolMergeStart", isMobile: false });
    expect(await sentMerge(undefined)).toMatchObject({ type: "toolMergeStart", isMobile: false });
  });
});
