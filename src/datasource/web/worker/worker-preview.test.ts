import { describe, expect, it, vi } from "vitest";
import type { ConversionPreviewDto } from "../../shared/conversion-preview";
import {
  answerPreviewRequest,
  createPreviewPublisher,
  createWorkerPreviews,
  flushAfterFailure,
  isPreviewPublishDue,
  MAX_ENDED_PREVIEWS_HELD,
  PREVIEW_PUBLISH_INTERVAL_MS,
  startConversionPreview,
  type PreviewStoreHandle,
} from "./worker-preview";

function dto(conversionId: number, key: string): ConversionPreviewDto {
  return {
    conversion_id: conversionId,
    total_points: 2_000_000,
    has_color: false,
    bounds_min: [0, 0, 0],
    bounds_max: [1, 1, 1],
    nodes: [{ key, position_key: "cell-0-0", point_count: 3, bounds_min: [0, 0, 0], bounds_max: [1, 1, 1] }],
    replacements: [],
  };
}

class FakeStore implements PreviewStoreHandle {
  generation = 0;
  changed = false;
  freed = 0;
  publishCalls = 0;
  constructor(readonly conversionId = 1) {}
  addPoints(): void {
    this.changed = true;
  }
  publish(): ConversionPreviewDto | null {
    this.publishCalls++;
    if (!this.changed) return null;
    this.changed = false;
    this.generation++;
    return dto(this.conversionId, `cell-0-0@g${this.generation}`);
  }
  readNode(key: string): Uint8Array | undefined {
    return key === `cell-0-0@g${this.generation}` ? new Uint8Array([this.conversionId, this.generation]) : undefined;
  }
  free(): void {
    this.freed++;
  }
}

function clock(start = 0) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

describe("isPreviewPublishDue", () => {
  it("is due at once before anything was sent, then only after the interval", () => {
    expect(isPreviewPublishDue(null, 0, 500)).toBe(true);
    expect(isPreviewPublishDue(1_000, 1_499, 500)).toBe(false);
    expect(isPreviewPublishDue(1_000, 1_500, 500)).toBe(true);
  });
});

