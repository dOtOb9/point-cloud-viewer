import type { DataSource, MapTileCover, MapView, OpenedCloud, PointCloudToolBackend, PrepareOptions, PrepareOutcome } from "./DataSource";
import { toCloudInfo, toHierarchyNodeInfo } from "./copc-dto";
import type { WorkerLike } from "./recovering-worker";
import { StaleNodeRequestError } from "./stale-node-error";
import { prepareWebFilesToOpen } from "./web-conversion";
import { createWebFiles, type WebFiles } from "./web-files";
import { cancelActiveJob, closeInProcessing, createProcessing, type Processing } from "./web-processing";
import {
  buildCloseRequest,
  buildMapTilesRequest,
  buildOpenRequest,
  buildReadNodeRequest,
} from "./web-protocol";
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
  private readonly processing: Processing;
  private readonly files: WebFiles;
  private nextRequestId = 1;
  private nextCloudId = 1;

  constructor(createWorker: () => WorkerLike = createRealWorker) {
    this.displayWorker = new WorkerConnection(createWorker, {
      onUnrequestedAnswer: () => {},
      onCrashed: () => {},
    });
    this.processing = createProcessing(createWorker);
    this.files = createWebFiles();
    this.tools = webToolsOf(this.processing, this.files);

    this.displayWorker.startEarly();
  }

  registerFile(file: File): string {
    return this.files.register(file);
  }

  prepareToOpen(items: string[] | File[], options: PrepareOptions): Promise<PrepareOutcome> {
    return prepareWebFilesToOpen(this.processing, this.files, items, options);
  }

  cancelConversion(): void {
    cancelActiveJob(this.processing);
  }

  async open(path: string): Promise<OpenedCloud> {
    const file = this.files.registered(path);
    if (!file) throw new Error(`未登録のファイルキー: ${path}(先にregisterFile(file)を呼ぶこと)`);

    const response = await this.displayWorker.send(
      buildOpenRequest(this.nextRequestId++, this.nextCloudId++, file),
    );

    const opened = expectAnswer(response, "open-result", "open");

    this.files.ofCloud.set(opened.generation, file);
    return {
      cloudId: opened.generation,
      info: toCloudInfo(opened.info),
      nodes: opened.nodes.map(toHierarchyNodeInfo),
    };
  }

  async readNode(cloudId: number, key: string): Promise<ArrayBuffer> {
    const reopenFailure = this.displayWorker.reopenFailureOf(cloudId);
    if (reopenFailure !== null) throw new Error(`点群を開き直せませんでした: ${reopenFailure}`);

    const response = await staleIfReplaced(
      key,
      this.displayWorker.send(buildReadNodeRequest(this.nextRequestId++, key, cloudId)),
    );
    if (response.type === "readNode-stale") throw new StaleNodeRequestError(key);

    return expectAnswer(response, "readNode-result", "readNode").buffer;
  }

  async close(cloudId: number): Promise<void> {
    this.files.ofCloud.delete(cloudId);

    const [response] = await Promise.all([
      this.displayWorker.send(buildCloseRequest(this.nextRequestId++, cloudId)),
      closeInProcessing(this.processing, cloudId),
    ]);

    expectAnswer(response, "close-result", "close");
  }

  async mapTilesCovering(view: MapView): Promise<MapTileCover> {
    const response = await this.displayWorker.send(buildMapTilesRequest(this.nextRequestId++, view));

    return expectAnswer(response, "map-tiles-result", "mapTilesCovering").cover;
  }

  async reportToBackendConsole(): Promise<void> {}
}
