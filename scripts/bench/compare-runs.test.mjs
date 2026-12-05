// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compareRuns, median, spreadPercent } from "./compare-runs.mjs";

describe("compare-runs", () => {
  it("cannot judge +5% from the PF-1b R1 runs, whose spread was larger than 5% (PF-1b audit R1 F-2)", () => {
    const first = compareRuns([37.861, 42.343, 31.661], [40.402, 36.671, 36.987], 5);
    expect(first.verdict).toBe("undecidable");
    expect(first.reasons.join("\n")).toContain("baseline runs spread");
    const second = compareRuns([47.93, 49.486, 47.331], [48.221, 47.553, 46.954], 5);
    expect(second.verdict).toBe("within");
    const audit = compareRuns([45.765, 43.135, 54.52], [44.573, 52.932, 50.978], 5);
    expect(audit.verdict).toBe("undecidable");
  });

  it("judges within and exceeds when both sides are steady", () => {
    expect(compareRuns([10, 10.1, 10.2], [10.3, 10.4, 10.35], 5).verdict).toBe("within");
    expect(compareRuns([10, 10.1, 10.2], [11, 11.1, 11.05], 5).verdict).toBe("exceeds");
  });

  it("does not judge with fewer than three runs on a side", () => {
    const result = compareRuns([10, 10], [10, 10, 10], 5);
    expect(result.verdict).toBe("undecidable");
    expect(result.reasons[0]).toContain("at least 3 runs");
  });

  it("does not judge when the candidate's runs spread more than the limit", () => {
    const result = compareRuns([10, 10, 10], [9, 10, 11], 5);
    expect(result.verdict).toBe("undecidable");
    expect(result.reasons.join("\n")).toContain("candidate runs spread 20.0%");
  });

  it("measures the spread as max minus min over the median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(spreadPercent([9, 10, 11])).toBeCloseTo(20);
  });
});

describe("compare-runs with every run of the day", () => {
  it("cannot judge when the runs of both PF-1b R1 rounds are given together, though the second round alone looked steady", () => {
    const baseline = [37.861, 42.343, 31.661, 47.93, 49.486, 47.331];
    const candidate = [40.402, 36.671, 36.987, 48.221, 47.553, 46.954];
    expect(compareRuns(baseline.slice(3), candidate.slice(3), 5).verdict).toBe("within");
    expect(compareRuns(baseline, candidate, 5).verdict).toBe("undecidable");
  });
});
