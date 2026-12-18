import { describe, expect, it } from "vitest";
import { createErrorLog } from "./error-log";

describe("createErrorLog", () => {
  it("shows a reported error and keeps it in the history", () => {
    const log = createErrorLog();
    log.reportError("読めない", "tool");
    const { current, history } = log.state.get();
    expect(current.map((e) => [e.message, e.source, e.count])).toEqual([["読めない", "tool", 1]]);
    expect(history).toEqual(current);
  });

  it("counts a repeated error in both the banner and the history", () => {
    const log = createErrorLog();
    log.reportError("同じ");
    log.reportError("同じ");
    expect(log.state.get().current.map((e) => e.count)).toEqual([2]);
    expect(log.state.get().history.map((e) => e.count)).toEqual([2]);
  });

  it("dismissing an error hides it from the banner but keeps it in the history", () => {
    const log = createErrorLog();
    log.reportError("一つ目");
    log.reportError("二つ目");
    const [first] = log.state.get().current;
    log.dismissGpuError(first.id);
    expect(log.state.get().current.map((e) => e.message)).toEqual(["二つ目"]);
    expect(log.state.get().history.map((e) => e.message)).toEqual(["一つ目", "二つ目"]);
  });

  it("tells subscribers when the log changes", () => {
    const log = createErrorLog();
    let calls = 0;
    log.state.subscribe(() => calls++);
    log.reportError("x");
    log.dismissGpuError(log.state.get().current[0].id);
    expect(calls).toBe(2);
  });
});
