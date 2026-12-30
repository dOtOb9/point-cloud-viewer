import type { PointCloudToolBackend, TextFileFormat } from "./DataSource";
import { startDownload } from "./download";
import type { DtmFile, DtmResult } from "./dtm";
import * as opfs from "./opfs";
import { estimatePointCountForLasFile } from "./point-count-estimate";
import { decodePreviewImage, type RasterExportRequest, type RasterExportResult } from "./raster";
import type { ToolOptions, ToolResult } from "./tools";
import { askProcessing, cancelActiveJob, type WebContext } from "./web-context";
import { checkInsufficientSpace } from "./web-free-space";
import {
  buildDtmStartRequest,
  buildExtractStartRequest,
  buildFilterStartRequest,
  buildRasterPreviewCloseRequest,
  buildRasterPreviewOpenRequest,
  buildRasterPreviewRenderRequest,
  buildRasterStartRequest,
  buildThinStartRequest,
  buildToolMergeStartRequest,
  type DtmDoneFiles,
  type WorkerRequest,
} from "./web-protocol";
import type { WebSections } from "./web-section";
import { expectAnswer } from "./worker-connection";

const TEXT_FILE_MIME_TYPES: Record<TextFileFormat, string> = { csv: "text/csv;charset=utf-8", dxf: "application/dxf" };
const TEXT_DOWNLOAD_URL_LIFETIME_MS = 10_000;

export function webToolsOf(ctx: WebContext, sections: WebSections): PointCloudToolBackend {
  return {
    extractToCopc: async (path, filter, options) => {
      const [file] = await checkedInputs(ctx, [path], "点群ツール");
      return runTool(ctx, (id) => buildExtractStartRequest(id, file, filter, `抽出: ${file.name}`), options);
    },
    thinCopc: async (path, request, options) => {
      const [file] = await checkedInputs(ctx, [path], "点群ツール");
      return runTool(ctx, (id) => buildThinStartRequest(id, file, request, `間引き: ${file.name}`), options);
    },
    filterCopc: async (path, request, options) => {
      const [file] = await checkedInputs(ctx, [path], "点群ツール");
      return runTool(ctx, (id) => buildFilterStartRequest(id, file, request, `フィルタ: ${file.name}`), options);
    },
    mergeCopcs: async (paths, options) => {
      if (paths.length < 2) throw new Error("合成するレイヤーが2つ未満です");
      const files = await checkedInputs(ctx, paths, "合成");
      const label = `合成: ${opfs.multiDisplayNameFor(files.map((f) => f.name).sort())}`;
      return runTool(ctx, (id) => buildToolMergeStartRequest(id, files, options.isMobile ?? false, label), options);
    },
    dtmCopc: async (path, request, options) => {
      const [file] = await checkedInputs(ctx, [path], "点群ツール");
      const done = await runTool(ctx, (id) => buildDtmStartRequest(id, file, request, `DTM: ${file.name}`), options);
      if (!done.dtm) throw new Error("DTM の結果が返りませんでした");
      return dtmResultOf(file, done, done.dtm);
    },
    computeSectionLine: (cloudId, line, request, options) => sections.computeLine(cloudId, line, request, options),
    readSectionProfile: (cloudId, line, cap) => sections.readProfile(cloudId, line, cap),
    openRasterPreview: async (path) => {
      const id = ctx.nextRequestId();
      const response = await askProcessing(ctx, buildRasterPreviewOpenRequest(id, inputFile(ctx, path)));
      return { id, info: expectAnswer(response, "raster-preview-open-result", "openRasterPreview").info };
    },
    renderRasterPreview: async (sessionId, request) => {
      const response = await askProcessing(ctx, buildRasterPreviewRenderRequest(ctx.nextRequestId(), sessionId, request));
      return decodePreviewImage(expectAnswer(response, "raster-preview-image", "renderRasterPreview").buffer);
    },
    closeRasterPreview: async (sessionId) => {
      try {
        await askProcessing(ctx, buildRasterPreviewCloseRequest(ctx.nextRequestId(), sessionId));
      } catch (e) {
        console.error("closeRasterPreview failed", e);
      }
    },
    chooseGeoTiffDestination: async () => ({ kind: "download" }),
    exportRasterGeoTiff: async (path, request, _destination, options) => {
      const { result, download } = await exportRaster(ctx, inputFile(ctx, path), request, options);
      startDownload(download.url, download.fileName);
      return result;
    },
    saveDtmFile: async (file) => {
      if (file.downloadUrl !== null) startDownload(file.downloadUrl, file.fileName);
    },
    saveText: async (fileName, text, format) => {
      const url = URL.createObjectURL(new Blob([text], { type: TEXT_FILE_MIME_TYPES[format] }));
      startDownload(url, fileName);
      setTimeout(() => URL.revokeObjectURL(url), TEXT_DOWNLOAD_URL_LIFETIME_MS);
    },
    cancel: () => cancelActiveJob(ctx),
  };
}

