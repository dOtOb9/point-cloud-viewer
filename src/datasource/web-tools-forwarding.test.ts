import { describe, expect, it, vi } from "vitest";
import { webToolsOf, type WebToolRunner } from "./web-tools";

function runnerAnswering(): WebToolRunner {
  const answer = (name: string) => vi.fn(async () => ({ from: name }) as never);
  return {
    extractToCopc: answer("extractToCopc"),
    computeSectionLine: answer("computeSectionLine"),
    mergeCopcs: answer("mergeCopcs"),
    thinCopc: answer("thinCopc"),
    filterCopc: answer("filterCopc"),
    dtmCopc: answer("dtmCopc"),
    readSectionProfile: answer("readSectionProfile"),
    openRasterPreview: answer("openRasterPreview"),
    renderRasterPreview: answer("renderRasterPreview"),
    closeRasterPreview: answer("closeRasterPreview"),
    exportRasterGeoTiff: vi.fn(async () => ({ width: 1, height: 1, warnings: [], path: null, download: null })),
    cancelConversion: vi.fn(),
    fileForToolInput: vi.fn(),
  };
}

describe("webToolsOf forwards each tool to the WebSource with its arguments and returns its answer", () => {
  const options = { isMobile: false };
  it.each([
    ["extractToCopc", ["file:0", { kind: "box" }, options]],
    ["mergeCopcs", [["file:0", "file:1"], options]],
    ["thinCopc", ["file:0", { mode: "grid" }, options]],
    ["filterCopc", ["file:0", { mode: "outlier" }, options]],
    ["dtmCopc", ["file:0", { cellSize: 1 }, options]],
    ["readSectionProfile", [3, { a: 1 }, 1000]],
    ["openRasterPreview", ["file:0"]],
    ["renderRasterPreview", [5, { cellSize: 1 }]],
    ["closeRasterPreview", [5]],
    ["computeSectionLine", [3, { a: 1 }, { b: 2 }, options]],
  ] as const)("%s", async (name, args) => {
    const runner = runnerAnswering();
    const tools = webToolsOf(runner) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    await expect(tools[name](...args)).resolves.toEqual({ from: name });
    expect((runner as unknown as Record<string, ReturnType<typeof vi.fn>>)[name]).toHaveBeenCalledWith(...args);
  });
});
