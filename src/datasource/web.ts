import type { DataSource, MapTileCover, MapView, OpenedCloud, PointCloudToolBackend, PrepareOptions, PrepareOutcome } from "./DataSource";
import { toCloudInfo, toHierarchyNodeInfo } from "./copc-dto";
import type { WorkerLike } from "./recovering-worker";
import { StaleNodeRequestError } from "./stale-node-error";
import { cancelActiveJob, type WebContext } from "./web-context";
import { prepareWebFilesToOpen } from "./web-conversion";
import {
  buildCloseRequest,
  buildMapTilesRequest,
  buildOpenRequest,
  buildReadNodeRequest,
  makeFileKey,
  type WorkerRequest,
  type WorkerResponse,
} from "./web-protocol";
import { createRunningJobs } from "./web-running-jobs";
import { createWebSections, type WebSections } from "./web-section";
import { webToolsOf } from "./web-tools";
import { expectAnswer, staleIfReplaced, WorkerConnection } from "./worker-connection";

function createRealWorker(): WorkerLike {
  return new Worker(new URL("./copc.worker.ts", import.meta.url), {
    type: "module",
  });
}

export class WebSource implements DataSource {
  readonly tools: PointCloudToolBackend;
  private readonly displayWorker: WorkerConnection;
  private readonly context: WebContext;
  private readonly sections: WebSections;
  private readonly localFiles = new Map<string, File>();
  private nextRequestId = 1;
  private nextCloudId = 1;
  private nextFileSequence = 0;
  private lastBytesRead = 0;

  constructor(createWorker: () => WorkerLike = createRealWorker) {
    const jobs = createRunningJobs();
    this.displayWorker = new WorkerConnection(createWorker, {
      onUnrequestedAnswer: () => {},
      onCrashed: () => {},
    });
    this.context = {
      processingWorker: new WorkerConnection(createWorker, {
        onUnrequestedAnswer: (answer) => jobs.receive(answer),
        onCrashed: (message) => jobs.failAll(message),
      }),
      jobs,
      nextRequestId: () => this.nextRequestId++,
      registerFile: (file) => this.registerFile(file),
      registeredFile: (path) => this.localFiles.get(path),
    };
    this.sections = createWebSections(this.context);
    this.tools = webToolsOf(this.context, this.sections);
    this.displayWorker.startEarly();
  }

  registerFile(file: File): string {
    const key = makeFileKey(this.nextFileSequence++);
    this.localFiles.set(key, file);
    return key;
  }

  prepareToOpen(items: string[] | File[], options: PrepareOptions): Promise<PrepareOutcome> {
    return prepareWebFilesToOpen(this.context, items, options);
  }

  cancelConversion(): void {
    cancelActiveJob(this.context);
  }

  async open(path: string): Promise<OpenedCloud> {
    const file = this.localFiles.get(path);
    if (!file) throw new Error(`未登録のファイルキー: ${path}(先にregisterFile(file)を呼ぶこと)`);
    const response = await this.askDisplay(buildOpenRequest(this.nextRequestId++, this.nextCloudId++, file));
    const opened = expectAnswer(response, "open-result", "open");
    this.lastBytesRead = opened.bytesRead;
    this.sections.cloudOpened(opened.generation, file);
    return {
      cloudId: opened.generation,
      info: toCloudInfo(opened.info),
      nodes: opened.nodes.map(toHierarchyNodeInfo),
    };
  }

  async readNode(cloudId: number, key: string): Promise<ArrayBuffer> {
    const reopenFailure = this.displayWorker.reopenFailureOf(cloudId);
    if (reopenFailure !== null) throw new Error(`点群を開き直せませんでした: ${reopenFailure}`);
    const response = await staleIfReplaced(key, this.askDisplay(buildReadNodeRequest(this.nextRequestId++, key, cloudId)));
    if (response.type === "readNode-stale") throw new StaleNodeRequestError(key);
    const node = expectAnswer(response, "readNode-result", "readNode");
    this.lastBytesRead = node.bytesRead;
    return node.buffer;
  }

  async close(cloudId: number): Promise<void> {
    const closedInDisplay = this.askDisplay(buildCloseRequest(this.nextRequestId++, cloudId));
    const closedInProcessing = this.sections.closeCloud(cloudId);
    for (const response of await Promise.all([closedInDisplay, closedInProcessing])) {
      if (response) expectAnswer(response, "close-result", "close");
    }
  }

  async mapTilesCovering(view: MapView): Promise<MapTileCover> {
    const response = await this.askDisplay(buildMapTilesRequest(this.nextRequestId++, view));
    return expectAnswer(response, "map-tiles-result", "mapTilesCovering").cover;
  }

  async reportToBackendConsole(): Promise<void> {}

  getLastBytesRead(): number {
    return this.lastBytesRead;
  }

  private askDisplay(request: WorkerRequest): Promise<WorkerResponse> {
    return this.displayWorker.send(request, null);
  }
}
