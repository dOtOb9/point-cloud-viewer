import {
  toConversionProgress,
  toConversionStageBreakdown,
  type ConversionProgress,
  type ConversionStageBreakdown,
} from "./conversion-dto";
import type { ConversionPreviewDto } from "./conversion-preview";
import type { WorkerAnswer } from "./recovering-worker";
import type { ToolProgress } from "./tools";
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
  activeId(): number | null;
  startConversion(
    id: number,
    onProgress: ConversionProgressCallback,
    onPreview?: (preview: ConversionPreviewDto) => void,
  ): Promise<ConvertEnd>;
  startTool(id: number, onProgress?: ToolProgressCallback): Promise<ToolDone>;
  startSectionLine(id: number, onProgress?: ToolProgressCallback): Promise<ArrayBuffer>;
  startRasterExport(id: number, onProgress?: ToolProgressCallback): Promise<RasterDoneResponse>;
  release(id: number): void;
  receive(answer: WorkerAnswer): void;
  failAll(message: string): void;
}

export function createRunningJobs(): RunningJobs {
  const conversions = new Map<number, WaitingConversion>();
  const tools = new Map<number, WaitingJob<ToolDone>>();
  const sectionLines = new Map<number, WaitingJob<ArrayBuffer>>();
  const rasterExports = new Map<number, WaitingJob<RasterDoneResponse>>();
  let activeId: number | null = null;

  function release(id: number): void {
    if (activeId === id) activeId = null;
  }

  function startJob<Result>(waiting: Map<number, WaitingJob<Result>>, id: number, onProgress?: ToolProgressCallback): Promise<Result> {
    activeId = id;
    return new Promise((resolve, reject) => waiting.set(id, { resolve, reject, onProgress }));
  }

  function finishJob<Result>(waiting: Map<number, WaitingJob<Result>>, id: number, result: Result): void {
    const job = waiting.get(id);
    waiting.delete(id);
    job?.resolve(result);
  }

  function endConversion(id: number, end: ConvertEnd): void {
    release(id);
    const conversion = conversions.get(id);
    conversions.delete(id);
    conversion?.resolve(end);
  }

  function failJob(id: number, message: string): void {
    for (const waiting of [sectionLines, tools, rasterExports]) {
      waiting.get(id)?.reject(new Error(message));
      waiting.delete(id);
    }
    endConversion(id, { kind: "failed", message, cancelled: false });
  }

  function receive(answer: WorkerAnswer): void {
    switch (answer.type) {
      case "convert-preview":
        conversions.get(answer.id)?.onPreview?.(answer.preview);
        return;
      case "convert-progress":
        conversions.get(answer.id)?.onProgress(toConversionProgress(answer.progress));
        return;
      case "convert-done":
        endConversion(answer.id, {
          kind: "done",
          outputName: answer.outputName,
          suggestedFileName: answer.suggestedFileName,
          pointCount: answer.pointCount,
          stageTimings: toConversionStageBreakdown(answer.stageTimings),
          warnings: answer.warnings ?? [],
        });
        return;
      case "convert-failed":
        endConversion(answer.id, { kind: "failed", message: answer.message, cancelled: answer.cancelled });
        return;
      case "section-line-progress":
        sectionLines.get(answer.id)?.onProgress?.({ pointsRead: Math.round(answer.fraction * 1000), totalPoints: 1000 });
        return;
      case "section-line-done":
        finishJob(sectionLines, answer.id, answer.buffer);
        return;
      case "tool-progress": {
        const progress = { pointsRead: answer.pointsRead, totalPoints: answer.totalPoints };
        tools.get(answer.id)?.onProgress?.(progress);
        rasterExports.get(answer.id)?.onProgress?.(progress);
        return;
      }
      case "tool-done":
        finishJob(tools, answer.id, {
          outputName: answer.outputName,
          pointCount: answer.pointCount,
          warnings: answer.warnings,
          dtm: answer.dtm,
        });
        return;
      case "raster-done":
        finishJob(rasterExports, answer.id, answer);
        return;
      case "section-line-failed":
      case "tool-failed":
      case "error":
        failJob(answer.id, answer.message);
        return;
    }
  }

  function failAll(message: string): void {
    activeId = null;
    const allConversions = [...conversions.values()];
    conversions.clear();
    for (const { resolve } of allConversions) resolve({ kind: "failed", message, cancelled: false });
    const error = new Error(message);
    rejectAll(sectionLines, error);
    rejectAll(tools, error);
    rejectAll(rasterExports, error);
  }

  return {
    activeId: () => activeId,
    startConversion(id, onProgress, onPreview) {
      activeId = id;
      return new Promise((resolve) => conversions.set(id, { resolve, onProgress, onPreview }));
    },
    startTool: (id, onProgress) => startJob(tools, id, onProgress),
    startSectionLine: (id, onProgress) => startJob(sectionLines, id, onProgress),
    startRasterExport: (id, onProgress) => startJob(rasterExports, id, onProgress),
    release,
    receive,
    failAll,
  };
}
