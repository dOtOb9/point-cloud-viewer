import { describe, expect, it, vi } from "vitest";
import type { ViewerStatus } from "../state/viewer-status";
import { INITIAL_PREVIEW_MODEL } from "./preview-layer";
import {
  closeErrors,
  closeToolForm,
  conversionDialogVisible,
  createShellDialogsContext,
  dialogChanges,
  openDialogsForChanges,
  openToolForm,
  sameWatchedForDialogs,
  setConversionOpen,
  setSettingsOpen,
  setToolProgressOpen,
  showErrorHistory,
  watchedForDialogs,
  type WatchedForDialogs,
} from "./shell-dialogs";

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

const CONVERTING: WatchedForDialogs = { ...QUIET, dialogView: { converting: true, convertingPreviewShown: false } };

function dialogsAfter(...watched: WatchedForDialogs[]) {
  const ctx = createShellDialogsContext();
  for (const next of watched) openDialogsForChanges(ctx, next);
  return ctx;
}

describe("openDialogsForChanges", () => {
  it("opens nothing for what was already there at the start", () => {
    expect(dialogsAfter({ ...CONVERTING, errorCount: 1 }).state.get()).toMatchObject({ conversionOpen: false, errors: null });
  });

  it("opens the conversion dialog when a conversion starts, and closes it when its preview appears", () => {
    const ctx = dialogsAfter(QUIET, CONVERTING);
    expect(ctx.state.get().conversionOpen).toBe(true);

    openDialogsForChanges(ctx, { ...QUIET, dialogView: { converting: true, convertingPreviewShown: true } });

    expect(ctx.state.get().conversionOpen).toBe(false);
  });

  it("keeps a conversion dialog closed that the user closed while the same conversion runs", () => {
    const ctx = dialogsAfter(QUIET, CONVERTING);
    setConversionOpen(ctx, false);

    openDialogsForChanges(ctx, CONVERTING);
    openDialogsForChanges(ctx, { ...CONVERTING, toolRunning: true });

    expect(ctx.state.get().conversionOpen).toBe(false);
  });

  it("switches from the history to the current errors when a new error arrives", () => {
    const ctx = dialogsAfter(QUIET);
    showErrorHistory(ctx);

    openDialogsForChanges(ctx, { ...QUIET, errorCount: 1 });

    expect(ctx.state.get().errors).toBe("current");
  });

  it("shows the progress of the next tool after the last one was collapsed", () => {
    const ctx = dialogsAfter(QUIET, { ...QUIET, toolRunning: true });
    setToolProgressOpen(ctx, false);
    openDialogsForChanges(ctx, QUIET);
    expect(ctx.state.get().toolProgressOpen).toBe(false);

    openDialogsForChanges(ctx, { ...QUIET, toolRunning: true });

    expect(ctx.state.get().toolProgressOpen).toBe(true);
  });
});

describe("what the user opens and closes", () => {
  it("opens and closes the settings and the tool forms", () => {
    const ctx = createShellDialogsContext();
    setSettingsOpen(ctx, true);
    openToolForm(ctx, "thin");
    expect(ctx.state.get()).toMatchObject({ settingsOpen: true, toolForm: "thin" });

    setSettingsOpen(ctx, false);
    closeToolForm(ctx);

    expect(ctx.state.get()).toMatchObject({ settingsOpen: false, toolForm: null });
  });

  it("dismisses the errors when the current ones are closed, and not when the history is closed", () => {
    const dismiss = vi.fn();
    const ctx = dialogsAfter(QUIET, { ...QUIET, errorCount: 2 });
    closeErrors(ctx, [3, 4], dismiss);
    expect(dismiss.mock.calls).toEqual([[3], [4]]);
    expect(ctx.state.get().errors).toBeNull();

    dismiss.mockClear();
    showErrorHistory(ctx);
    closeErrors(ctx, [5], dismiss);

    expect(dismiss).not.toHaveBeenCalled();
    expect(ctx.state.get().errors).toBeNull();
  });
});

describe("watchedForDialogs", () => {
  const watch = (status: ViewerStatus) => watchedForDialogs({ status, errorCount: 2, toolRunning: true, preview: INITIAL_PREVIEW_MODEL });

  it("reads the message of an error and whether a conversion runs", () => {
    expect(watch({ kind: "error", message: "broken" })).toEqual({ ...QUIET, toolRunning: true, errorCount: 2, error: "broken" });
    expect(watch({ kind: "converting" })).toEqual({ ...CONVERTING, toolRunning: true, errorCount: 2 });
  });
});

describe("conversionDialogVisible", () => {
  it("shows a finished conversion only while its breakdown is there and no error replaced it", () => {
    expect(conversionDialogVisible(true, { kind: "converting" }, null)).toBe(true);
    expect(conversionDialogVisible(true, { kind: "ready" }, "breakdown")).toBe(true);
    expect(conversionDialogVisible(true, { kind: "opening" }, "breakdown")).toBe(true);
    expect(conversionDialogVisible(true, { kind: "ready" }, null)).toBe(false);
    expect(conversionDialogVisible(true, { kind: "ready" }, undefined)).toBe(false);
    expect(conversionDialogVisible(true, { kind: "idle" }, "breakdown")).toBe(false);
    expect(conversionDialogVisible(true, { kind: "error", message: "broken" }, "breakdown")).toBe(false);
    expect(conversionDialogVisible(false, { kind: "converting" }, null)).toBe(false);
  });
});