function inputFile(ctx: WebContext, path: string): File {
  const file = ctx.registeredFile(path);
  if (!file) throw new Error(`ツールの入力は登録済みのファイルキーだけ対応しています: ${path}`);
  return file;
}

async function checkedInputs(ctx: WebContext, paths: string[], operation: "点群ツール" | "合成"): Promise<File[]> {
  const files = paths.map((path) => inputFile(ctx, path));
  if (!(await opfs.isOpfsAvailable())) {
    throw new Error("このブラウザでは点群ツールを使えません(OPFSが使えません)");
  }
  const insufficient = await checkInsufficientSpace(files, estimatePointCountForLasFile);
  if (insufficient) throw new Error(`空き容量が足りないため、${operation}を実行できません`);
  return files;
}

async function runTool(
  ctx: WebContext,
  buildRequest: (id: number) => WorkerRequest,
  options: ToolOptions,
): Promise<ToolResult & { dtm?: DtmDoneFiles }> {
  const id = ctx.nextRequestId();
  try {
    const finished = ctx.jobs.startTool(id, options.onProgress);
    ctx.processingWorker.post(buildRequest(id), id);
    const done = await finished;
    const file = await opfs.getConvertedFile(done.outputName);
    if (!file) throw new Error(`作った点群をOPFSから開けませんでした: ${done.outputName}`);
    return { outputPath: ctx.registerFile(file), pointCount: done.pointCount, warnings: done.warnings, dtm: done.dtm };
  } finally {
    ctx.jobs.release(id);
  }
}

async function exportRaster(
  ctx: WebContext,
  file: File,
  request: RasterExportRequest,
  options: ToolOptions,
): Promise<{ result: RasterExportResult; download: { url: string; fileName: string } }> {
  const id = ctx.nextRequestId();
  try {
    const finished = ctx.jobs.startRasterExport(id, options.onProgress);
    ctx.processingWorker.post(buildRasterStartRequest(id, file, request), id);
    const done = await finished;
    const download = { url: urlOf(done.geotiff, "image/tiff"), fileName: `${baseNameOf(file)}-raster.tif` };
    return { result: { width: done.width, height: done.height, warnings: done.warnings, path: null, download }, download };
  } finally {
    ctx.jobs.release(id);
  }
}

function dtmResultOf(source: File, done: ToolResult, files: DtmDoneFiles): DtmResult {
  const downloadOf = (bytes: Uint8Array | null, type: string, extension: string): DtmFile | null =>
    bytes === null ? null : { fileName: `${baseNameOf(source)}-dtm.${extension}`, path: null, downloadUrl: urlOf(bytes, type) };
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
      geotiff: downloadOf(files.geotiff, "image/tiff", "tif"),
      landxml: downloadOf(files.landxml, "application/xml", "xml"),
    },
  };
}

function baseNameOf(file: File): string {
  return file.name.replace(/\.laz$/i, "").replace(/\.copc$/i, "");
}

function urlOf(bytes: Uint8Array, type: string): string {
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
}
