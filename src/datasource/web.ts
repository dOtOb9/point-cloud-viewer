import type { DataSource, MapTileCover, MapView, OpenedCloud, PointCloudToolBackend, PrepareOptions, PrepareOutcome } from "./DataSource";
import { toCloudInfo, toHierarchyNodeInfo } from "./copc-dto";
import * as opfs from "./opfs";
import { estimatePointCountForLasFile } from "./point-count-estimate";
import {
  buildCloseRequest,
  buildExtractStartRequest,
  buildFilterStartRequest,
  buildDtmStartRequest,
  buildThinStartRequest,
  buildMapTilesRequest,
  buildRasterPreviewCloseRequest,
  buildRasterPreviewOpenRequest,
  buildRasterPreviewRenderRequest,
  buildRasterStartRequest,
  buildToolMergeStartRequest,
  buildOpenRequest,
  buildReadNodeRequest,
  buildSectionLineStartRequest,
  buildSectionProfileRequest,
  makeFileKey,
  type DtmDoneFiles,
  type WorkerRequest,
  type WorkerResponse,
} from "./web-protocol";
import type { WorkerLike } from "./recovering-worker";
import { expectAnswer, staleIfReplaced, WorkerConnection } from "./worker-connection";
import { StaleNodeRequestError } from "./stale-node-error";
import { checkInsufficientSpace } from "./web-free-space";
import { askProcessing, cancelActiveJob, type WebContext } from "./web-context";
import { prepareWebFilesToOpen } from "./web-conversion";
import { createRunningJobs } from "./web-running-jobs";
import { webToolsOf } from "./web-tools";
import type { ExtractFilter, ToolOptions, ToolResult } from "./tools";
import type { FilterRequest, ThinRequest } from "./thin-filter";
import type { DtmFile, DtmRequest, DtmResult } from "./dtm";
import {
  decodePreviewImage,
  type RasterExportRequest,
  type RasterExportResult,
  type RasterPreviewImage,
  type RasterPreviewSession,
  type RasterRequest,
} from "./raster";
import { decodeSectionProfile, type SectionLineInput, type SectionPoints } from "./section-profile";
import { decodeSectionLine, type SectionGroundLine, type SectionLineRequest } from "./section-line";

function createRealWorker(): WorkerLike {
  return new Worker(new URL("./copc.worker.ts", import.meta.url), {
    type: "module",
  });
}

export class WebSource implements DataSource {
  readonly tools: PointCloudToolBackend = webToolsOf(this);
  private readonly displayWorker: WorkerConnection;
  private readonly processingWorker: WorkerConnection;
  private readonly openFiles = new Map<number, File>();
  private readonly openingForProcessing = new Map<number, Promise<unknown>>();
  private readonly localFiles = new Map<string, File>();
  private nextRequestId = 1;
  private nextCloudId = 1;
  private nextFileSequence = 0;
  private lastBytesRead = 0;

  private readonly jobs = createRunningJobs();
  private readonly context: WebContext;

  constructor(createWorker: () => WorkerLike = createRealWorker) {
    this.displayWorker = new WorkerConnection(createWorker, {
      onUnrequestedAnswer: () => {},
      onCrashed: () => {},
    });
    this.processingWorker = new WorkerConnection(createWorker, {
      onUnrequestedAnswer: (answer) => this.jobs.receive(answer),
      onCrashed: (message) => this.jobs.failAll(message),
    });
    this.context = {
      processingWorker: this.processingWorker,
      jobs: this.jobs,
      nextRequestId: () => this.nextRequestId++,
      registerFile: (file) => this.registerFile(file),
    };
    this.displayWorker.startEarly();
  }

  registerFile(file: File): string {
    const key = makeFileKey(this.nextFileSequence++);
    this.localFiles.set(key, file);
    return key;
  }

  prepareToOpen(items: string[] | File[], options: PrepareOptions): Promise<PrepareOutcome> {
    return prepareWebFilesToOpen(this.context, items, options);
  }

  async open(path: string): Promise<OpenedCloud> {
    const file = this.localFiles.get(path);
    if (!file) throw new Error(`未登録のファイルキー: ${path}(先にregisterFile(file)を呼ぶこと)`);
    const response = await this.sendToDisplay(buildOpenRequest(this.nextRequestId++, this.nextCloudId++, file));
    const opened = expectAnswer(response, "open-result", "open");
    this.lastBytesRead = opened.bytesRead;
    this.openFiles.set(opened.generation, file);
    return {
      cloudId: opened.generation,
      info: toCloudInfo(opened.info),
      nodes: opened.nodes.map(toHierarchyNodeInfo),
    };
  }

  async readNode(cloudId: number, key: string): Promise<ArrayBuffer> {
    const reopenFailure = this.displayWorker.reopenFailureOf(cloudId);
    if (reopenFailure !== null) throw new Error(`点群を開き直せませんでした: ${reopenFailure}`);
    const response = await staleIfReplaced(key, this.sendToDisplay(buildReadNodeRequest(this.nextRequestId++, key, cloudId)));
    if (response.type === "readNode-stale") {
      throw new StaleNodeRequestError(key);
    }
    const node = expectAnswer(response, "readNode-result", "readNode");
    this.lastBytesRead = node.bytesRead;
    return node.buffer;
  }

