import type { WorkerLike } from "./recovering-worker";
import { createRunningJobs, failAllJobs, receiveJobAnswer, type RunningJobs } from "./web-running-jobs";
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
      activeJobId: () => jobs.activeId,
      onUnrequestedAnswer: (answer) => receiveJobAnswer(jobs, answer),
      onCrashed: (message) => failAllJobs(jobs, message),
    }),
    jobs,
    openingClouds: new Map(),
    nextRequestId: () => nextId++,
  };
}

export function openInProcessing(processing: Processing, cloudId: number, file: File): Promise<unknown> {
  const alreadyOpening = processing.openingClouds.get(cloudId);
  if (alreadyOpening && processing.worker.reopenFailureOf(cloudId) === null) return alreadyOpening;

  const opening = processing.worker.send({ type: "open", id: processing.nextRequestId(), cloudId, file });
  processing.openingClouds.set(cloudId, opening);
  opening.catch(() => processing.openingClouds.delete(cloudId));
  return opening;
}

export async function closeInProcessing(processing: Processing, cloudId: number): Promise<void> {
  if (!processing.openingClouds.delete(cloudId)) return;
  const response = await processing.worker.send({ type: "close", id: processing.nextRequestId(), cloudId });
  expectAnswer(response, "close-result", "close");
}

export function cancelActiveJob(processing: Processing): void {
  const activeId = processing.jobs.activeId;
  if (activeId === null) return;
  processing.worker.post({ type: "convertCancel", id: activeId });
}
