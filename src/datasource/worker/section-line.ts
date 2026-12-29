import { WasmSectionLine } from "../../wasm/pcv-wasm/pcv_wasm.js";
import type { SectionLineStartRequest } from "../web-protocol";
import { describeConversionFailure, yieldToEventLoop } from "./job";
import { scope, workerState } from "./state";

const SECTION_LINE_SLICE_MS = 30;

export async function handleSectionLineStart(request: SectionLineStartRequest): Promise<void> {
  const { id } = request;
  const fail = (message: string, cancelled: boolean) =>
    scope.postMessage({ type: "section-line-failed", id, message, cancelled });
  const openFile = workerState.openFiles.get(request.cloudId);
  if (!openFile) {
    fail("断面線の元になるレイヤーが閉じられています", false);
    return;
  }
  workerState.activeJobId = id;
  workerState.cancelRequested = false;
  let job: WasmSectionLine | null = null;
  try {
    job = new WasmSectionLine(openFile, request.line, request.request);
    while (!job.isDone()) {
      const sliceStart = performance.now();
      let fraction = 0;
      while (!job.isDone() && performance.now() - sliceStart < SECTION_LINE_SLICE_MS) {
        fraction = job.advance(openFile);
      }
      scope.postMessage({ type: "section-line-progress", id, fraction });
      if (workerState.cancelRequested) {
        fail("キャンセルされました", true);
        return;
      }
      await yieldToEventLoop();
      if (workerState.cancelRequested) {
        fail("キャンセルされました", true);
        return;
      }
      if (workerState.openFiles.get(request.cloudId) !== openFile) {
        fail("断面線の元になるレイヤーが閉じられたため、計算を中止しました", false);
        return;
      }
    }
    const bytes = job.finish();
    const buffer = bytes.buffer as ArrayBuffer;
    scope.postMessage({ type: "section-line-done", id, buffer }, [buffer]);
  } catch (err) {
    fail(describeConversionFailure(err), false);
  } finally {
    job?.free();
    if (workerState.activeJobId === id) workerState.activeJobId = null;
  }
}
