import { describe, expect, it } from "vitest";
import { layerStatsOf } from "./render-stats";

describe("layerStatsOf", () => {
  const drawn = [
    { key: "1:a", pointCount: 10 },
    { key: "2:a", pointCount: 20 },
    { key: "1:b", pointCount: 30 },
    { key: "12:a", pointCount: 40 },
  ];
  const loader = {
    loadingCountWithPrefix: (prefix: string) => ({ "1:": 2, "2:": 1 })[prefix] ?? 0,
    queuedCountWithPrefix: (prefix: string) => ({ "1:": 5, "2:": 0 })[prefix] ?? 0,
  };

  it("counts only the drawn nodes and loads of the given layer prefix", () => {
    expect(layerStatsOf("1:", drawn, loader)).toEqual({ drawnPoints: 40, drawnNodes: 2, loadingNodes: 2, queuedNodes: 5 });
    expect(layerStatsOf("2:", drawn, loader)).toEqual({ drawnPoints: 20, drawnNodes: 1, loadingNodes: 1, queuedNodes: 0 });
  });

  it("does not count layer 12 as layer 1", () => {
    expect(layerStatsOf("12:", drawn, loader).drawnPoints).toBe(40);
    expect(layerStatsOf("1:", drawn, loader).drawnNodes).toBe(2);
  });

  it("reports no loads without a loader", () => {
    expect(layerStatsOf("1:", [], null)).toEqual({ drawnPoints: 0, drawnNodes: 0, loadingNodes: 0, queuedNodes: 0 });
  });
});