  private openForProcessing(cloudId: number): Promise<unknown> {
    const alreadyOpening = this.openingForProcessing.get(cloudId);
    if (alreadyOpening && this.processingWorker.reopenFailureOf(cloudId) === null) return alreadyOpening;
    const file = this.openFiles.get(cloudId);
    if (!file) throw new Error("断面のレイヤーが閉じられています");
    const opening = this.sendToProcessing(buildOpenRequest(this.nextRequestId++, cloudId, file));
    this.openingForProcessing.set(cloudId, opening);
    opening.catch(() => this.openingForProcessing.delete(cloudId));
    return opening;
  }

  async readSectionProfile(cloudId: number, line: SectionLineInput, cap: number): Promise<SectionPoints> {
    const opened = this.openForProcessing(cloudId);
    const read = this.sendToProcessing(buildSectionProfileRequest(this.nextRequestId++, cloudId, line, cap));
    const [response] = await Promise.all([read, opened]);
    return decodeSectionProfile(expectAnswer(response, "section-profile-result", "readSectionProfile").buffer);
  }

  async computeSectionLine(
    cloudId: number,
    line: SectionLineInput,
    request: SectionLineRequest,
    options?: ToolOptions,
  ): Promise<SectionGroundLine> {
    this.processingWorker.replaceIfTrapped(this.jobs.activeId());
    const opened = this.openForProcessing(cloudId);
    const id = this.nextRequestId++;
    try {
      const computed = this.jobs.startSectionLine(id, options?.onProgress);
      this.processingWorker.post(buildSectionLineStartRequest(id, cloudId, line, request), id);
      const [buffer] = await Promise.all([computed, opened]);
      return decodeSectionLine(buffer);
    } finally {
      this.jobs.release(id);
    }
  }

  async close(cloudId: number): Promise<void> {
    this.openFiles.delete(cloudId);
    const closing = [this.sendToDisplay(buildCloseRequest(this.nextRequestId++, cloudId))];
    if (this.openingForProcessing.delete(cloudId)) {
      closing.push(this.sendToProcessing(buildCloseRequest(this.nextRequestId++, cloudId)));
    }
    for (const response of await Promise.all(closing)) {
      expectAnswer(response, "close-result", "close");
    }
  }

  async reportToBackendConsole(): Promise<void> {}

  getLastBytesRead(): number {
    return this.lastBytesRead;
  }

  private fileForToolInput(path: string): File {
    const file = this.localFiles.get(path);
    if (!file) {
      throw new Error(`ツールの入力は登録済みのファイルキーだけ対応しています: ${path}`);
    }
    return file;
  }

  private async runTool(
    id: number,
    request: WorkerRequest,
    options: ToolOptions | undefined,
  ): Promise<ToolResult & { dtm?: DtmDoneFiles }> {
    try {
      const finished = this.jobs.startTool(id, options?.onProgress);
      this.processingWorker.post(request, id);
      const done = await finished;
      const file = await opfs.getConvertedFile(done.outputName);
      if (!file) {
        throw new Error(`作った点群をOPFSから開けませんでした: ${done.outputName}`);
      }
      return {
        outputPath: this.registerFile(file),
        pointCount: done.pointCount,
        warnings: done.warnings,
        dtm: done.dtm,
      };
    } finally {
      this.jobs.release(id);
    }
  }

  async extractToCopc(
    path: string,
    filter: ExtractFilter,
    options?: ToolOptions,
  ): Promise<ToolResult> {
    const file = this.fileForToolInput(path);
    if (!(await opfs.isOpfsAvailable())) {
      throw new Error("このブラウザでは点群ツールを使えません(OPFSが使えません)");
    }
    const insufficient = await checkInsufficientSpace([file], estimatePointCountForLasFile);
    if (insufficient) throw new Error("空き容量が足りないため、点群ツールを実行できません");
    const id = this.nextRequestId++;
    return await this.runTool(
      id,
      buildExtractStartRequest(id, file, filter, `抽出: ${file.name}`),
      options,
    );
  }

  async thinCopc(path: string, request: ThinRequest, options?: ToolOptions): Promise<ToolResult> {
    const file = await this.checkedToolInput(path);
    const id = this.nextRequestId++;
    return await this.runTool(id, buildThinStartRequest(id, file, request, `間引き: ${file.name}`), options);
  }

  async filterCopc(path: string, request: FilterRequest, options?: ToolOptions): Promise<ToolResult> {
    const file = await this.checkedToolInput(path);
    const id = this.nextRequestId++;
    return await this.runTool(id, buildFilterStartRequest(id, file, request, `フィルタ: ${file.name}`), options);
  }

