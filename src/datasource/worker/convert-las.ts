import { inspectLasHeaderSummary, opfsScratchPoolSize, WasmConverter } from "../../wasm/pcv-wasm/pcv_wasm.js";
import type { ConversionPreviewDto } from "../conversion-preview";
import { decompressWorkerCountFor } from "../decompress-partition";
import * as opfs from "../opfs";
import type { ConvertMultiStartRequest, ConvertStartRequest } from "../web-protocol";
import { flushAfterFailure, NO_PREVIEW_PUBLISHER, startConversionPreview } from "../worker-preview";
import { reportPreparing, suggestedFileNameFor } from "./convert-progress";
import { CONVERT_BATCH_SIZE, describeConversionFailure, yieldToEventLoop, type FinishResultDto } from "./job";
import { runParallelReadPhase } from "./parallel-read";
import { scope, workerState } from "./state";

interface FeedResultDto {
  points_read: number;
  total_points: number;
  done: boolean;
}

export async function handleConvertStart(request: ConvertStartRequest): Promise<void> {
  const { id } = request;
  reportPreparing(id, { step: "acquiring_lock" });
  const outcome = await opfs.withConversionLock(navigator.locks, () => runConversion(request));
  if (outcome.kind === "busy") {
    scope.postMessage({
      type: "convert-failed",
      id,
      message: "別のタブ(またはウィンドウ)で変換が進行中です。そちらが終わるまでお待ちください。",
      cancelled: false,
    });
  }
}

async function runConversion(request: ConvertStartRequest): Promise<void> {
  const { id, file, maxPointsPerNode, isMobile, previewPointCap } = request;
  workerState.activeJobId = id;
  workerState.cancelRequested = false;

  const fingerprint = { name: file.name, size: file.size, lastModified: file.lastModified };
  const outputName = opfs.outputFileNameFor(fingerprint);
  const startedAt = performance.now();
  const elapsedSecs = () => (performance.now() - startedAt) / 1000;

  let scratchDirName: string | null = null;
  let scratchHandles: FileSystemSyncAccessHandle[] = [];
  let outputHandle: FileSystemSyncAccessHandle | null = null;
  let converter: WasmConverter | null = null;
  let succeeded = false;
  let preview = NO_PREVIEW_PUBLISHER;

  try {
    reportPreparing(id, { step: "cleaning_stale_scratch" });
    await opfs.cleanupStaleScratchDirsWithoutStoppingTheJob();

    const poolSize = opfsScratchPoolSize();
    const pool = await opfs.createScratchPool(poolSize, (opened, total) => {
      reportPreparing(id, { step: "opening_scratch_files", opened, total });
    });
    scratchDirName = pool.dirName;
    scratchHandles = pool.handles;
    reportPreparing(id, { step: "opening_output_file" });
    outputHandle = await opfs.createOutputHandle(outputName);

    reportPreparing(id, { step: "reading_header" });
    converter = new WasmConverter(file, scratchHandles, outputHandle, outputName, maxPointsPerNode);

    const sendPreview = (dto: ConversionPreviewDto) => scope.postMessage({ type: "convert-preview", id, preview: dto });
    preview = startConversionPreview(workerState.previews, converter, id, previewPointCap, sendPreview, () => performance.now());
    const totalPoints = converter.totalPoints();
    const workerCount = decompressWorkerCountFor(totalPoints, {
      hardwareConcurrency:
        typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined,
      isMobile,
    });
    const reportReadingProgress = (pointsRead: number) => {
      preview.afterBatch();
      scope.postMessage({
        type: "convert-progress",
        id,
        progress: { phase: "reading", points_read: pointsRead, total_points: totalPoints, elapsed_secs: elapsedSecs() },
      });
    };

    if (workerCount > 1) {
      const reportWorkerStarting = (started: number) => {
        reportPreparing(id, { step: "starting_decompress_workers", started, total: workerCount });
      };
      const outcome = await runParallelReadPhase(
        converter,
        file,
        totalPoints,
        workerCount,
        reportReadingProgress,
        reportWorkerStarting,
      );
      if (outcome === "cancelled") {
        scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
        return;
      }
    } else {
      for (;;) {
        if (workerState.cancelRequested) {
          scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
          return;
        }
        const result = converter.feed(CONVERT_BATCH_SIZE) as FeedResultDto;
        reportReadingProgress(result.points_read);
        if (result.done) break;
        await yieldToEventLoop();
      }
    }

    if (workerState.cancelRequested) {
      scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
      return;
    }
    preview.flush();

    scope.postMessage({
      type: "convert-progress",
      id,
      progress: { phase: "post_processing", elapsed_secs: elapsedSecs() },
    });
    let finishResult: FinishResultDto;
    try {
      finishResult = converter.finish() as FinishResultDto;
    } finally {
      converter = null;
    }

    if (workerState.cancelRequested) {
      scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
      return;
    }

    await opfs.writeCacheMeta(fingerprint, outputName);
    succeeded = true;
    scope.postMessage({
      type: "convert-done",
      id,
      outputName,
      suggestedFileName: suggestedFileNameFor(file.name),
      pointCount: finishResult.point_count,
      stageTimings: finishResult.stage_timings,
      warnings: finishResult.warnings ?? [],
    });
  } catch (err) {
    flushAfterFailure(preview);
    scope.postMessage({
      type: "convert-failed",
      id,
      message: describeConversionFailure(err),
      cancelled: false,
    });
  } finally {
    workerState.previews.markEnded(id);
    converter?.free();
    opfs.closeHandles(scratchHandles);
    if (outputHandle) opfs.closeHandles([outputHandle]);
    if (scratchDirName) await opfs.removeScratchDir(scratchDirName);
    if (!succeeded) {
      await opfs.removeOutputFile(outputName);
    }
    if (workerState.activeJobId === id) workerState.activeJobId = null;
  }
}

