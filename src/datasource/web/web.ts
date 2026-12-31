import { basenameOfPath } from "../shared/file-name";
import type { DataSource, MapTileCover, MapView, OpenedCloud, PointCloudToolBackend, PrepareOptions, PrepareOutcome } from "../api/DataSource";
import { toCloudInfo, toHierarchyNodeInfo } from "../shared/copc-dto";
import type { WorkerLike } from "./recovering-worker";
import { StaleNodeRequestError } from "../api/stale-node-error";
import { prepareWebFilesToOpen } from "./web-conversion";
import { createWebFiles, type WebFiles } from "./web-files";
import { cancelActiveJob, closeInProcessing, createProcessing, type Processing } from "./web-processing";
import { webToolsOf } from "./web-tools";
import { expectAnswer, WorkerConnection } from "./worker-connection";

function createRealWorker(): WorkerLike {
  return new Worker(new URL("./worker/copc.worker.ts", import.meta.url), {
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
      activeJobId: () => null,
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

  async fileNameOf(path: string): Promise<string> {
    return basenameOfPath(path);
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

    const response = await this.displayWorker.send({
      type: "open",
      id: this.nextRequestId++,
      cloudId: this.nextCloudId++,
      file,
    });

    const opened = expectAnswer(response, "open-result", "open");

    this.files.ofCloud.set(opened.cloudId, file);
    return {
      cloudId: opened.cloudId,
      info: toCloudInfo(opened.info),
      nodes: opened.nodes.map(toHierarchyNodeInfo),
    };
  }

  async readNode(cloudId: number, key: string): Promise<ArrayBuffer> {
    const reopenFailure = this.displayWorker.reopenFailureOf(cloudId);
    if (reopenFailure !== null) throw new Error(`点群を開き直せませんでした: ${reopenFailure}`);

    const response = await this.displayWorker.send({ type: "readNode", id: this.nextRequestId++, key, cloudId });
    if (response.type === "readNode-stale") throw new StaleNodeRequestError(key);

    return expectAnswer(response, "readNode-result", "readNode").buffer;
  }

  async close(cloudId: number): Promise<void> {
    this.files.ofCloud.delete(cloudId);

    const [response] = await Promise.all([
      this.displayWorker.send({ type: "close", id: this.nextRequestId++, cloudId }),
      closeInProcessing(this.processing, cloudId),
    ]);

    expectAnswer(response, "close-result", "close");
  }

  async mapTilesCovering(view: MapView): Promise<MapTileCover> {
    const response = await this.displayWorker.send({ type: "mapTiles", id: this.nextRequestId++, view });

    return expectAnswer(response, "map-tiles-result", "mapTilesCovering").cover;
  }

  async reportToBackendConsole(): Promise<void> {}
}