  private async checkedToolInput(path: string): Promise<File> {
    const file = this.fileForToolInput(path);
    if (!(await opfs.isOpfsAvailable())) {
      throw new Error("このブラウザでは点群ツールを使えません(OPFSが使えません)");
    }
    const insufficient = await checkInsufficientSpace([file], estimatePointCountForLasFile);
    if (insufficient) throw new Error("空き容量が足りないため、点群ツールを実行できません");
    return file;
  }

  async dtmCopc(path: string, request: DtmRequest, options?: ToolOptions): Promise<DtmResult> {
    const file = await this.checkedToolInput(path);
    const id = this.nextRequestId++;
    const done = await this.runTool(id, buildDtmStartRequest(id, file, request, `DTM: ${file.name}`), options);
    const files = done.dtm;
    if (!files) throw new Error("DTM の結果が返りませんでした");
    const baseName = file.name.replace(/\.laz$/i, "").replace(/\.copc$/i, "");
    const download = (bytes: Uint8Array | null, type: string, extension: string): DtmFile | null =>
      bytes === null
        ? null
        : {
            fileName: `${baseName}-dtm.${extension}`,
            path: null,
            downloadUrl: URL.createObjectURL(new Blob([bytes as BlobPart], { type })),
          };
    return {
      outputPath: done.outputPath,
      pointCount: done.pointCount,
      warnings: done.warnings,
      dtm: {
        cellSize: files.cellSize,
        width: files.width,
        height: files.height,
        tinPoints: files.tinPoints,
        tinTriangles: files.tinTriangles,
        groundPoints: files.groundPoints,
        geotiff: download(files.geotiff, "image/tiff", "tif"),
        landxml: download(files.landxml, "application/xml", "xml"),
      },
    };
  }

  async mapTilesCovering(view: MapView): Promise<MapTileCover> {
    const response = await this.sendToDisplay(buildMapTilesRequest(this.nextRequestId++, view));
    return expectAnswer(response, "map-tiles-result", "mapTilesCovering").cover;
  }

  async openRasterPreview(path: string): Promise<RasterPreviewSession> {
    const file = this.fileForToolInput(path);
    const id = this.nextRequestId++;
    const response = await this.sendToProcessing(buildRasterPreviewOpenRequest(id, file));
    return { id, info: expectAnswer(response, "raster-preview-open-result", "openRasterPreview").info };
  }

  async renderRasterPreview(sessionId: number, request: RasterRequest): Promise<RasterPreviewImage> {
    const response = await this.sendToProcessing(buildRasterPreviewRenderRequest(this.nextRequestId++, sessionId, request));
    return decodePreviewImage(expectAnswer(response, "raster-preview-image", "renderRasterPreview").buffer);
  }

  async closeRasterPreview(sessionId: number): Promise<void> {
    try {
      await this.sendToProcessing(buildRasterPreviewCloseRequest(this.nextRequestId++, sessionId));
    } catch (e) {
      console.error("closeRasterPreview failed", e);
    }
  }

  async exportRasterGeoTiff(path: string, request: RasterExportRequest, options?: ToolOptions): Promise<RasterExportResult> {
    const file = this.fileForToolInput(path);
    const id = this.nextRequestId++;
    try {
      const finished = this.jobs.startRasterExport(id, options?.onProgress);
      this.processingWorker.post(buildRasterStartRequest(id, file, request), id);
      const done = await finished;
      const baseName = file.name.replace(/\.laz$/i, "").replace(/\.copc$/i, "");
      const url = URL.createObjectURL(new Blob([done.geotiff as BlobPart], { type: "image/tiff" }));
      return {
        width: done.width,
        height: done.height,
        warnings: done.warnings,
        path: null,
        download: { url, fileName: `${baseName}-raster.tif` },
      };
    } finally {
      this.jobs.release(id);
    }
  }

  async mergeCopcs(paths: string[], options?: ToolOptions): Promise<ToolResult> {
    if (paths.length < 2) throw new Error("合成するレイヤーが2つ未満です");
    const files = paths.map((p) => this.fileForToolInput(p));
    if (!(await opfs.isOpfsAvailable())) {
      throw new Error("このブラウザでは点群ツールを使えません(OPFSが使えません)");
    }
    const insufficient = await checkInsufficientSpace(files, estimatePointCountForLasFile);
    if (insufficient) throw new Error("空き容量が足りないため、合成を実行できません");
    const id = this.nextRequestId++;
    const label = `合成: ${opfs.multiDisplayNameFor(files.map((f) => f.name).sort())}`;
    return await this.runTool(
      id,
      buildToolMergeStartRequest(id, files, options?.isMobile ?? false, label),
      options,
    );
  }

  cancelConversion(): void {
    cancelActiveJob(this.context);
  }

  private sendToDisplay(request: WorkerRequest): Promise<WorkerResponse> {
    return this.displayWorker.send(request, null);
  }

  private sendToProcessing(request: WorkerRequest): Promise<WorkerResponse> {
    return askProcessing(this.context, request);
  }
}
