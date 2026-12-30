import type { ConversionPreview, ConversionResult, PrepareOptions, PrepareOutcome } from "./DataSource";
import type { ConversionOutcome } from "./conversion-dto";
import { toConversionPreview, type PreviewAccess } from "./conversion-preview";
import { isCopcFile } from "./copc-header";
import { extensionOfFileName } from "./file-name";
import * as opfs from "./opfs";
import {
  estimatePointCountForE57File,
  estimatePointCountForLasFile,
  estimatePointCountForPcdFile,
  estimatePointCountForPlyFile,
} from "./point-count-estimate";
import { toConversionFailureOutcome, toPrepareOutcome } from "./prepare-outcome";
import { detectSourceFormatByName, multiSourceFormatLabel, needsPointMerge } from "./source-format";
import { StaleNodeRequestError } from "./stale-node-error";
import type { WebFiles } from "./web-files";
import { checkInsufficientSpace } from "./web-free-space";
import { askProcessing, type Processing } from "./web-processing";
import { DEFAULT_MAX_POINTS_PER_NODE, type PointFileFormat, type WorkerRequest } from "./web-protocol";
import type { ConvertEnd } from "./web-running-jobs";
import { expectAnswer, staleIfReplaced } from "./worker-connection";

const POINT_COUNT_ESTIMATORS: Record<PointFileFormat, (file: File) => Promise<number | null>> = {
  lasLaz: estimatePointCountForLasFile,
  pcd: estimatePointCountForPcdFile,
  ply: estimatePointCountForPlyFile,
  e57: estimatePointCountForE57File,
};

export interface WebPreviewRequest {
  pointCap: number;
  onPreview: (preview: ConversionPreview) => void;
}

export function webPreviewRequestOf(options: PrepareOptions): WebPreviewRequest | null {
  if (!options.onPreview || options.previewPointCap === undefined) return null;
  return { pointCap: options.previewPointCap, onPreview: options.onPreview };
}

type WebStart =
  | Extract<ConversionOutcome, { kind: "cached" | "opfsUnavailable" | "insufficientSpaceWeb" }>
  | { kind: "converting"; end: Promise<ConvertEnd> };

interface ConversionPlan {
  estimatePointCount: (file: File) => Promise<number | null>;
  buildRequest: (id: number) => WorkerRequest;
  onPreview?: (preview: ConversionPreview) => void;
}

export async function prepareWebFilesToOpen(
  processing: Processing,
  webFiles: WebFiles,
  items: string[] | File[],
  options: PrepareOptions,
): Promise<PrepareOutcome> {
  const files = onlyFiles(items);
  const isMulti = files.length > 1;
  if (!isMulti && (await isCopcFile(files[0]))) {
    return { kind: "ready", path: webFiles.register(files[0]), conversion: null };
  }

  const started = await startConversion(processing, webFiles, files, options);
  if (started.kind !== "converting") return toPrepareOutcome(started, isMulti);

  options.onConverting?.();
  const end = await started.end;
  if (end.kind === "failed") return toConversionFailureOutcome(end.message, end.cancelled);

  const converted = await opfs.getConvertedFile(end.outputName);
  if (!converted) {
    const text = "変換結果をOPFSから読み出せませんでした";
    return { kind: "failed", summary: text, details: text };
  }
  return { kind: "ready", path: webFiles.register(converted), conversion: conversionResultOf(files, end, converted) };
}

function onlyFiles(items: string[] | File[]): File[] {
  const files: File[] = [];
  for (const item of items) {
    if (typeof item === "string") throw new Error("Web版ではFileだけを開けます");
    files.push(item);
  }
  if (files.length === 0) throw new Error("開くファイルがありません");
  return files;
}

function conversionResultOf(files: File[], end: Extract<ConvertEnd, { kind: "done" }>, converted: File): ConversionResult {
  return {
    outputName: end.suggestedFileName,
    platform: "web",
    sourceFormat:
      end.stageTimings.inputFileCount > 1 ? multiSourceFormatLabel(files.map((f) => f.name)) : extensionOfFileName(files[0].name),
    stageTimings: end.stageTimings,
    warnings: end.warnings,
    download: { url: URL.createObjectURL(converted), fileName: end.suggestedFileName },
  };
}

