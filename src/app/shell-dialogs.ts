import { conversionDialogChange, type ConversionDialogChange, type ConversionDialogView } from "./preview-layer";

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
