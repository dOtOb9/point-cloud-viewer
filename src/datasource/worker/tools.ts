import { opfsScratchPoolSize, WasmDtm, WasmExtractor, WasmThinFilter } from "../../wasm/pcv-wasm/pcv_wasm.js";
import * as opfs from "../opfs";
import { DEFAULT_MAX_POINTS_PER_NODE } from "../web-protocol";
import type { DtmStartRequest, ExtractStartRequest, FilterStartRequest, ThinStartRequest } from "../web-protocol";
import { CONVERT_BATCH_SIZE, describeConversionFailure, yieldToEventLoop, type FinishResultDto } from "./job";
import { scope, workerState } from "./state";

export async function handleExtractStart(request: ExtractStartRequest): Promise<void> {
  const { id, file, filter, label } = request;
  const outcome = await opfs.withConversionLock(navigator.locks, () =>
    runExtract(id, file, filter, label),
  );
  if (outcome.kind === "busy") {
    scope.postMessage({
      type: "tool-failed",
      id,
      message: "別のタブ(またはウィンドウ)で変換が進行中です。そちらが終わるまでお待ちください。",
      cancelled: false,
    });
  }
}

async function runExtract(
  id: number,
  file: File,
  filter: ExtractStartRequest["filter"],
  label: string,
): Promise<void> {
  workerState.activeJobId = id;
  workerState.cancelRequested = false;

  const outputName = opfs.toolOutputName();
  let scratchDirName: string | null = null;
  let scratchHandles: FileSystemSyncAccessHandle[] = [];
  let outputHandle: FileSystemSyncAccessHandle | null = null;
  let extractor: WasmExtractor | null = null;
  let succeeded = false;
  const cancelled = () =>
    scope.postMessage({ type: "tool-failed", id, message: "キャンセルされました", cancelled: true });

  try {
    await opfs.cleanupStaleScratchDirsWithoutStoppingTheJob();
    const pool = await opfs.createScratchPool(opfsScratchPoolSize(), () => {});
    scratchDirName = pool.dirName;
    scratchHandles = pool.handles;
    outputHandle = await opfs.createOutputHandle(outputName);

    extractor = new WasmExtractor(
      file,
      filter,
      scratchHandles,
      outputHandle,
      outputName,
      DEFAULT_MAX_POINTS_PER_NODE,
    );

    for (;;) {
      if (workerState.cancelRequested) {
        cancelled();
        return;
      }
      const result = extractor.feed(CONVERT_BATCH_SIZE) as {
        points_scanned: number;
        candidate_points: number;
        done: boolean;
      };
      scope.postMessage({
        type: "tool-progress",
        id,
        pointsRead: result.points_scanned,
        totalPoints: result.candidate_points,
      });
      if (result.done) break;
      await yieldToEventLoop();
    }
    if (workerState.cancelRequested) {
      cancelled();
      return;
    }

    let finishResult: FinishResultDto;
    try {
      finishResult = extractor.finish() as FinishResultDto;
    } finally {
      extractor = null;
    }
    if (workerState.cancelRequested) {
      cancelled();
      return;
    }

    await opfs.writeToolOutputMeta(outputName, label);
    succeeded = true;
    scope.postMessage({
      type: "tool-done",
      id,
      outputName,
      pointCount: finishResult.point_count,
      warnings: finishResult.warnings ?? [],
    });
  } catch (err) {
    scope.postMessage({
      type: "tool-failed",
      id,
      message: describeConversionFailure(err),
      cancelled: false,
    });
  } finally {
    extractor?.free();
    opfs.closeHandles(scratchHandles);
    if (outputHandle) opfs.closeHandles([outputHandle]);
    if (scratchDirName) await opfs.removeScratchDir(scratchDirName);
    if (!succeeded) {
      await opfs.removeOutputFile(outputName);
    }
    if (workerState.activeJobId === id) workerState.activeJobId = null;
  }
}

export async function handleThinStart(request: ThinStartRequest): Promise<void> {
  const { id, file, label } = request;
  await handleThinFilter(id, label, (scratchHandles, outputHandle, outputName) =>
    WasmThinFilter.forThin(file, request.request, scratchHandles, outputHandle, outputName, DEFAULT_MAX_POINTS_PER_NODE),
  );
}

export async function handleFilterStart(request: FilterStartRequest): Promise<void> {
  const { id, file, label } = request;
  await handleThinFilter(id, label, (scratchHandles, outputHandle, outputName) =>
    WasmThinFilter.forFilter(file, request.request, scratchHandles, outputHandle, outputName, DEFAULT_MAX_POINTS_PER_NODE),
  );
}

async function handleThinFilter(
  id: number,
  label: string,
  create: (
    scratchHandles: FileSystemSyncAccessHandle[],
    outputHandle: FileSystemSyncAccessHandle,
    outputName: string,
  ) => WasmThinFilter,
): Promise<void> {
  const outcome = await opfs.withConversionLock(navigator.locks, () => runThinFilter(id, label, create));
  if (outcome.kind === "busy") {
    scope.postMessage({
      type: "tool-failed",
      id,
      message: "別のタブ(またはウィンドウ)で変換が進行中です。そちらが終わるまでお待ちください。",
      cancelled: false,
    });
  }
}

