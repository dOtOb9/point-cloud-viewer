import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { WorkerRequest, WorkerResponse } from "./web-protocol";

const CLOUD_ID = 1;
const LINE_ID = 20;

const world = vi.hoisted(() => ({ wasmFailures: 0, linesFreed: 0 }));

class FakeCopcFile {
  static openFile(): FakeCopcFile {
    return new FakeCopcFile();
  }
  info(): object {
    return {};
  }
  hierarchy(): unknown[] {
    return [];
  }
  bytesRead(): number {
    return 0;
  }
  free(): void {}
}

class EndlessSectionLine {
  isDone(): boolean {
    return false;
  }
  advance(): number {
    return 0.5;
  }
  free(): void {
    world.linesFreed++;
  }
}

vi.mock("../wasm/pcv-wasm/pcv_wasm.js", () => ({
  default: async () => {
    if (world.wasmFailures > 0) {
      world.wasmFailures--;
      throw new Error("wasm could not be fetched");
    }
  },
  init_panic_hook: () => {},
  lastAllocationFailureMessage: () => null,
  opfsScratchPoolSize: () => 1,
  WasmConverter: class {},
  WasmExtractor: class {},
  WasmRasterizer: class {},
  WasmRasterPreview: class {},
  WasmSectionLine: EndlessSectionLine,
  WasmCopcFile: FakeCopcFile,
  WasmPointFileConverter: class {},
  WasmThinFilter: class {},
  WasmDtm: class {},
}));

const scope = vi.hoisted(() => ({
  onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  posted: [] as WorkerResponse[],
  postMessage(message: WorkerResponse) {
    scope.posted.push(message);
  },
}));

beforeAll(() => {
  vi.stubGlobal("self", scope);
});

beforeEach(async () => {
  scope.posted = [];
  world.wasmFailures = 0;
  world.linesFreed = 0;
  vi.resetModules();
  await import("./copc.worker");
});

function send(request: WorkerRequest): void {
  scope.onmessage?.({ data: request } as MessageEvent<WorkerRequest>);
}

async function answerOf<T extends WorkerResponse["type"]>(type: T): Promise<Extract<WorkerResponse, { type: T }>> {
  await vi.waitFor(() => expect(scope.posted.map((m) => m.type)).toContain(type));
  return scope.posted.find((m) => m.type === type) as Extract<WorkerResponse, { type: T }>;
}

it("ends a running section line with a clear message when its cloud is closed", async () => {
  send({ type: "open", id: 10, cloudId: CLOUD_ID, file: new File([], "a.copc.laz") });
  send({ type: "sectionLineStart", id: LINE_ID, cloudId: CLOUD_ID, line: {} as never, request: {} as never });
  await answerOf("section-line-progress");
  send({ type: "close", id: 11, cloudId: CLOUD_ID });
  const failed = await answerOf("section-line-failed");
  expect(failed).toMatchObject({ id: LINE_ID, cancelled: false, message: expect.stringContaining("閉じられた") });
  expect(world.linesFreed).toBe(1);
});

it("cancels a section line that is already running", async () => {
  send({ type: "open", id: 10, cloudId: CLOUD_ID, file: new File([], "a.copc.laz") });
  send({ type: "sectionLineStart", id: LINE_ID, cloudId: CLOUD_ID, line: {} as never, request: {} as never });
  await answerOf("section-line-progress");
  send({ type: "convertCancel", id: LINE_ID });
  expect(await answerOf("section-line-failed")).toMatchObject({ id: LINE_ID, cancelled: true });
});

it("loads the wasm again for the next request after it could not be loaded", async () => {
  world.wasmFailures = 1;
  send({ type: "open", id: 10, cloudId: CLOUD_ID, file: new File([], "a.copc.laz") });
  expect(await answerOf("error")).toMatchObject({ id: 10, message: "wasm could not be fetched" });
  send({ type: "open", id: 11, cloudId: CLOUD_ID, file: new File([], "a.copc.laz") });
  expect(await answerOf("open-result")).toMatchObject({ id: 11 });
});