interface HeaderSummaryDto {
  declared_points: number;
  layout_key: string;
  crs_label: string;
  file_size_bytes: number;
}

export async function handleConvertMultiStart(request: ConvertMultiStartRequest): Promise<void> {
  const { id, files, maxPointsPerNode, isMobile } = request;
  reportPreparing(id, { step: "acquiring_lock" });
  const outcome = await opfs.withConversionLock(navigator.locks, () =>
    runMultiConversion(id, files, maxPointsPerNode, isMobile),
  );
  if (outcome.kind === "busy") {
    scope.postMessage({
      type: "convert-failed",
      id,
      message: "別のタブ(またはウィンドウ)で変換が進行中です。そちらが終わるまでお待ちください。",
      cancelled: false,
    });
  }
}

async function runMultiConversion(
  id: number,
  files: File[],
  maxPointsPerNode: number,
  isMobile: boolean,
): Promise<void> {
  workerState.activeJobId = id;
  workerState.cancelRequested = false;

  const fingerprints = files.map((f) => ({ name: f.name, size: f.size, lastModified: f.lastModified }));
  const outputName = opfs.outputFileNameForMulti(fingerprints);
  const startedAt = performance.now();
  const elapsedSecs = () => (performance.now() - startedAt) / 1000;

  let scratchDirName: string | null = null;
  let scratchHandles: FileSystemSyncAccessHandle[] = [];
  let outputHandle: FileSystemSyncAccessHandle | null = null;
  let converter: WasmConverter | null = null;
  let succeeded = false;

  try {
    reportPreparing(id, { step: "cleaning_stale_scratch" });
    await opfs.cleanupStaleScratchDirsWithoutStoppingTheJob();

    reportPreparing(id, { step: "reading_header" });
    const summaries: HeaderSummaryDto[] = files.map(
      (file) => inspectLasHeaderSummary(file) as HeaderSummaryDto,
    );
    const first = summaries[0];
    const NO_CRS = "Missing";
    const firstKnownCrs = summaries.findIndex((s) => s.crs_label !== NO_CRS);
    for (let i = 1; i < summaries.length; i++) {
      if (summaries[i].layout_key !== first.layout_key) {
        throw new Error(
          `${files[i].name}: 点フォーマットが${files[0].name}と異なるため、まとめて変換できません`,
        );
      }
      if (
        summaries[i].crs_label !== NO_CRS &&
        firstKnownCrs >= 0 &&
        summaries[i].crs_label !== summaries[firstKnownCrs].crs_label
      ) {
        throw new Error(
          `${files[i].name}: CRS(座標系)が${files[firstKnownCrs].name}と異なるため、まとめて変換できません`,
        );
      }
    }
    const totalPoints = summaries.reduce((sum, s) => sum + s.declared_points, 0);
    const totalFileSizeBytes = summaries.reduce((sum, s) => sum + s.file_size_bytes, 0);

    const poolSize = opfsScratchPoolSize();
    const pool = await opfs.createScratchPool(poolSize, (opened, total) => {
      reportPreparing(id, { step: "opening_scratch_files", opened, total });
    });
    scratchDirName = pool.dirName;
    scratchHandles = pool.handles;
    reportPreparing(id, { step: "opening_output_file" });
    outputHandle = await opfs.createOutputHandle(outputName);

    converter = new WasmConverter(files[0], scratchHandles, outputHandle, outputName, maxPointsPerNode);
    converter.setDeclaredTotals(totalPoints, totalFileSizeBytes);

    let pointsCompletedBeforeCurrentFile = 0;
    const reportReadingProgress = (pointsReadInCurrentFile: number) => {
      scope.postMessage({
        type: "convert-progress",
        id,
        progress: {
          phase: "reading",
          points_read: pointsCompletedBeforeCurrentFile + pointsReadInCurrentFile,
          total_points: totalPoints,
          elapsed_secs: elapsedSecs(),
        },
      });
    };

    for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
      if (fileIndex > 0) {
        converter.openNextFile(files[fileIndex]);
      }
      const fileTotalPoints = summaries[fileIndex].declared_points;
      const workerCount = decompressWorkerCountFor(fileTotalPoints, {
        hardwareConcurrency:
          typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined,
        isMobile,
      });

      if (workerCount > 1) {
        const reportWorkerStarting = (started: number) => {
          reportPreparing(id, { step: "starting_decompress_workers", started, total: workerCount });
        };
        const phaseOutcome = await runParallelReadPhase(
          converter,
          files[fileIndex],
          fileTotalPoints,
          workerCount,
          reportReadingProgress,
          reportWorkerStarting,
        );
        if (phaseOutcome === "cancelled") {
          scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
          return;
        }
      } else {
        for (;;) {
          if (workerState.cancelRequested) {
            scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
            return;
          }
          const result = converter.feed(CONVERT_BATCH_SIZE) as FeedResultDto;
          reportReadingProgress(result.points_read - pointsCompletedBeforeCurrentFile);
          if (result.done) break;
          await yieldToEventLoop();
        }
      }

      if (workerState.cancelRequested) {
        scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
        return;
      }
      pointsCompletedBeforeCurrentFile += fileTotalPoints;
    }

    scope.postMessage({
      type: "convert-progress",
      id,
      progress: { phase: "post_processing", elapsed_secs: elapsedSecs() },
    });
    let finishResult: FinishResultDto;
    try {
      finishResult = converter.finish() as FinishResultDto;
    } finally {
      converter = null;
    }

    if (workerState.cancelRequested) {
      scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
      return;
    }

    await opfs.writeMultiCacheMeta(fingerprints, outputName);
    succeeded = true;
    const sortedNames = files.map((f) => f.name).sort();
    scope.postMessage({
      type: "convert-done",
      id,
      outputName,
      suggestedFileName: `${opfs.multiDisplayNameFor(sortedNames)}.copc.laz`,
      pointCount: finishResult.point_count,
      stageTimings: finishResult.stage_timings,
      warnings: finishResult.warnings ?? [],
    });
  } catch (err) {
    scope.postMessage({
      type: "convert-failed",
      id,
      message: describeConversionFailure(err),
      cancelled: false,
    });
  } finally {
    converter?.free();
    opfs.closeHandles(scratchHandles);
    if (outputHandle) opfs.closeHandles([outputHandle]);
    if (scratchDirName) await opfs.removeScratchDir(scratchDirName);
    if (!succeeded) {
      await opfs.removeOutputFile(outputName);
    }
    if (workerState.activeJobId === id) workerState.activeJobId = null;
  }
}
