import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerLike } from "./recovering-worker";
import { WebSource } from "./web";
import type { WorkerRequest, WorkerResponse } from "./web-protocol";
import type { SectionLineRequest } from "./section-line";
import type { SectionLineInput } from "./section-profile";
import type { RasterExportRequest, RasterExportResult } from "./raster";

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

const LINE: SectionLineInput = { a: [0, 0, 0], b: [10, 0, 0], up: [0, 0, 1] };
const SECTION_REQUEST = {} as SectionLineRequest;
const REQUEST = { cellSize: 1, value: "zMean", groundOnly: false, tiff: "colored", range: null } as unknown as RasterExportRequest;

describe("WebSource.tools.cancel", () => {
  it("sends the Worker's cancel for the running tool", () => {
    const { source, worker } = makeSource();
    void source.tools.computeSectionLine(1, LINE, SECTION_REQUEST, {});
    const started = worker.sent[0];
    source.tools.cancel();
    expect(worker.sent[1]).toEqual({ type: "convertCancel", id: started.id });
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
    const { source } = makeSource();
    let finish: (result: RasterExportResult) => void = () => {};
    const exported = vi.spyOn(source, "exportRasterGeoTiff").mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const options = { onProgress: () => {} };
    const running = source.tools.exportRasterGeoTiff("pcv-file:0", REQUEST, { kind: "download" }, options);
    await Promise.resolve();
    expect(exported).toHaveBeenCalledWith("pcv-file:0", REQUEST, options);
    expect(download.startDownload).not.toHaveBeenCalled();
    finish({ width: 1, height: 1, warnings: [], path: null, download: { url: "blob:r", fileName: "a-raster.tif" } });
    await running;
    expect(download.startDownload).toHaveBeenCalledWith("blob:r", "a-raster.tif");
    expect(dialog.save).not.toHaveBeenCalled();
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

  it("puts isMobile: true into the Worker's merge request", async () => {
    expect(await sentMerge(true)).toMatchObject({ type: "toolMergeStart", isMobile: true });
  });

  it("puts isMobile: false when the option is false or missing", async () => {
    expect(await sentMerge(false)).toMatchObject({ type: "toolMergeStart", isMobile: false });
    expect(await sentMerge(undefined)).toMatchObject({ type: "toolMergeStart", isMobile: false });
  });
});
