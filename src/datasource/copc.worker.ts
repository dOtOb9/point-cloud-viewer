import init, { init_panic_hook as initPanicHook } from "../wasm/pcv-wasm/pcv_wasm.js";
import { DEFAULT_MAX_POINTS_PER_NODE, type WorkerRequest } from "./web-protocol";
import { answerPreviewRequest } from "./worker-preview";
import { isReadRequest } from "./worker-recovery";
import { handleConvertMultiStart, handleConvertStart } from "./worker/convert-las";
import { handlePointFileConvertStart } from "./worker/convert-point-file";
import { describeConversionFailure } from "./worker/job";
import { handleMapTiles } from "./worker/map-tiles";
import { handleClose, handleOpen, handleReadNode, handleSectionProfile } from "./worker/open-read";
import { ParallelReadCancelledError } from "./worker/parallel-read";
import { handleRasterPreviewClose, handleRasterPreviewOpen, handleRasterPreviewRender, handleRasterStart } from "./worker/raster";
import { handleSectionLineStart } from "./worker/section-line";
import { scope, workerState } from "./worker/state";
import { handleDtmStart, handleExtractStart, handleFilterStart, handleThinStart } from "./worker/tools";

let wasmReady: Promise<void> | null = null;

function ensureWasmReady(): Promise<void> {
  wasmReady ??= init().then(initPanicHook, (err: unknown) => {
    wasmReady = null;
    throw err;
  });
  return wasmReady;
}

scope.onmessage = (event) => {
  void handleRequest(event.data);
};

async function handleRequest(request: WorkerRequest): Promise<void> {
  if (request.type === "convertCancel") {
    if (request.id === workerState.activeJobId) {
      workerState.cancelRequested = true;
      for (const { worker, reject } of workerState.decompressWorkers) {
        worker.terminate();
        reject(new ParallelReadCancelledError("キャンセルされました"));
      }
      workerState.decompressWorkers = [];
    }
    return;
  }
  try {
    await ensureWasmReady();
    switch (request.type) {
      case "open":
        handleOpen(request.id, request.cloudId, request.file);
        return;
      case "readNode":
        handleReadNode(request.id, request.key, request.generation);
        return;
      case "previewReadNode":
      case "previewDiscard": {
        const { response, transfer } = answerPreviewRequest(workerState.previews, request);
        scope.postMessage(response, transfer);
        return;
      }
      case "close":
        handleClose(request.id, request.cloudId);
        return;
      case "sectionLineStart":
        await handleSectionLineStart(request);
        return;
      case "sectionProfile":
        handleSectionProfile(request);
        return;
      case "convertStart":
        await handleConvertStart(request);
        return;
      case "convertMultiStart":
        await handleConvertMultiStart(request);
        return;
      case "pointFileConvertStart":
        await handlePointFileConvertStart(request);
        return;
      case "extractStart":
        await handleExtractStart(request);
        return;
      case "thinStart":
        await handleThinStart(request);
        return;
      case "filterStart":
        await handleFilterStart(request);
        return;
      case "dtmStart":
        await handleDtmStart(request);
        return;
      case "rasterPreviewOpen":
        await handleRasterPreviewOpen(request);
        return;
      case "rasterPreviewRender":
        handleRasterPreviewRender(request);
        return;
      case "rasterPreviewClose":
        handleRasterPreviewClose(request);
        return;
      case "mapTiles":
        handleMapTiles(request);
        return;
      case "rasterStart":
        await handleRasterStart(request);
        return;
      case "toolMergeStart":
        workerState.toolRequestIds.add(request.id);
        await handleConvertMultiStart({
          type: "convertMultiStart",
          id: request.id,
          files: request.files,
          maxPointsPerNode: DEFAULT_MAX_POINTS_PER_NODE,
          isMobile: request.isMobile,
        });
        return;
    }
  } catch (err) {
    scope.postMessage({
      type: "error",
      id: request.id,
      ok: false,
      message: describeConversionFailure(err, isReadRequest(request) ? "read" : "job"),
    });
  } finally {
    reportWasmTrap();
  }
}

function reportWasmTrap(): void {
  const during = workerState.trappedDuring;
  if (during === null) return;
  workerState.trappedDuring = null;
  scope.postMessage({ type: "wasm-trapped", during });
}
