import { describe, expect, it } from "vitest";
import { dialogChanges, sameWatchedForDialogs, type WatchedForDialogs } from "./shell-dialogs";

const QUIET: WatchedForDialogs = { toolRunning: false, errorCount: 0, error: null, dialogView: { converting: false, convertingPreviewShown: false } };

describe("dialogChanges", () => {
  it("changes nothing when nothing watched changed", () => {
    expect(dialogChanges(QUIET, QUIET)).toEqual({ conversion: "keep", showCurrentErrors: false, showToolProgress: false });
  });

  it("opens the conversion dialog when a conversion starts", () => {
    expect(dialogChanges(QUIET, { ...QUIET, dialogView: { converting: true, convertingPreviewShown: false } }).conversion).toBe("open");
  });

  it("shows the current errors when a GPU error is added", () => {
    expect(dialogChanges(QUIET, { ...QUIET, errorCount: 1 }).showCurrentErrors).toBe(true);
  });

  it("does not show the errors again when an error is dismissed", () => {
    expect(dialogChanges({ ...QUIET, errorCount: 2 }, { ...QUIET, errorCount: 1 }).showCurrentErrors).toBe(false);
  });

  it("shows the current errors when the viewer error changes to a new message", () => {
    expect(dialogChanges({ ...QUIET, error: "a" }, { ...QUIET, error: "b" }).showCurrentErrors).toBe(true);
  });

  it("does not show the errors when the viewer error is cleared", () => {
    expect(dialogChanges({ ...QUIET, error: "a" }, QUIET).showCurrentErrors).toBe(false);
  });

  it("reopens the tool progress when a tool starts, and not when it ends", () => {
    expect(dialogChanges(QUIET, { ...QUIET, toolRunning: true }).showToolProgress).toBe(true);
    expect(dialogChanges({ ...QUIET, toolRunning: true }, QUIET).showToolProgress).toBe(false);
  });
});

describe("sameWatchedForDialogs", () => {
  it("compares every watched value, including the nested conversion view", () => {
    expect(sameWatchedForDialogs(QUIET, { ...QUIET, dialogView: { ...QUIET.dialogView } })).toBe(true);
    expect(sameWatchedForDialogs(QUIET, { ...QUIET, dialogView: { converting: false, convertingPreviewShown: true } })).toBe(false);
    expect(sameWatchedForDialogs(QUIET, { ...QUIET, toolRunning: true })).toBe(false);
  });
});
