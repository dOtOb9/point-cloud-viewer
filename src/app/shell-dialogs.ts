import type { ViewerStatus } from "../state/viewer-status";
import { conversionDialogChange, hasConvertingPreview, type ConversionDialogChange, type ConversionDialogView, type PreviewModel } from "./preview-layer";
import { createStore, type Store } from "./store";

export type ToolForm = "thin" | "filter" | "dtm";
export type ErrorView = "current" | "history";

export interface ShellDialogs {
  readonly settingsOpen: boolean;
  readonly toolForm: ToolForm | null;
  readonly conversionOpen: boolean;
  readonly toolProgressOpen: boolean;
  readonly errors: ErrorView | null;
}

export interface ShellDialogsContext {
  state: Store<ShellDialogs>;
  watched: Store<WatchedForDialogs | null>;
}

const NOTHING_OPENED: ShellDialogs = { settingsOpen: false, toolForm: null, conversionOpen: false, toolProgressOpen: true, errors: null };

export function createShellDialogsContext(): ShellDialogsContext {
  return { state: createStore(NOTHING_OPENED), watched: createStore<WatchedForDialogs | null>(null) };
}

function change(ctx: ShellDialogsContext, changed: Partial<ShellDialogs>): void {
  ctx.state.set({ ...ctx.state.get(), ...changed });
}

export function setSettingsOpen(ctx: ShellDialogsContext, settingsOpen: boolean): void {
  change(ctx, { settingsOpen });
}

export function openToolForm(ctx: ShellDialogsContext, toolForm: ToolForm): void {
  change(ctx, { toolForm });
}

export function closeToolForm(ctx: ShellDialogsContext): void {
  change(ctx, { toolForm: null });
}

export function setConversionOpen(ctx: ShellDialogsContext, conversionOpen: boolean): void {
  change(ctx, { conversionOpen });
}

export function setToolProgressOpen(ctx: ShellDialogsContext, toolProgressOpen: boolean): void {
  change(ctx, { toolProgressOpen });
}

export function showErrorHistory(ctx: ShellDialogsContext): void {
  change(ctx, { errors: "history" });
}

export function closeErrors(ctx: ShellDialogsContext, shownErrorIds: readonly number[], dismissError: (id: number) => void): void {
  if (ctx.state.get().errors === "current") {
    for (const id of shownErrorIds) dismissError(id);
  }
  change(ctx, { errors: null });
}

export interface WatchedForDialogs {
  readonly toolRunning: boolean;
  readonly errorCount: number;
  readonly error: string | null;
  readonly dialogView: ConversionDialogView;
}

export interface DialogChanges {
  readonly conversion: ConversionDialogChange;
  readonly showCurrentErrors: boolean;
  readonly showToolProgress: boolean;
}

export function sameWatchedForDialogs(a: WatchedForDialogs, b: WatchedForDialogs): boolean {
  return (
    a.toolRunning === b.toolRunning &&
    a.errorCount === b.errorCount &&
    a.error === b.error &&
    a.dialogView.converting === b.dialogView.converting &&
    a.dialogView.convertingPreviewShown === b.dialogView.convertingPreviewShown
  );
}

export function dialogChanges(prev: WatchedForDialogs, next: WatchedForDialogs): DialogChanges {
  return {
    conversion: conversionDialogChange(prev.dialogView, next.dialogView),
    showCurrentErrors: next.errorCount > prev.errorCount || (next.error !== null && next.error !== prev.error),
    showToolProgress: next.toolRunning && !prev.toolRunning,
  };
}

export function watchedForDialogs(viewer: {
  status: ViewerStatus;
  errorCount: number;
  toolRunning: boolean;
  preview: PreviewModel;
}): WatchedForDialogs {
  return {
    toolRunning: viewer.toolRunning,
    errorCount: viewer.errorCount,
    error: viewer.status.kind === "error" ? viewer.status.message : null,
    dialogView: { converting: viewer.status.kind === "converting", convertingPreviewShown: hasConvertingPreview(viewer.preview) },
  };
}

export function openDialogsForChanges(ctx: ShellDialogsContext, next: WatchedForDialogs): void {
  const prev = ctx.watched.get();
  if (prev !== null && sameWatchedForDialogs(prev, next)) return;
  ctx.watched.set(next);
  if (prev === null) return;
  const { conversion, showCurrentErrors, showToolProgress } = dialogChanges(prev, next);
  if (conversion !== "keep") setConversionOpen(ctx, conversion === "open");
  if (showCurrentErrors) change(ctx, { errors: "current" });
  if (showToolProgress) setToolProgressOpen(ctx, true);
}

export function conversionDialogVisible(conversionOpen: boolean, status: ViewerStatus, breakdownText: string | null | undefined): boolean {
  if (!conversionOpen) return false;
  switch (status.kind) {
    case "converting":
      return true;
    case "opening":
    case "ready":
      return breakdownText != null;
    case "idle":
    case "error":
      return false;
  }
}
