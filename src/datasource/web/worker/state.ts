import type { WasmCopcFile, WasmRasterPreview } from "../../../wasm/pcv-wasm/pcv_wasm.js";
import type { TrappedDuring, WorkerRequest, WorkerResponse } from "../web-protocol";
import { createWorkerPreviews } from "./worker-preview";
import { translateForTool } from "./worker-tool-messages";

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}
const rawScope = self as unknown as WorkerScope;

export const workerState = {
  openFiles: new Map<number, WasmCopcFile>(),
  previews: createWorkerPreviews(),
  rasterPreviews: new Map<number, WasmRasterPreview>(),
  toolRequestIds: new Set<number>(),
  activeJobId: null as number | null,
  cancelRequested: false,
  cancelledBeforeStart: new Set<number>(),
  trappedDuring: null as TrappedDuring | null,
  decompressWorkers: [] as Array<{ worker: Worker; reject: (err: Error) => void }>,
};

export function beginJob(id: number): void {
  workerState.activeJobId = id;
  workerState.cancelRequested = workerState.cancelledBeforeStart.delete(id);
}

export function cancelJob(id: number): void {
  if (id === workerState.activeJobId) workerState.cancelRequested = true;
  else workerState.cancelledBeforeStart.add(id);
}

export const scope = {
  set onmessage(handler: WorkerScope["onmessage"]) {
    rawScope.onmessage = handler;
  },
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void {
    const translated = translateForTool(message, workerState.toolRequestIds);
    if (translated) rawScope.postMessage(translated, transfer);
  },
};
