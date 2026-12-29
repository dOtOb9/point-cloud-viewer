import type { TrappedDuring, WorkerRequest } from "./web-protocol";

const READ_REQUEST_TYPES: ReadonlySet<WorkerRequest["type"]> = new Set<WorkerRequest["type"]>([
  "open",
  "readNode",
  "mapTiles",
  "previewReadNode",
  "previewDiscard",
  "sectionProfile",
  "rasterPreviewRender",
  "rasterPreviewClose",
  "close",
]);

export function isReadRequest(request: WorkerRequest): boolean {
  return READ_REQUEST_TYPES.has(request.type);
}

export function isWasmTrap(err: unknown): boolean {
  if (err instanceof WebAssembly.RuntimeError) return true;
  const message = err instanceof Error ? err.message : String(err);
  return /unreachable/i.test(message) || /RuntimeError/i.test(message);
}

export function needsFreshWorker(request: WorkerRequest, trapped: TrappedDuring | null, activeJobId: number | null): boolean {
  if (trapped === null || request.type === "convertCancel") return false;
  const anotherJobIsRunning = activeJobId !== null && activeJobId !== request.id;
  if (anotherJobIsRunning) return false;
  return trapped === "read" || !isReadRequest(request);
}
