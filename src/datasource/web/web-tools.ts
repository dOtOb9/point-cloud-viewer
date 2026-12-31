import type { PointCloudToolBackend, TextFileFormat } from "../api/DataSource";
import { startDownload } from "./download";
import type { DtmFile, DtmResult } from "../api/dtm";
import * as opfs from "./opfs";
import { estimatePointCountForLasFile } from "./point-count-estimate";
import { decodePreviewImage, type RasterExportRequest, type RasterExportResult } from "../api/raster";
import { decodeSectionLine, type SectionGroundLine, type SectionLineRequest } from "../api/section-line";
import { decodeSectionProfile, type SectionLineInput, type SectionPoints } from "../api/section-profile";
import type { ToolOptions, ToolResult } from "../api/tools";
import type { WebFiles } from "./web-files";
import { checkInsufficientSpace } from "./web-free-space";
import { cancelActiveJob, openInProcessing, type Processing } from "./web-processing";
import type { DtmDoneFiles, WorkerRequest } from "./web-protocol";
import { releaseJob, startRasterExportJob, startSectionLineJob, startToolJob } from "./web-running-jobs";
import { expectAnswer } from "./worker-connection";

const TEXT_FILE_MIME_TYPES: Record<TextFileFormat, string> = { csv: "text/csv;charset=utf-8", dxf: "application/dxf" };
const DOWNLOAD_URL_LIFETIME_MS = 10_000;

export function webToolsOf(processing: Processing, webFiles: WebFiles): PointCloudToolBackend {
  return {
    extractToCopc: async (path, filter, options) => {
      const [file] = await checkedInputs(webFiles, [path], "点群ツール");
      return runTool(processing, webFiles, (id) => ({ type: "extractStart", id, file, filter, label: `抽出: ${file.name}` }), options);
    },
    thinCopc: async (path, request, options) => {
      const [file] = await checkedInputs(webFiles, [path], "点群ツール");
      return runTool(processing, webFiles, (id) => ({ type: "thinStart", id, file, request, label: `間引き: ${file.name}` }), options);
    },
    filterCopc: async (path, request, options) => {
      const [file] = await checkedInputs(webFiles, [path], "点群ツール");
      return runTool(processing, webFiles, (id) => ({ type: "filterStart", id, file, request, label: `フィルタ: ${file.name}` }), options);
    },
    mergeCopcs: async (paths, options) => {
      if (paths.length < 2) throw new Error("合成するレイヤーが2つ未満です");
      const files = await checkedInputs(webFiles, paths, "合成");
      const label = `合成: ${opfs.multiDisplayNameFor(files.map((f) => f.name).sort())}`;
      return runTool(processing, webFiles, (id) => ({ type: "toolMergeStart", id, files, isMobile: options.isMobile ?? false, label }), options);
    },
    dtmCopc: async (path, request, options) => {
      const [file] = await checkedInputs(webFiles, [path], "点群ツール");
      const done = await runTool(processing, webFiles, (id) => ({ type: "dtmStart", id, file, request, label: `DTM: ${file.name}` }), options);
      if (!done.dtm) throw new Error("DTM の結果が返りませんでした");
      return dtmResultOf(file, done, done.dtm);
    },
    computeSectionLine: (cloudId, line, request, options) => computeSectionLine(processing, webFiles, cloudId, line, request, options),
    readSectionProfile: (cloudId, line, cap) => readSectionProfile(processing, webFiles, cloudId, line, cap),
    openRasterPreview: async (path) => {
      const id = processing.nextRequestId();
      const response = await processing.worker.send({ type: "rasterPreviewOpen", id, file: inputFile(webFiles, path) });
      return { id, info: expectAnswer(response, "raster-preview-open-result", "openRasterPreview").info };
    },
    renderRasterPreview: async (sessionId, request) => {
      const response = await processing.worker.send({
        type: "rasterPreviewRender",
        id: processing.nextRequestId(),
        sessionId,
        options: request,
      });
      return decodePreviewImage(expectAnswer(response, "raster-preview-image", "renderRasterPreview").buffer);
    },
    closeRasterPreview: async (sessionId) => {
      try {
        await processing.worker.send({ type: "rasterPreviewClose", id: processing.nextRequestId(), sessionId });
      } catch (e) {
        console.error("closeRasterPreview failed", e);
      }
    },
    chooseGeoTiffDestination: async () => ({ kind: "download" }),
    exportRasterGeoTiff: async (path, request, _destination, options) => {
      const { result, download } = await exportRaster(processing, inputFile(webFiles, path), request, options);
      startDownload(download.url, download.fileName);
      return result;
    },
    saveDtmFile: async (file) => {
      if (file.downloadUrl !== null) startDownload(file.downloadUrl, file.fileName);
    },
    saveText: async (fileName, text, format) => {
      downloadThenForgetUrl(new Blob([text], { type: TEXT_FILE_MIME_TYPES[format] }), fileName);
    },
    choosePointCloudDestination: async () => ({ kind: "download" }),
    exportPointCloud: async ({ path, fileName }) => {
      const file = inputFile(webFiles, path);
      await ensureStillReadable(file);
      downloadThenForgetUrl(file, fileName);
    },
    cancel: () => cancelActiveJob(processing),
  };
}

