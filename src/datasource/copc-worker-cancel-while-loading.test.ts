import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { WorkerRequest, WorkerResponse } from "./web-protocol";

const CLOUD_ID = 1;
const LINE_ID = 20;

const wasm = vi.hoisted(() => ({ finishLoading: () => {} }));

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

class SectionLineOfThreeSlices {
  private left = 3;
  isDone(): boolean {
    return this.left === 0;
  }
  advance(): number {
    this.left--;
    return 1 - this.left / 3;
  }
  finish(): Uint8Array {
    return new Uint8Array(4);
  }
  free(): void {}
}

vi.mock("../wasm/pcv-wasm/pcv_wasm.js", () => ({
  default: () => new Promise<void>((resolve) => (wasm.finishLoading = resolve)),
  init_panic_hook: () => {},
  lastAllocationFailureMessage: () => null,
  opfsScratchPoolSize: () => 1,
  WasmConverter: class {},
  WasmExtractor: class {},
  WasmRasterizer: class {},
  WasmRasterPreview: class {},
  WasmSectionLine: SectionLineOfThreeSlices,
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
  vi.resetModules();
  await import("./copc.worker");
});

function send(request: WorkerRequest): void {
  scope.onmessage?.({ data: request } as MessageEvent<WorkerRequest>);
}

it("cancels a job whose cancel arrives while the wasm is still loading", async () => {
  send({ type: "open", id: 10, cloudId: CLOUD_ID, file: new File([], "a.copc.laz") });
  send({ type: "sectionLineStart", id: LINE_ID, cloudId: CLOUD_ID, line: {} as never, request: {} as never });
  send({ type: "convertCancel", id: LINE_ID });
  wasm.finishLoading();
  await vi.waitFor(() => expect(scope.posted.some((m) => m.type === "section-line-done" || m.type === "section-line-failed")).toBe(true));
  expect(scope.posted[scope.posted.length - 1]).toMatchObject({ type: "section-line-failed", id: LINE_ID, cancelled: true });
});
