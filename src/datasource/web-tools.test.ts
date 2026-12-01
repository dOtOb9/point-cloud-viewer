import { describe, expect, it } from "vitest";
import { WebSource, type WorkerLike } from "./web";
import type { WorkerRequest, WorkerResponse } from "./web-protocol";
import type { SectionLineRequest } from "./section-line";
import type { SectionLineInput } from "./section-profile";

class FakeWorker implements WorkerLike {
  readonly sent: WorkerRequest[] = [];
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;

  postMessage(message: unknown): void {
    this.sent.push(message as WorkerRequest);
  }

  respond(response: WorkerResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<WorkerResponse>);
  }
}

function makeSource(): { source: WebSource; worker: FakeWorker } {
  const worker = new FakeWorker();
  return { source: new WebSource(() => worker), worker };
}

const LINE: SectionLineInput = { a: [0, 0, 0], b: [10, 0, 0], up: [0, 0, 1] };
const SECTION_REQUEST = {} as SectionLineRequest;

describe("WebSource.tools.cancel", () => {
  it("sends the Worker's cancel for the running tool", () => {
    const { source, worker } = makeSource();
    void source.tools.computeSectionLine(1, LINE, SECTION_REQUEST, {});
    const started = worker.sent[0];
    source.tools.cancel();
    expect(worker.sent[1]).toEqual({ type: "convertCancel", id: started.id });
  });

  it("sends nothing when no tool is running", () => {
    const { source, worker } = makeSource();
    source.tools.cancel();
    expect(worker.sent).toEqual([]);
  });
});
