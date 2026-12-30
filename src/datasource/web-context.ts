import { buildConvertCancelRequest } from "./web-protocol";
import type { WorkerRequest, WorkerResponse } from "./web-protocol";
import type { RunningJobs } from "./web-running-jobs";
import type { WorkerConnection } from "./worker-connection";

export interface WebContext {
  processingWorker: WorkerConnection;
  jobs: RunningJobs;
  nextRequestId(): number;
  registerFile(file: File): string;
  registeredFile(path: string): File | undefined;
}

export function askProcessing(ctx: WebContext, request: WorkerRequest): Promise<WorkerResponse> {
  return ctx.processingWorker.send(request, ctx.jobs.activeId());
}

export function cancelActiveJob(ctx: WebContext): void {
  const activeId = ctx.jobs.activeId();
  if (activeId === null) return;
  ctx.processingWorker.post(buildConvertCancelRequest(activeId), activeId);
}