describe("createPreviewPublisher (PF-1d AC-4: at most 2 per second, the last one at once)", () => {
  it("sends the first change at once and then waits 500 ms between sends, folding the changes in between", () => {
    const store = new FakeStore();
    const sent: ConversionPreviewDto[] = [];
    const time = clock();
    const publisher = createPreviewPublisher(store, (p) => sent.push(p), time.now);

    publisher.afterBatch();
    expect(sent).toHaveLength(0);
    store.addPoints();
    publisher.afterBatch();
    expect(sent.map((p) => p.nodes[0].key)).toEqual(["cell-0-0@g1"]);

    for (let i = 0; i < 9; i++) {
      time.advance(50);
      store.addPoints();
      publisher.afterBatch();
    }
    expect(sent).toHaveLength(1);
    time.advance(PREVIEW_PUBLISH_INTERVAL_MS - 450);
    publisher.afterBatch();
    expect(sent.map((p) => p.nodes[0].key)).toEqual(["cell-0-0@g1", "cell-0-0@g2"]);
  });

  it("does not ask the store for a preview between sends", () => {
    const store = new FakeStore();
    const time = clock();
    const publisher = createPreviewPublisher(store, () => {}, time.now);
    store.addPoints();
    publisher.afterBatch();
    const callsAfterTheFirstSend = store.publishCalls;
    for (let i = 0; i < 100; i++) {
      time.advance(1);
      publisher.afterBatch();
    }
    expect(store.publishCalls).toBe(callsAfterTheFirstSend);
  });

  it("flushes the changes at the end without waiting for the interval, and sends nothing when there is no change", () => {
    const store = new FakeStore();
    const sent: ConversionPreviewDto[] = [];
    const longInterval = 30_000;
    const publisher = createPreviewPublisher(store, (p) => sent.push(p), () => performance.now(), longInterval);
    store.addPoints();
    publisher.afterBatch();
    store.addPoints();
    const startedAt = performance.now();
    publisher.flush();
    expect(performance.now() - startedAt).toBeLessThan(5_000);
    expect(sent.map((p) => p.nodes[0].key)).toEqual(["cell-0-0@g1", "cell-0-0@g2"]);
    publisher.flush();
    expect(sent).toHaveLength(2);
  });

  it("logs, but does not throw, when the last preview cannot be sent after a failure", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    flushAfterFailure({
      afterBatch: () => {},
      flush: () => {
        throw new Error("RuntimeError: unreachable");
      },
    });
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe("createWorkerPreviews: the stores the worker keeps (PF-1d AC-4, the same rule as PreviewState::register)", () => {
  it("keeps the running conversions and the newest ended one with a store, and frees the older ones when a conversion starts", () => {
    const previews = createWorkerPreviews();
    const stores = [new FakeStore(1), new FakeStore(2), new FakeStore(3)];
    previews.register(1, stores[0]);
    previews.markEnded(1);
    previews.register(2, stores[1]);
    previews.markEnded(2);
    expect(previews.heldConversionIds()).toEqual([1, 2]);
    previews.register(3, stores[2]);
    expect(MAX_ENDED_PREVIEWS_HELD).toBe(1);
    expect(previews.heldConversionIds()).toEqual([2, 3]);
    expect(stores.map((s) => s.freed)).toEqual([1, 0, 0]);
  });

  it("drops every ended conversion without a store when a conversion starts, so it never pushes out one with a store", () => {
    const previews = createWorkerPreviews();
    const kept = new FakeStore(1);
    previews.register(1, kept);
    previews.markEnded(1);
    previews.register(2, null);
    previews.markEnded(2);
    previews.register(3, null);
    expect(previews.heldConversionIds()).toEqual([1, 3]);
    expect(kept.freed).toBe(0);
  });

  it("frees a store when it is discarded, and reads nothing for it afterwards", () => {
    const previews = createWorkerPreviews();
    const store = new FakeStore(4);
    store.addPoints();
    store.publish();
    previews.register(4, store);
    expect(previews.readNode(4, "cell-0-0@g1")).toEqual(new Uint8Array([4, 1]));
    expect(previews.discard(4)).toBe(true);
    expect(store.freed).toBe(1);
    expect(previews.readNode(4, "cell-0-0@g1")).toBeUndefined();
    expect(previews.discard(4)).toBe(false);
  });

  it("keeps a running conversion's store however many conversions start", () => {
    const previews = createWorkerPreviews();
    const running = new FakeStore(1);
    previews.register(1, running);
    for (let id = 2; id < 6; id++) {
      previews.register(id, new FakeStore(id));
      previews.markEnded(id);
    }
    expect(previews.heldConversionIds()).toContain(1);
    expect(running.freed).toBe(0);
  });
});

describe("startConversionPreview", () => {
  it("asks the converter for a store with the cap and registers it", () => {
    const previews = createWorkerPreviews();
    const store = new FakeStore(9);
    const startPreview = vi.fn(() => store);
    const sent: ConversionPreviewDto[] = [];
    const publisher = startConversionPreview(previews, { startPreview }, 9, 838_860, (p) => sent.push(p), () => 0);
    expect(startPreview).toHaveBeenCalledWith(9, 838_860);
    expect(previews.heldConversionIds()).toEqual([9]);
    store.addPoints();
    publisher.afterBatch();
    expect(sent).toHaveLength(1);
  });

  it("makes no store without a cap, but still registers the conversion as one without a store", () => {
    const previews = createWorkerPreviews();
    const startPreview = vi.fn(() => new FakeStore());
    const publisher = startConversionPreview(previews, { startPreview }, 9, null, () => {}, () => 0);
    expect(startPreview).not.toHaveBeenCalled();
    expect(previews.heldConversionIds()).toEqual([9]);
    expect(previews.readNode(9, "cell-0-0@g1")).toBeUndefined();
    expect(() => publisher.flush()).not.toThrow();
  });

  it("registers a conversion the converter makes no store for (1M points or fewer)", () => {
    const previews = createWorkerPreviews();
    startConversionPreview(previews, { startPreview: () => undefined }, 5, 4_000_000, () => {}, () => 0);
    expect(previews.heldConversionIds()).toEqual([5]);
  });
});

describe("answerPreviewRequest", () => {
  it("answers a node of the last update with its bytes as a transferable buffer", () => {
    const previews = createWorkerPreviews();
    const store = new FakeStore(2);
    store.addPoints();
    store.publish();
    previews.register(2, store);
    const { response, transfer } = answerPreviewRequest(previews, { type: "previewReadNode", id: 40, conversionId: 2, key: "cell-0-0@g1" });
    expect(response.type).toBe("preview-node");
    if (response.type !== "preview-node") return;
    expect(new Uint8Array(response.buffer)).toEqual(new Uint8Array([2, 1]));
    expect(transfer).toEqual([response.buffer]);
  });

  it("answers stale for a key no longer sent and for a discarded conversion", () => {
    const previews = createWorkerPreviews();
    previews.register(2, new FakeStore(2));
    expect(answerPreviewRequest(previews, { type: "previewReadNode", id: 41, conversionId: 2, key: "cell-0-0@g7" }).response).toEqual({ type: "readNode-stale", id: 41 });
    expect(answerPreviewRequest(previews, { type: "previewReadNode", id: 42, conversionId: 8, key: "cell-0-0@g1" }).response).toEqual({ type: "readNode-stale", id: 42 });
  });

  it("copies a view into a buffer of its own before it is transferred", () => {
    const previews = createWorkerPreviews();
    const backing = new Uint8Array([9, 9, 5, 6, 9]);
    previews.register(3, { publish: () => null, readNode: () => backing.subarray(2, 4), free: () => {} });
    const { response } = answerPreviewRequest(previews, { type: "previewReadNode", id: 43, conversionId: 3, key: "k" });
    if (response.type !== "preview-node") throw new Error(response.type);
    expect(response.buffer.byteLength).toBe(2);
    expect(new Uint8Array(response.buffer)).toEqual(new Uint8Array([5, 6]));
  });

  it("discards the conversion's store and answers that it did", () => {
    const previews = createWorkerPreviews();
    const store = new FakeStore(6);
    previews.register(6, store);
    expect(answerPreviewRequest(previews, { type: "previewDiscard", id: 44, conversionId: 6 }).response).toEqual({ type: "preview-discarded", id: 44 });
    expect(store.freed).toBe(1);
  });
});
