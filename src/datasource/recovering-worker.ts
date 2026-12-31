import type { OpenRequest, TrappedDuring, WasmTrappedMessage, WorkerRequest, WorkerResponse } from "./web-protocol";
import { needsFreshWorker } from "./worker-recovery";

export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror?: ((event: ErrorEvent) => void) | null;
  onmessageerror?: ((event: MessageEvent) => void) | null;
  terminate?(): void;
}

export type WorkerAnswer = Exclude<WorkerResponse, WasmTrappedMessage>;

export interface RecoveringWorkerOptions {
  activeJobId(): number | null;
  onAnswer(answer: WorkerAnswer): void;
  onCrashed(message: string): void;
  onReplaced(): void;
}

export class RecoveringWorker {
  private worker: WorkerLike | null = null;
  private trapped: TrappedDuring | null = null;
  private readonly opening = new Map<number, OpenRequest>();
  private readonly openClouds = new Map<number, OpenRequest>();
  private readonly reopening = new Map<number, OpenRequest>();
  private readonly reopenFailures = new Map<number, string>();

  constructor(
    private readonly createWorker: () => WorkerLike,
    private readonly options: RecoveringWorkerOptions,
  ) {}

  startEarly(): void {
    this.worker ??= this.startAndReopenClouds();
  }

  replaceIfTrapped(): void {
    if (!this.worker || this.trapped === null || this.options.activeJobId() !== null) return;
    this.discardWorker();
    this.options.onReplaced();
  }

  post(request: WorkerRequest): void {
    if (this.worker && needsFreshWorker(request, this.trapped, this.options.activeJobId())) {
      this.discardWorker();
      this.options.onReplaced();
    }
    this.worker ??= this.startAndReopenClouds();
    this.worker.postMessage(request);
    if (request.type === "open") this.opening.set(request.id, request);
    if (request.type === "close") {
      this.openClouds.delete(request.cloudId);
      this.forgetOpening(request.cloudId);
      this.reopenFailures.delete(request.cloudId);
    }
  }

  reopenFailureOf(cloudId: number): string | null {
    return this.reopenFailures.get(cloudId) ?? null;
  }

  private forgetOpening(cloudId: number): void {
    for (const [id, request] of this.opening) if (request.cloudId === cloudId) this.opening.delete(id);
  }

  private start(): WorkerLike {
    const worker = this.createWorker();
    worker.onmessage = (event) => this.receive(event.data);
    worker.onerror = (event) => this.crash(event.message || "Worker を読み込めませんでした");
    worker.onmessageerror = () => this.crash("Worker の応答を読み取れませんでした");
    return worker;
  }

  private startAndReopenClouds(): WorkerLike {
    const worker = this.start();
    for (const request of this.openClouds.values()) {
      this.reopening.set(request.id, request);
      worker.postMessage(request);
    }
    return worker;
  }

  private discardWorker(): void {
    const worker = this.worker;
    this.worker = null;
    this.trapped = null;
    this.opening.clear();
    this.reopening.clear();
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate?.();
  }

  private crash(reason: string): void {
    this.discardWorker();
    this.options.onCrashed(`点群を処理する Worker が止まりました。もう一度お試しください（${reason}）`);
  }

  private receive(response: WorkerResponse): void {
    if (response.type === "wasm-trapped") {
      this.trapped = this.trapped === "read" ? "read" : response.during;
      return;
    }
    const reopened = this.reopening.get(response.id);
    if (reopened) {
      this.reopening.delete(response.id);
      if (response.type === "error") {
        this.openClouds.delete(reopened.cloudId);
        this.reopenFailures.set(reopened.cloudId, response.message);
      } else this.reopenFailures.delete(reopened.cloudId);
      return;
    }
    const opened = this.opening.get(response.id);
    if (opened) {
      this.opening.delete(response.id);
      if (response.type === "open-result") {
        this.openClouds.set(opened.cloudId, opened);
        this.reopenFailures.delete(opened.cloudId);
      }
    }
    this.options.onAnswer(response);
  }
}
