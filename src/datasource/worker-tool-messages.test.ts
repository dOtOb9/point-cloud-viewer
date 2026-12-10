import { describe, expect, it } from "vitest";
import { translateForTool } from "./worker-tool-messages";

describe("translateForTool", () => {
  it("passes the messages of a conversion that is not a tool through unchanged", () => {
    const message = { type: "convert-progress", id: 3, progress: { phase: "post_processing", elapsed_secs: 1 } } as const;
    expect(translateForTool(message, new Set([4]))).toBe(message);
  });

  it("turns a tool's reading progress into tool-progress and drops its other progress", () => {
    const ids = new Set([4]);
    expect(
      translateForTool({ type: "convert-progress", id: 4, progress: { phase: "reading", points_read: 5, total_points: 9, elapsed_secs: 1 } }, ids),
    ).toEqual({ type: "tool-progress", id: 4, pointsRead: 5, totalPoints: 9 });
    expect(translateForTool({ type: "convert-progress", id: 4, progress: { phase: "post_processing", elapsed_secs: 1 } }, ids)).toBeNull();
  });

  it("turns a tool's end into tool-done and forgets the tool", () => {
    const ids = new Set([4]);
    expect(
      translateForTool(
        {
          type: "convert-done",
          id: 4,
          outputName: "o.copc.laz",
          suggestedFileName: "o.copc.laz",
          pointCount: 7,
          stageTimings: {} as never,
        },
        ids,
      ),
    ).toEqual({ type: "tool-done", id: 4, outputName: "o.copc.laz", pointCount: 7, warnings: [] });
    expect(ids.has(4)).toBe(false);
  });

  it("turns a tool's end into tool-failed and forgets the tool", () => {
    const ids = new Set([4]);
    expect(translateForTool({ type: "convert-failed", id: 4, message: "x", cancelled: true }, ids)).toEqual({
      type: "tool-failed",
      id: 4,
      message: "x",
      cancelled: true,
    });
    expect(ids.has(4)).toBe(false);
  });
});