async function startConversion(
  processing: Processing,
  webFiles: WebFiles,
  files: File[],
  options: PrepareOptions,
): Promise<WebStart> {
  const cached = await findConvertedBefore(files);
  if (cached) return { kind: "cached", outputPath: webFiles.register(cached) };
  if (!(await opfs.isOpfsAvailable())) return { kind: "opfsUnavailable" };

  const plan = conversionPlanFor(files, options);
  const insufficient = await checkInsufficientSpace(files, plan.estimatePointCount);
  if (insufficient) return insufficient;

  const id = processing.nextRequestId();
  const end = processing.jobs.startConversion(
    id,
    (progress) => options.onProgress?.(progress),
    (preview) => plan.onPreview?.(toConversionPreview(preview, previewAccessOf(processing))),
  );
  processing.worker.post(plan.buildRequest(id), id);
  return { kind: "converting", end };
}

function findConvertedBefore(files: File[]): Promise<File | null> {
  const fingerprints = files.map((f) => ({ name: f.name, size: f.size, lastModified: f.lastModified }));
  return files.length > 1 ? opfs.findCachedMultiOutput(fingerprints) : opfs.findCachedOutput(fingerprints[0]);
}

function conversionPlanFor(files: File[], options: PrepareOptions): ConversionPlan {
  if (needsPointFileConversion(files)) return planPointFiles(files, options);
  return files.length > 1 ? planSeveralLas(files, options) : planSingleLas(files[0], options);
}

function needsPointFileConversion(files: File[]): boolean {
  if (files.length > 1) return needsPointMerge(files.map((f) => f.name));
  const format = detectSourceFormatByName(files[0].name);
  return format === "pcd" || format === "ply" || format === "e57";
}

function planSingleLas(file: File, options: PrepareOptions): ConversionPlan {
  const preview = webPreviewRequestOf(options);
  return {
    estimatePointCount: estimatePointCountForLasFile,
    buildRequest: (id) => ({
      type: "convertStart",
      id,
      file,
      maxPointsPerNode: DEFAULT_MAX_POINTS_PER_NODE,
      isMobile: options.isMobile,
      previewPointCap: preview?.pointCap ?? null,
    }),
    onPreview: preview?.onPreview,
  };
}

function planSeveralLas(files: File[], options: PrepareOptions): ConversionPlan {
  return {
    estimatePointCount: estimatePointCountForLasFile,
    buildRequest: (id) => ({
      type: "convertMultiStart",
      id,
      files,
      maxPointsPerNode: DEFAULT_MAX_POINTS_PER_NODE,
      isMobile: options.isMobile,
    }),
  };
}

function planPointFiles(files: File[], options: PrepareOptions): ConversionPlan {
  const sorted = [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const formats = sorted.map(pointFileFormatOf);
  return {
    estimatePointCount: (file) => POINT_COUNT_ESTIMATORS[pointFileFormatOf(file)](file),
    buildRequest: (id) => ({
      type: "pointFileConvertStart",
      id,
      files: sorted,
      formats,
      maxPointsPerNode: DEFAULT_MAX_POINTS_PER_NODE,
      isMobile: options.isMobile,
    }),
  };
}

function pointFileFormatOf(file: File): PointFileFormat {
  const format = detectSourceFormatByName(file.name);
  if (format === "unknown") throw new Error(`対応していない形式のファイルです: ${file.name}`);
  return format;
}

function previewAccessOf(processing: Processing): PreviewAccess {
  return {
    readNode: async (conversionId, key) => {
      const response = await staleIfReplaced(
        key,
        askProcessing(processing, { type: "previewReadNode", id: processing.nextRequestId(), conversionId, key }),
      );
      if (response.type === "readNode-stale") throw new StaleNodeRequestError(key);
      return expectAnswer(response, "preview-node", "readPreviewNode").buffer;
    },
    discard: async (conversionId) => {
      const response = await askProcessing(processing, { type: "previewDiscard", id: processing.nextRequestId(), conversionId });
      expectAnswer(response, "preview-discarded", "discardPreview");
    },
  };
}