async function runThinFilter(
  id: number,
  label: string,
  create: (
    scratchHandles: FileSystemSyncAccessHandle[],
    outputHandle: FileSystemSyncAccessHandle,
    outputName: string,
  ) => WasmThinFilter,
): Promise<void> {
  workerState.activeJobId = id;
  workerState.cancelRequested = false;

  const outputName = opfs.toolOutputName();
  let scratchDirName: string | null = null;
  let scratchHandles: FileSystemSyncAccessHandle[] = [];
  let outputHandle: FileSystemSyncAccessHandle | null = null;
  let job: WasmThinFilter | null = null;
  let succeeded = false;
  const cancelled = () =>
    scope.postMessage({ type: "tool-failed", id, message: "キャンセルされました", cancelled: true });

  try {
    await opfs.cleanupStaleScratchDirsWithoutStoppingTheJob();
    const pool = await opfs.createScratchPool(opfsScratchPoolSize(), () => {});
    scratchDirName = pool.dirName;
    scratchHandles = pool.handles;
    outputHandle = await opfs.createOutputHandle(outputName);

    job = create(scratchHandles, outputHandle, outputName);

    for (;;) {
      if (workerState.cancelRequested) {
        cancelled();
        return;
      }
      const step = job.advance() as { points_read: number; total_points: number; points_kept: number; done: boolean };
      scope.postMessage({ type: "tool-progress", id, pointsRead: step.points_read, totalPoints: step.total_points });
      if (step.done) break;
      await yieldToEventLoop();
    }
    if (workerState.cancelRequested) {
      cancelled();
      return;
    }

    let finishResult: FinishResultDto;
    try {
      finishResult = job.finish() as FinishResultDto;
    } finally {
      job = null;
    }
    if (workerState.cancelRequested) {
      cancelled();
      return;
    }

    await opfs.writeToolOutputMeta(outputName, label);
    succeeded = true;
    scope.postMessage({
      type: "tool-done",
      id,
      outputName,
      pointCount: finishResult.point_count,
      warnings: finishResult.warnings ?? [],
    });
  } catch (err) {
    scope.postMessage({
      type: "tool-failed",
      id,
      message: describeConversionFailure(err),
      cancelled: false,
    });
  } finally {
    job?.free();
    opfs.closeHandles(scratchHandles);
    if (outputHandle) opfs.closeHandles([outputHandle]);
    if (scratchDirName) await opfs.removeScratchDir(scratchDirName);
    if (!succeeded) {
      await opfs.removeOutputFile(outputName);
    }
    if (workerState.activeJobId === id) workerState.activeJobId = null;
  }
}

export async function handleDtmStart(request: DtmStartRequest): Promise<void> {
  const { id, file, label } = request;
  const outcome = await opfs.withConversionLock(navigator.locks, () => runDtm(id, label, file, request));
  if (outcome.kind === "busy") {
    scope.postMessage({
      type: "tool-failed",
      id,
      message: "別のタブ(またはウィンドウ)で変換が進行中です。そちらが終わるまでお待ちください。",
      cancelled: false,
    });
  }
}

async function runDtm(id: number, label: string, file: File, request: DtmStartRequest): Promise<void> {
  workerState.activeJobId = id;
  workerState.cancelRequested = false;

  const outputName = opfs.toolOutputName();
  let scratchDirName: string | null = null;
  let scratchHandles: FileSystemSyncAccessHandle[] = [];
  let outputHandle: FileSystemSyncAccessHandle | null = null;
  let job: WasmDtm | null = null;
  let succeeded = false;
  const cancelled = () =>
    scope.postMessage({ type: "tool-failed", id, message: "キャンセルされました", cancelled: true });

  try {
    await opfs.cleanupStaleScratchDirsWithoutStoppingTheJob();
    const pool = await opfs.createScratchPool(opfsScratchPoolSize(), () => {});
    scratchDirName = pool.dirName;
    scratchHandles = pool.handles;
    outputHandle = await opfs.createOutputHandle(outputName);

    job = new WasmDtm(file, request.request, scratchHandles, outputHandle, outputName, DEFAULT_MAX_POINTS_PER_NODE);

    for (;;) {
      if (workerState.cancelRequested) {
        cancelled();
        return;
      }
      const step = job.advance() as { fraction: number; done: boolean };
      scope.postMessage({ type: "tool-progress", id, pointsRead: Math.round(step.fraction * 1000), totalPoints: 1000 });
      if (step.done) break;
      await yieldToEventLoop();
    }
    if (workerState.cancelRequested) {
      cancelled();
      return;
    }

    const finishResult = job.finish() as FinishResultDto;
    if (workerState.cancelRequested) {
      cancelled();
      return;
    }
    const info = job.info() as {
      width: number;
      height: number;
      cell_size: number;
      tin_points: number;
      tin_triangles: number;
      ground_points: number;
      warnings: string[];
    };
    const geotiff = request.request.output.geotiff ? job.geotiff() : null;
    const landxml = request.request.output.landxml ? job.landxml(Date.now() / 1000) : null;

    await opfs.writeToolOutputMeta(outputName, label);
    succeeded = true;
    const transfer: ArrayBuffer[] = [];
    if (geotiff) transfer.push(geotiff.buffer as ArrayBuffer);
    if (landxml) transfer.push(landxml.buffer as ArrayBuffer);
    scope.postMessage(
      {
        type: "tool-done",
        id,
        outputName,
        pointCount: finishResult.point_count,
        warnings: finishResult.warnings ?? [],
        dtm: {
          geotiff,
          landxml,
          width: info.width,
          height: info.height,
          cellSize: info.cell_size,
          tinPoints: info.tin_points,
          tinTriangles: info.tin_triangles,
          groundPoints: info.ground_points,
        },
      },
      transfer,
    );
  } catch (err) {
    scope.postMessage({ type: "tool-failed", id, message: describeConversionFailure(err), cancelled: false });
  } finally {
    job?.free();
    opfs.closeHandles(scratchHandles);
    if (outputHandle) opfs.closeHandles([outputHandle]);
    if (scratchDirName) await opfs.removeScratchDir(scratchDirName);
    if (!succeeded) {
      await opfs.removeOutputFile(outputName);
    }
    if (workerState.activeJobId === id) workerState.activeJobId = null;
  }
}
