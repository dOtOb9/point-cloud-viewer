import { WasmRasterizer, WasmRasterPreview } from "../../wasm/pcv-wasm/pcv_wasm.js";
import type { RasterPreviewInfo } from "../raster";
import type { RasterPreviewCloseRequest, RasterPreviewOpenRequest, RasterPreviewRenderRequest, RasterStartRequest } from "../web-protocol";
import { CONVERT_BATCH_SIZE, describeConversionFailure, yieldToEventLoop } from "./job";
import { scope, workerState } from "./state";

export async function handleRasterPreviewOpen(request: RasterPreviewOpenRequest): Promise<void> {
  const preview = new WasmRasterPreview(request.file);
  try {
    for (;;) {
      const result = preview.feed(CONVERT_BATCH_SIZE) as { done: boolean };
      if (result.done) break;
      await yieldToEventLoop();
    }
    const info = preview.info() as RasterPreviewInfo;
    workerState.rasterPreviews.set(request.id, preview);
    scope.postMessage({ type: "raster-preview-open-result", id: request.id, info });
  } catch (err) {
    preview.free();
    throw err;
  }
}

export function handleRasterPreviewRender(request: RasterPreviewRenderRequest): void {
  const preview = workerState.rasterPreviews.get(request.sessionId);
  if (!preview) throw new Error("ラスタ化のウィンドウが閉じられています");
  const bytes = preview.render(request.options);
  const buffer = bytes.buffer as ArrayBuffer;
  scope.postMessage({ type: "raster-preview-image", id: request.id, buffer }, [buffer]);
}

export function handleRasterPreviewClose(request: RasterPreviewCloseRequest): void {
  workerState.rasterPreviews.get(request.sessionId)?.free();
  workerState.rasterPreviews.delete(request.sessionId);
  scope.postMessage({ type: "raster-preview-closed", id: request.id });
}

export async function handleRasterStart(request: RasterStartRequest): Promise<void> {
  const { id, file, options } = request;
  workerState.activeJobId = id;
  workerState.cancelRequested = false;
  let rasterizer: WasmRasterizer | null = null;
  try {
    rasterizer = new WasmRasterizer(file, options);
    for (;;) {
      if (workerState.cancelRequested) {
        scope.postMessage({ type: "tool-failed", id, message: "キャンセルされました", cancelled: true });
        return;
      }
      const result = rasterizer.feed(CONVERT_BATCH_SIZE) as {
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
    const geotiff = rasterizer.geotiff();
    const info = rasterizer.info() as { width: number; height: number; warnings: string[] };
    scope.postMessage(
      { type: "raster-done", id, geotiff, width: info.width, height: info.height, warnings: info.warnings },
      [geotiff.buffer],
    );
  } catch (err) {
    scope.postMessage({ type: "tool-failed", id, message: describeConversionFailure(err), cancelled: false });
  } finally {
    rasterizer?.free();
    if (workerState.activeJobId === id) workerState.activeJobId = null;
  }
}
