import { isFileOpenBusy, type ViewerStatus } from "../state/viewer-status";
import { isAnyToolActive, stopActiveTool, type CanvasTools } from "./canvas-tools";

const CLOSABLE_SELECTOR = '[role="dialog"], [role="menu"]';
const COVERING_PANEL_CLOSER_SELECTOR = "[data-closes-covering-panel]";

export interface BackButtonContext {
  canvasTools: CanvasTools;
  hasWorkToLose: () => boolean;
  askBeforeExit: () => void;
  exitApp: () => void;
}

export function hasWorkToLose(layerCount: number, status: ViewerStatus): boolean {
  return layerCount > 0 || isFileOpenBusy(status);
}

export function pressBackButton(ctx: BackButtonContext): void {
  const closable = topmostClosable();
  const coveringPanelCloser = topmostCoveringPanelCloser();
  if (closable) {
    pressEscapeOn(closable);
  } else if (coveringPanelCloser) {
    coveringPanelCloser.click();
  } else if (isAnyToolActive(ctx.canvasTools)) {
    stopActiveTool(ctx.canvasTools);
  } else if (ctx.hasWorkToLose()) {
    ctx.askBeforeExit();
  } else {
    ctx.exitApp();
  }
}

function topmostClosable(): Element | null {
  const focused = document.activeElement?.closest(CLOSABLE_SELECTOR);
  const shown = document.querySelectorAll(CLOSABLE_SELECTOR);
  return focused ?? shown[shown.length - 1] ?? null;
}

function topmostCoveringPanelCloser(): HTMLElement | null {
  const closers = document.querySelectorAll<HTMLElement>(COVERING_PANEL_CLOSER_SELECTOR);
  return closers[closers.length - 1] ?? null;
}

function pressEscapeOn(element: Element): void {
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}
