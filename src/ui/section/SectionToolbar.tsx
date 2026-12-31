import type { FocusEvent } from "react";
import {
  redoSectionLine,
  resetSectionLineToComputed,
  resetSectionView,
  toggleSectionEnlarged,
  undoSectionLine,
  type SectionViewContext,
} from "../../app/section-view";
import { exportSectionLine } from "../../app/section-export";
import { canRedo, canUndo } from "../../app/section-math";
import type { SectionLineState } from "../../state/layers";
import { useToolbarDragScroll } from "../toolbar/useToolbarDragScroll";

const TEXT_BUTTON_CLASS = "min-h-9 shrink-0 whitespace-nowrap rounded bg-tertiary px-3 text-xs text-on-tertiary hover:opacity-90";

function scrollKeyboardFocusIntoView(event: FocusEvent<HTMLDivElement>): void {
  if (event.target.matches(":focus-visible")) event.target.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function SectionToolbar({
  ctx,
  layerId,
  lineState,
  enlarged,
}: {
  ctx: SectionViewContext;
  layerId: string;
  lineState: SectionLineState | undefined;
  enlarged: boolean;
}) {
  const { ref, onClickCapture } = useToolbarDragScroll();
  return (
    <div
      ref={ref}
      onClickCapture={onClickCapture}
      onFocus={scrollKeyboardFocusIntoView}
      data-testid="section-toolbar"
      className="-m-1 flex min-w-0 gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain scroll-px-1 p-1 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {lineState && (
        <>
          <button
            type="button"
            onClick={() => undoSectionLine(ctx)}
            disabled={!canUndo(lineState.history)}
            className={`${TEXT_BUTTON_CLASS} disabled:opacity-40`}
            data-testid="section-undo"
          >
            元に戻す
          </button>
          <button
            type="button"
            onClick={() => redoSectionLine(ctx)}
            disabled={!canRedo(lineState.history)}
            className={`${TEXT_BUTTON_CLASS} disabled:opacity-40`}
            data-testid="section-redo"
          >
            やり直す
          </button>
          <button
            type="button"
            onClick={() => resetSectionLineToComputed(ctx)}
            disabled={lineState.history.present === lineState.original}
            className={`${TEXT_BUTTON_CLASS} disabled:opacity-40`}
            data-testid="section-reset-line"
          >
            計算した線に戻す
          </button>
          <button type="button" onClick={() => exportSectionLine(ctx, layerId, "csv")} className={TEXT_BUTTON_CLASS} data-testid="section-export-csv">
            CSV
          </button>
          <button type="button" onClick={() => exportSectionLine(ctx, layerId, "dxf")} className={TEXT_BUTTON_CLASS} data-testid="section-export-dxf">
            DXF
          </button>
        </>
      )}
      <button type="button" onClick={() => resetSectionView(ctx)} className={TEXT_BUTTON_CLASS}>
        全体を表示
      </button>
      <button
        type="button"
        onClick={() => toggleSectionEnlarged(ctx)}
        className={TEXT_BUTTON_CLASS}
        data-testid="section-panel-enlarge"
        data-closes-covering-panel={enlarged || undefined}
      >
        {enlarged ? "縮小" : "拡大"}
      </button>
    </div>
  );
}
