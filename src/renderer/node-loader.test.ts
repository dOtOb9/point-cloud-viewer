import { describe, expect, it } from "vitest";
import type { NodeReader } from "../datasource/api/DataSource";
import { StaleNodeRequestError, StaleRequestError } from "../datasource/api/stale-node-error";
import { NODE_HEADER_BYTES, NODE_MAGIC, NODE_POINT_STRIDE, NODE_VERSION } from "../datasource/api/node-format";
import { NodeLoader } from "./node-loader";

function makeEmptyNodeBuffer(): ArrayBuffer {
  const buffer = new ArrayBuffer(NODE_HEADER_BYTES);
  const view = new DataView(buffer);
  for (let i = 0; i < NODE_MAGIC.length; i++) {
    view.setUint8(i, NODE_MAGIC.charCodeAt(i));
  }
  view.setUint32(4, NODE_VERSION, true);
  view.setUint32(8, 0, true);
  view.setUint32(12, NODE_POINT_STRIDE, true);
  return buffer;
}

class FakeDataSource implements NodeReader {
  readonly requestedKeys: string[] = [];
  private readonly pending = new Map<
    string,
    { resolve: (buffer: ArrayBuffer) => void; reject: (error: unknown) => void }
  >();

  readNode(key: string): Promise<ArrayBuffer> {
    this.requestedKeys.push(key);
    return new Promise<ArrayBuffer>((resolve, reject) => {
      this.pending.set(key, { resolve, reject });
    });
  }

  resolve(key: string, buffer: ArrayBuffer): void {
    const entry = this.pending.get(key);
    if (!entry) throw new Error(`readNode("${key}")はまだ呼ばれていない`);
    this.pending.delete(key);
    entry.resolve(buffer);
  }

