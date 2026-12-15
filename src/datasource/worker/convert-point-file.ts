import { opfsScratchPoolSize, WasmPointFileConverter } from "../../wasm/pcv-wasm/pcv_wasm.js";
import type { ConversionStageBreakdownDto } from "../conversion-dto";
import * as opfs from "../opfs";
import type { PointFileConvertStartRequest, PointFileFormat } from "../web-protocol";
import { reportPreparing, suggestedFileNameFor } from "./convert-progress";
import { CONVERT_BATCH_SIZE, describeConversionFailure, yieldToEventLoop } from "./job";
import { scope, workerState } from "./state";

interface PointFileFeedResultDto {
  points_read: number;
  total_points: number;
  done: boolean;
}

interface PointFileFinishResultDto {
  point_count: number;
  stage_timings: ConversionStageBreakdownDto;
  warnings?: string[];
}

export async function handlePointFileConvertStart(request: PointFileConvertStartRequest): Promise<void> {
  const { id, files, formats, maxPointsPerNode } = request;
  reportPreparing(id, { step: "acquiring_lock" });
  const outcome = await opfs.withConversionLock(navigator.locks, () =>
    runPointFileConversion(id, files, formats, maxPointsPerNode),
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

async function runPointFileConversion(
  id: number,
  files: File[],
  formats: PointFileFormat[],
  maxPointsPerNode: number,
): Promise<void> {
  workerState.activeJobId = id;
  workerState.cancelRequested = false;

  const isMulti = files.length > 1;
  const fingerprints = files.map((f) => ({ name: f.name, size: f.size, lastModified: f.lastModified }));
  const outputName = isMulti ? opfs.outputFileNameForMulti(fingerprints) : opfs.outputFileNameFor(fingerprints[0]);
  const startedAt = performance.now();
  const elapsedSecs = () => (performance.now() - startedAt) / 1000;

  let scratchDirName: string | null = null;
  let scratchHandles: FileSystemSyncAccessHandle[] = [];
  let outputHandle: FileSystemSyncAccessHandle | null = null;
  let converter: WasmPointFileConverter | null = null;
  let succeeded = false;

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
    converter = new WasmPointFileConverter(formats, files, scratchHandles, outputHandle, outputName, maxPointsPerNode);

    const totalPoints = converter.totalPoints();
    for (;;) {
      if (workerState.cancelRequested) {
        scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
        return;
      }
      const result = converter.feed(CONVERT_BATCH_SIZE) as PointFileFeedResultDto;
      scope.postMessage({
        type: "convert-progress",
        id,
        progress: {
          phase: "reading",
          points_read: result.points_read,
          total_points: totalPoints,
          elapsed_secs: elapsedSecs(),
        },
      });
      if (result.done) break;
      await yieldToEventLoop();
    }

    if (workerState.cancelRequested) {
      scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
      return;
    }

    scope.postMessage({
      type: "convert-progress",
      id,
      progress: { phase: "post_processing", elapsed_secs: elapsedSecs() },
    });
    let finishResult: PointFileFinishResultDto;
    try {
      finishResult = converter.finish() as PointFileFinishResultDto;
    } finally {
      converter = null;
    }

    if (workerState.cancelRequested) {
      scope.postMessage({ type: "convert-failed", id, message: "キャンセルされました", cancelled: true });
      return;
    }

    if (isMulti) {
      await opfs.writeMultiCacheMeta(fingerprints, outputName);
    } else {
      await opfs.writeCacheMeta(fingerprints[0], outputName);
    }
    succeeded = true;
    const sortedNames = files.map((f) => f.name).sort();
    scope.postMessage({
      type: "convert-done",
      id,
      outputName,
      suggestedFileName: isMulti
        ? `${opfs.multiDisplayNameFor(sortedNames)}.copc.laz`
        : suggestedFileNameFor(files[0].name),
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