function downloadThenForgetUrl(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  startDownload(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

async function ensureStillReadable(file: File): Promise<void> {
  await file
    .slice(0, 1)
    .arrayBuffer()
    .catch((error: unknown) => {
      throw new Error(`書き出す点群を読めませんでした: ${error instanceof Error ? error.message : String(error)}`);
    });
}

function inputFile(webFiles: WebFiles, path: string): File {
  const file = webFiles.registered(path);
  if (!file) throw new Error(`ツールの入力は登録済みのファイルキーだけ対応しています: ${path}`);
  return file;
}

async function checkedInputs(webFiles: WebFiles, paths: string[], operation: "点群ツール" | "合成"): Promise<File[]> {
  const files = paths.map((path) => inputFile(webFiles, path));
  if (!(await opfs.isOpfsAvailable())) {
    throw new Error("このブラウザでは点群ツールを使えません(OPFSが使えません)");
  }
  const insufficient = await checkInsufficientSpace(files, estimatePointCountForLasFile);
  if (insufficient) throw new Error(`空き容量が足りないため、${operation}を実行できません`);
  return files;
}

async function runTool(
  processing: Processing,
  webFiles: WebFiles,
  buildRequest: (id: number) => WorkerRequest,
  options: ToolOptions,
): Promise<ToolResult & { dtm?: DtmDoneFiles }> {
  const id = processing.nextRequestId();
  try {
    const finished = startToolJob(processing.jobs, id, options.onProgress);
    processing.worker.post(buildRequest(id));
    const done = await finished;
    const file = await opfs.getConvertedFile(done.outputName);
    if (!file) throw new Error(`作った点群をOPFSから開けませんでした: ${done.outputName}`);
    return { outputPath: webFiles.register(file), pointCount: done.pointCount, warnings: done.warnings, dtm: done.dtm };
  } finally {
    releaseJob(processing.jobs, id);
  }
}

function sectionFile(webFiles: WebFiles, cloudId: number): File {
  const file = webFiles.ofCloud.get(cloudId);
  if (!file) throw new Error("断面のレイヤーが閉じられています");
  return file;
}

async function readSectionProfile(
  processing: Processing,
  webFiles: WebFiles,
  cloudId: number,
  line: SectionLineInput,
  cap: number,
): Promise<SectionPoints> {
  const opened = openInProcessing(processing, cloudId, sectionFile(webFiles, cloudId));
  const read = processing.worker.send({ type: "sectionProfile", id: processing.nextRequestId(), cloudId, line, cap });
  const [response] = await Promise.all([read, opened]);
  return decodeSectionProfile(expectAnswer(response, "section-profile-result", "readSectionProfile").buffer);
}

async function computeSectionLine(
  processing: Processing,
  webFiles: WebFiles,
  cloudId: number,
  line: SectionLineInput,
  request: SectionLineRequest,
  options: ToolOptions,
): Promise<SectionGroundLine> {
  processing.worker.replaceIfTrapped();
  const opened = openInProcessing(processing, cloudId, sectionFile(webFiles, cloudId));
  const id = processing.nextRequestId();
  try {
    const computed = startSectionLineJob(processing.jobs, id, options.onProgress);
    processing.worker.post({ type: "sectionLineStart", id, cloudId, line, request });
    const [buffer] = await Promise.all([computed, opened]);
    return decodeSectionLine(buffer);
  } finally {
    releaseJob(processing.jobs, id);
  }
}

async function exportRaster(
  processing: Processing,
  file: File,
  request: RasterExportRequest,
  options: ToolOptions,
): Promise<{ result: RasterExportResult; download: { url: string; fileName: string } }> {
  const id = processing.nextRequestId();
  try {
    const finished = startRasterExportJob(processing.jobs, id, options.onProgress);
    processing.worker.post({ type: "rasterStart", id, file, options: request });
    const done = await finished;
    const download = { url: urlOf(done.geotiff, "image/tiff"), fileName: `${baseNameOf(file)}-raster.tif` };
    return { result: { width: done.width, height: done.height, warnings: done.warnings, path: null, download }, download };
  } finally {
    releaseJob(processing.jobs, id);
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
