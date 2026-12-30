import type { WorkerLike } from "./recovering-worker";
import {
  buildCloseRequest,
  buildConvertCancelRequest,
  buildOpenRequest,
  type WorkerRequest,
  type WorkerResponse,
} from "./web-protocol";
import { createRunningJobs, type RunningJobs } from "./web-running-jobs";
import { expectAnswer, WorkerConnection } from "./worker-connection";

export interface Processing {
  worker: WorkerConnection;
  jobs: RunningJobs;
  openingClouds: Map<number, Promise<unknown>>;
  nextRequestId(): number;
}

export function createProcessing(createWorker: () => WorkerLike): Processing {
  const jobs = createRunningJobs();
  let nextId = 1;
  return {
    worker: new WorkerConnection(createWorker, {
      onUnrequestedAnswer: (answer) => jobs.receive(answer),
      onCrashed: (message) => jobs.failAll(message),
    }),
    jobs,
    openingClouds: new Map(),
    nextRequestId: () => nextId++,
  };
}

export function askProcessing(processing: Processing, request: WorkerRequest): Promise<WorkerResponse> {
  return processing.worker.send(request, processing.jobs.activeId());
}

export function openInProcessing(processing: Processing, cloudId: number, file: File): Promise<unknown> {
  const alreadyOpening = processing.openingClouds.get(cloudId);
  if (alreadyOpening && processing.worker.reopenFailureOf(cloudId) === null) return alreadyOpening;

  const opening = askProcessing(processing, buildOpenRequest(processing.nextRequestId(), cloudId, file));
  processing.openingClouds.set(cloudId, opening);
  opening.catch(() => processing.openingClouds.delete(cloudId));
  return opening;
}

export async function closeInProcessing(processing: Processing, cloudId: number): Promise<void> {
  if (!processing.openingClouds.delete(cloudId)) return;
  const response = await askProcessing(processing, buildCloseRequest(processing.nextRequestId(), cloudId));
  expectAnswer(response, "close-result", "close");
}

export function cancelActiveJob(processing: Processing): void {
  const activeId = processing.jobs.activeId();
  if (activeId === null) return;
  processing.worker.post(buildConvertCancelRequest(activeId), activeId);
}
