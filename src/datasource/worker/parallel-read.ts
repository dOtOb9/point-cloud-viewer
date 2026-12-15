import type { WasmConverter } from "../../wasm/pcv-wasm/pcv_wasm.js";
import { BoundedBatchFlow, pointRangesFor, DECOMPRESS_BATCH_POINTS, MAX_IN_FLIGHT_BATCHES_PER_WORKER } from "../decompress-partition";
import type { PointRange } from "../decompress-partition";
import type { DecompressRequest, DecompressResponse } from "../laz-decompress.worker";
import { yieldToEventLoop } from "./job";
import { workerState } from "./state";

export class ParallelReadCancelledError extends Error {}

function spawnDecompressWorker(): Worker {
  return new Worker(new URL("../laz-decompress.worker.ts", import.meta.url), { type: "module" });
}

export async function runParallelReadPhase(
  converter: WasmConverter,
  file: File,
  totalPoints: number,
  workerCount: number,
  onProgress: (pointsRead: number) => void,
  onWorkerStarting?: (started: number) => void,
): Promise<"done" | "cancelled"> {
  const ranges = pointRangesFor(totalPoints, workerCount);
  const recordWidth = converter.recordWidth();
  const estimatedBatchBytes = DECOMPRESS_BATCH_POINTS * recordWidth;
  const flow = new BoundedBatchFlow({
    maxInFlightBatches: workerCount * MAX_IN_FLIGHT_BATCHES_PER_WORKER,
    maxInFlightBytes: workerCount * MAX_IN_FLIGHT_BATCHES_PER_WORKER * estimatedBatchBytes,
  });

  const workers = ranges.map(() => spawnDecompressWorker());
  let pointsCompleted = 0;
  let cancelled = false;

  function runWorkerLoop(worker: Worker, range: PointRange, index: number) {
    return new Promise<void>((resolve, reject) => {
      let nextRequestId = 0;
      let batchRequestPending = false;
      workerState.decompressWorkers.push({ worker, reject });

      worker.onerror = (event) => {
        reject(new Error(event.message || "展開Workerでエラーが発生しました"));
      };

      async function requestNextBatch(): Promise<void> {
        if (cancelled || workerState.cancelRequested) {
          resolve();
          return;
        }
        while (!flow.canAcquire()) {
          await yieldToEventLoop();
          if (cancelled || workerState.cancelRequested) {
            resolve();
            return;
          }
        }
        flow.acquire(estimatedBatchBytes);
        batchRequestPending = true;
        const request: DecompressRequest = {
          type: "requestBatch",
          id: nextRequestId++,
          batchSize: DECOMPRESS_BATCH_POINTS,
        };
        worker.postMessage(request);
      }

      worker.onmessage = (event: MessageEvent<DecompressResponse>) => {
        const response = event.data;
        switch (response.type) {
          case "decompress-ready":
            void requestNextBatch();
            return;
          case "decompress-batch": {
            batchRequestPending = false;
            const actualBytes = response.bytes.byteLength;
            flow.adjustBytes(estimatedBatchBytes, actualBytes);
            converter.pushSerializedRecords(new Uint8Array(response.bytes));
            flow.release(actualBytes);
            pointsCompleted += actualBytes / recordWidth;
            onProgress(pointsCompleted);
            if (workerState.cancelRequested) {
              cancelled = true;
              resolve();
              return;
            }
            void requestNextBatch();
            return;
          }
          case "decompress-done":
            if (batchRequestPending) {
              flow.release(estimatedBatchBytes);
              batchRequestPending = false;
            }
            resolve();
            return;
          case "decompress-failed":
            if (batchRequestPending) {
              flow.release(estimatedBatchBytes);
              batchRequestPending = false;
            }
            reject(new Error(response.message));
            return;
        }
      };

      const initRequest: DecompressRequest = {
        type: "init",
        id: index,
        file,
        startIndex: range.startIndex,
        count: range.count,
      };
      worker.postMessage(initRequest);
    });
  }

  try {
    await Promise.all(workers.map((worker, index) => {
      onWorkerStarting?.(index + 1);
      return runWorkerLoop(worker, ranges[index], index);
    }));
    return cancelled ? "cancelled" : "done";
  } catch (err) {
    if (err instanceof ParallelReadCancelledError) return "cancelled";
    throw err;
  } finally {
    for (const worker of workers) worker.terminate();
    workerState.decompressWorkers = [];
  }
}