  reject(key: string, error: unknown): void {
    const entry = this.pending.get(key);
    if (!entry) throw new Error(`readNode("${key}")はまだ呼ばれていない`);
    this.pending.delete(key);
    entry.reject(error);
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

interface Harness {
  dataSource: FakeDataSource;
  loader: NodeLoader;
  loaded: string[];
  failed: string[];
}

function makeHarness(maxConcurrent = 4): Harness {
  const dataSource = new FakeDataSource();
  const loaded: string[] = [];
  const failed: string[] = [];
  const loader = new NodeLoader(
    dataSource,
    (key) => loaded.push(key),
    (key) => failed.push(key),
    maxConcurrent,
  );
  return { dataSource, loader, loaded, failed };
}

describe("NodeLoader: ファイル切り替え時の不具合の修正", () => {
  it("(a) 切り替え前に始まった読み込みが切り替え後に成功しても、キャッシュに入らない", async () => {
    const { dataSource, loader, loaded, failed } = makeHarness();

    loader.setWanted([{ key: "old-file-node", priority: 1 }], () => false);
    expect(dataSource.requestedKeys).toEqual(["old-file-node"]);

    loader.reset();

    dataSource.resolve("old-file-node", makeEmptyNodeBuffer());
    await flushMicrotasks();

    expect(loaded).toEqual([]);
    expect(failed).toEqual([]);
  });

  it("(b) 切り替え前に始まった読み込みが切り替え後に失敗しても、エラーとして報告されない", async () => {
    const { dataSource, loader, loaded, failed } = makeHarness();

    loader.setWanted([{ key: "old-file-node", priority: 1 }], () => false);
    loader.reset();

    dataSource.reject("old-file-node", new Error("ノードキー old-file-node はこのファイルのhierarchyに存在しない"));
    await flushMicrotasks();

    expect(loaded).toEqual([]);
    expect(failed).toEqual([]);
  });

  it("(c) 切り替え後の新しい要求は普通に処理される", async () => {
    const { dataSource, loader, loaded, failed } = makeHarness();

    loader.setWanted([{ key: "old-file-node", priority: 1 }], () => false);
    loader.reset();

    loader.setWanted([{ key: "new-file-node", priority: 1 }], () => false);
    expect(dataSource.requestedKeys).toEqual(["old-file-node", "new-file-node"]);

    dataSource.resolve("new-file-node", makeEmptyNodeBuffer());
    await flushMicrotasks();

    expect(loaded).toEqual(["new-file-node"]);
    expect(failed).toEqual([]);

    dataSource.reject("old-file-node", new Error("stale"));
    await flushMicrotasks();

    expect(loaded).toEqual(["new-file-node"]);
    expect(failed).toEqual([]);
  });

  it("maxConcurrentの枠は切り替え後すぐに空く（古いinFlightを引きずらない）", async () => {
    const { dataSource, loader, loaded } = makeHarness(1);

    loader.setWanted([{ key: "old-file-node", priority: 1 }], () => false);
    expect(loader.loadingCount).toBe(1);

    loader.reset();
    expect(loader.loadingCount).toBe(0);

    loader.setWanted([{ key: "new-file-node", priority: 1 }], () => false);
    expect(dataSource.requestedKeys).toEqual(["old-file-node", "new-file-node"]);

    dataSource.resolve("new-file-node", makeEmptyNodeBuffer());
    await flushMicrotasks();
    expect(loaded).toEqual(["new-file-node"]);
  });

  it("裏側が検出した古い世代(StaleNodeRequestError)は、フロントの世代が同じでもエラー報告しない", async () => {
    const { dataSource, loader, failed } = makeHarness();

    loader.setWanted([{ key: "x", priority: 1 }], () => false);
    dataSource.reject("x", new StaleNodeRequestError("x"));
    await flushMicrotasks();

    expect(failed).toEqual([]);
  });

  it("does not report a read that was interrupted because the Worker was replaced", async () => {
    const { dataSource, loader, failed } = makeHarness();

    loader.setWanted([{ key: "x", priority: 1 }], () => false);
    dataSource.reject("x", new StaleRequestError("the Worker was replaced"));
    await flushMicrotasks();

    expect(failed).toEqual([]);
  });
});

describe("NodeLoader.cancel", () => {
  it("drops a queued key so it is never requested", () => {
    const { dataSource, loader } = makeHarness(1);
    loader.setWanted(
      [
        { key: "1:a", priority: 2 },
        { key: "1:b", priority: 1 },
      ],
      () => false,
    );
    expect(loader.queuedCount).toBe(1);

    loader.cancel("1:b");

    expect(loader.queuedCount).toBe(0);
    expect(dataSource.requestedKeys).toEqual(["1:a"]);
  });

  it("does not hand a cancelled in-flight result to onLoaded", async () => {
    const { dataSource, loader, loaded, failed } = makeHarness();
    loader.setWanted([{ key: "1:a", priority: 1 }], () => false);

    loader.cancel("1:a");
    dataSource.resolve("1:a", makeEmptyNodeBuffer());
    await flushMicrotasks();

    expect(loaded).toEqual([]);
    expect(failed).toEqual([]);
  });

  it("does not report a cancelled in-flight failure", async () => {
    const { dataSource, loader, failed } = makeHarness();
    loader.setWanted([{ key: "1:a", priority: 1 }], () => false);

    loader.cancel("1:a");
    dataSource.reject("1:a", new Error("gone"));
    await flushMicrotasks();

    expect(failed).toEqual([]);
  });

  it("takes a cancelled key out of the loading count at once but keeps its slot until the read returns", async () => {
    const { dataSource, loader } = makeHarness(1);
    loader.setWanted([{ key: "1:a", priority: 1 }], () => false);

    loader.cancel("1:a");
    expect(loader.loadingCount).toBe(0);
    loader.setWanted([{ key: "1:b", priority: 1 }], () => false);
    expect(dataSource.requestedKeys).toEqual(["1:a"]);

    dataSource.resolve("1:a", makeEmptyNodeBuffer());
    await flushMicrotasks();
    expect(dataSource.requestedKeys).toEqual(["1:a", "1:b"]);
  });

  it("loads a key again after it was cancelled while in flight, and only the new read reaches onLoaded", async () => {
    const dataSource = new FakeDataSourceAllowingRepeats();
    const loaded: string[] = [];
    const loader = new NodeLoader(dataSource, (key) => loaded.push(key), () => {}, 4);
    loader.setWanted([{ key: "1:a", priority: 1 }], () => false);
    loader.cancel("1:a");
    loader.setWanted([{ key: "1:a", priority: 1 }], () => false);
    expect(dataSource.requestCount).toBe(2);

    dataSource.resolveOldest(makeEmptyNodeBuffer());
    await flushMicrotasks();
    expect(loaded).toEqual([]);
    expect(loader.loadingCount).toBe(1);

    dataSource.resolveOldest(makeEmptyNodeBuffer());
    await flushMicrotasks();
    expect(loaded).toEqual(["1:a"]);
    expect(loader.loadingCount).toBe(0);
  });

  it("keeps the slots consistent after many cancel and request rounds", async () => {
    const dataSource = new FakeDataSourceAllowingRepeats();
    const loader = new NodeLoader(dataSource, () => {}, () => {}, 2);
    for (let round = 0; round < 20; round++) {
      loader.setWanted([{ key: `1:n${round % 3}`, priority: 1 }], () => false);
      if (round % 2 === 0) loader.cancel(`1:n${round % 3}`);
      if (round % 4 === 3) {
        while (dataSource.pendingCount > 0) dataSource.resolveOldest(makeEmptyNodeBuffer());
        await flushMicrotasks();
      }
    }
    while (dataSource.pendingCount > 0) {
      dataSource.resolveOldest(makeEmptyNodeBuffer());
      await flushMicrotasks();
    }
    expect(loader.loadingCount).toBe(0);

    const before = dataSource.requestCount;
    loader.setWanted(
      [
        { key: "1:x", priority: 2 },
        { key: "1:y", priority: 1 },
      ],
      () => false,
    );
    expect(dataSource.requestCount - before).toBe(2);
  });
});

describe("NodeLoader.cancel then reset", () => {
  it("frees the slot of a cancelled in-flight load when the loader is reset", () => {
    const { dataSource, loader } = makeHarness(1);
    loader.setWanted([{ key: "1:a", priority: 1 }], () => false);
    loader.cancel("1:a");

    loader.reset();
    loader.setWanted([{ key: "1:b", priority: 1 }], () => false);

    expect(dataSource.requestedKeys).toEqual(["1:a", "1:b"]);
  });
});

describe("NodeLoader counts by key prefix", () => {
  it("counts loading and queued keys of one layer prefix only", () => {
    const { loader } = makeHarness(2);
    loader.setWanted(
      [
        { key: "1:a", priority: 4 },
        { key: "2:a", priority: 3 },
        { key: "1:b", priority: 2 },
        { key: "2:b", priority: 1 },
        { key: "2:c", priority: 0 },
      ],
      () => false,
    );

    expect(loader.loadingCountWithPrefix("1:")).toBe(1);
    expect(loader.loadingCountWithPrefix("2:")).toBe(1);
    expect(loader.queuedCountWithPrefix("1:")).toBe(1);
    expect(loader.queuedCountWithPrefix("2:")).toBe(2);
    expect(loader.loadingCount).toBe(2);
    expect(loader.queuedCount).toBe(3);
  });
});

class FakeDataSourceAllowingRepeats implements NodeReader {
  private readonly waiting: ((buffer: ArrayBuffer) => void)[] = [];
  requestCount = 0;

  readNode(): Promise<ArrayBuffer> {
    this.requestCount++;
    return new Promise<ArrayBuffer>((resolve) => this.waiting.push(resolve));
  }

  get pendingCount(): number {
    return this.waiting.length;
  }

  resolveOldest(buffer: ArrayBuffer): void {
    const next = this.waiting.shift();
    if (!next) throw new Error("no read is waiting");
    next(buffer);
  }
}
