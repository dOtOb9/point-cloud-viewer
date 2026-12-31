import {
  toConversionProgress,
  toConversionStageBreakdown,
  type ConversionProgress,
  type ConversionStageBreakdown,
} from "../api/conversion-dto";
import type { ConversionPreviewDto } from "../shared/conversion-preview";
import type { WorkerAnswer } from "./recovering-worker";
import type { ToolProgress } from "../api/tools";
import type { DtmDoneFiles, RasterDoneResponse } from "./web-protocol";
import { rejectAll } from "./worker-connection";

export type ConversionProgressCallback = (progress: ConversionProgress) => void;
type ToolProgressCallback = (progress: ToolProgress) => void;

export type ConvertEnd =
  | {
      kind: "done";
      outputName: string;
      suggestedFileName: string;
      pointCount: number;
      stageTimings: ConversionStageBreakdown;
      warnings: string[];
    }
  | { kind: "failed"; message: string; cancelled: boolean };

export interface ToolDone {
  outputName: string;
  pointCount: number;
  warnings: string[];
  dtm?: DtmDoneFiles;
}

interface WaitingConversion {
  resolve: (end: ConvertEnd) => void;
  onProgress: ConversionProgressCallback;
  onPreview?: (preview: ConversionPreviewDto) => void;
}

interface WaitingJob<Result> {
  resolve: (result: Result) => void;
  reject: (error: Error) => void;
  onProgress?: ToolProgressCallback;
}

export interface RunningJobs {
  activeId: number | null;
  conversions: Map<number, WaitingConversion>;
  tools: Map<number, WaitingJob<ToolDone>>;
  sectionLines: Map<number, WaitingJob<ArrayBuffer>>;
  rasterExports: Map<number, WaitingJob<RasterDoneResponse>>;
}

export function createRunningJobs(): RunningJobs {
  return {
    activeId: null,
    conversions: new Map(),
    tools: new Map(),
    sectionLines: new Map(),
    rasterExports: new Map(),
  };
}

export function startConversionJob(
  jobs: RunningJobs,
  id: number,
  onProgress: ConversionProgressCallback,
  onPreview?: (preview: ConversionPreviewDto) => void,
): Promise<ConvertEnd> {
  jobs.activeId = id;
  return new Promise((resolve) => jobs.conversions.set(id, { resolve, onProgress, onPreview }));
}

export function startToolJob(jobs: RunningJobs, id: number, onProgress?: ToolProgressCallback): Promise<ToolDone> {
  jobs.activeId = id;
  return waitForResult(jobs.tools, id, onProgress);
}

export function startSectionLineJob(jobs: RunningJobs, id: number, onProgress?: ToolProgressCallback): Promise<ArrayBuffer> {
  jobs.activeId = id;
  return waitForResult(jobs.sectionLines, id, onProgress);
}

export function startRasterExportJob(jobs: RunningJobs, id: number, onProgress?: ToolProgressCallback): Promise<RasterDoneResponse> {
  jobs.activeId = id;
  return waitForResult(jobs.rasterExports, id, onProgress);
}

export function releaseJob(jobs: RunningJobs, id: number): void {
  if (jobs.activeId === id) jobs.activeId = null;
}

export function receiveJobAnswer(jobs: RunningJobs, answer: WorkerAnswer): void {
  switch (answer.type) {
    case "convert-preview":
      jobs.conversions.get(answer.id)?.onPreview?.(answer.preview);
      return;

    case "convert-progress":
      jobs.conversions.get(answer.id)?.onProgress(toConversionProgress(answer.progress));
      return;

    case "convert-done":
      endConversion(jobs, answer.id, {
        kind: "done",
        outputName: answer.outputName,
        suggestedFileName: answer.suggestedFileName,
        pointCount: answer.pointCount,
        stageTimings: toConversionStageBreakdown(answer.stageTimings),
        warnings: answer.warnings ?? [],
      });
      return;

    case "convert-failed":
      endConversion(jobs, answer.id, { kind: "failed", message: answer.message, cancelled: answer.cancelled });
      return;

    case "section-line-progress":
      jobs.sectionLines.get(answer.id)?.onProgress?.({ pointsRead: Math.round(answer.fraction * 1000), totalPoints: 1000 });
      return;

    case "section-line-done":
      finishJob(jobs.sectionLines, answer.id, answer.buffer);
      return;

    case "tool-progress": {
      const progress = { pointsRead: answer.pointsRead, totalPoints: answer.totalPoints };
      jobs.tools.get(answer.id)?.onProgress?.(progress);
      jobs.rasterExports.get(answer.id)?.onProgress?.(progress);
      return;
    }

    case "tool-done":
      finishJob(jobs.tools, answer.id, {
        outputName: answer.outputName,
        pointCount: answer.pointCount,
        warnings: answer.warnings,
        dtm: answer.dtm,
      });
      return;

    case "raster-done":
      finishJob(jobs.rasterExports, answer.id, answer);
      return;

    case "section-line-failed":
    case "tool-failed":
    case "error":
      failJob(jobs, answer.id, answer.message);
      return;
  }
}

export function failAllJobs(jobs: RunningJobs, message: string): void {
  jobs.activeId = null;

  const allConversions = [...jobs.conversions.values()];
  jobs.conversions.clear();
  for (const { resolve } of allConversions) resolve({ kind: "failed", message, cancelled: false });

  const error = new Error(message);
  rejectAll(jobs.sectionLines, error);
  rejectAll(jobs.tools, error);
  rejectAll(jobs.rasterExports, error);
}

function waitForResult<Result>(
  waiting: Map<number, WaitingJob<Result>>,
  id: number,
  onProgress?: ToolProgressCallback,
): Promise<Result> {
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject, onProgress }));
}

function finishJob<Result>(waiting: Map<number, WaitingJob<Result>>, id: number, result: Result): void {
  const job = waiting.get(id);
  waiting.delete(id);
  job?.resolve(result);
}

function endConversion(jobs: RunningJobs, id: number, end: ConvertEnd): void {
  releaseJob(jobs, id);

  const conversion = jobs.conversions.get(id);
  jobs.conversions.delete(id);
  conversion?.resolve(end);
}

function failJob(jobs: RunningJobs, id: number, message: string): void {
  for (const waiting of [jobs.sectionLines, jobs.tools, jobs.rasterExports]) {
    waiting.get(id)?.reject(new Error(message));
    waiting.delete(id);
  }

  endConversion(jobs, id, { kind: "failed", message, cancelled: false });
}
