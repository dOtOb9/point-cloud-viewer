import { RecoveringWorker, type WorkerAnswer, type WorkerLike } from "./recovering-worker";
import { StaleNodeRequestError } from "./stale-node-error";
import type { WorkerRequest, WorkerResponse } from "./web-protocol";

class WorkerReplacedError extends Error {}

export async function staleIfReplaced(key: string, read: Promise<WorkerResponse>): Promise<WorkerResponse> {
  try {
    return await read;
  } catch (e) {
    if (e instanceof WorkerReplacedError) throw new StaleNodeRequestError(key);
    throw e;
  }
}

export interface WorkerConnectionEvents {
  onUnrequestedAnswer(answer: WorkerAnswer): void;
  onCrashed(message: string): void;
}

interface WaitingRequest {
  resolve: (response: WorkerResponse) => void;
  reject: (error: Error) => void;
}

export function rejectAll(waiting: Map<number, { reject: (error: Error) => void }>, error: Error): void {
  const all = [...waiting.values()];
  waiting.clear();
  for (const { reject } of all) reject(error);
}

export function expectAnswer<T extends WorkerResponse["type"]>(
  response: WorkerResponse,
  type: T,
  caller: string,
): Extract<WorkerResponse, { type: T }> {

  if (response.type !== type) {
    throw new Error(`${caller}()に対して予期しない応答: ${response.type}`);
  }

  return response as Extract<WorkerResponse, { type: T }>;
}

export class WorkerConnection {
  private readonly worker: RecoveringWorker;
  private readonly waiting = new Map<number, WaitingRequest>();

  constructor(
    createWorker: () => WorkerLike,
    private readonly events: WorkerConnectionEvents,
  ) {
    this.worker = new RecoveringWorker(createWorker, {
      onAnswer: (answer) => this.receive(answer),
      onCrashed: (message) => {
        rejectAll(this.waiting, new Error(message));
        events.onCrashed(message);
      },
      onReplaced: () => rejectAll(this.waiting, new WorkerReplacedError("Worker を作り直したため中断しました。もう一度お試しください")),
    });
  }

  startEarly(): void {
    this.worker.startEarly();
  }

  post(request: WorkerRequest, activeJobId: number | null): void {
    this.worker.post(request, activeJobId);
  }

  send(request: WorkerRequest, activeJobId: number | null = null): Promise<WorkerResponse> {
    return new Promise((resolve, reject) => {
      this.worker.post(request, activeJobId);
      this.waiting.set(request.id, { resolve, reject });
    });
  }

  replaceIfTrapped(activeJobId: number | null): void {
    this.worker.replaceIfTrapped(activeJobId);
  }

  reopenFailureOf(cloudId: number): string | null {
    return this.worker.reopenFailureOf(cloudId);
  }

  private receive(answer: WorkerAnswer): void {
    const waiting = this.waiting.get(answer.id);
    if (!waiting) {
      this.events.onUnrequestedAnswer(answer);
      return;
    }
    this.waiting.delete(answer.id);
    if (answer.type === "error") waiting.reject(new Error(answer.message));
    else waiting.resolve(answer);
  }
}
