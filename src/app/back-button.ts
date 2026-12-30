import { isAnyToolActive, stopActiveTool, type CanvasTools } from "./canvas-tools";

const CLOSABLE_SELECTOR = '[role="dialog"], [role="menu"]';

export interface BackButtonContext {
  canvasTools: CanvasTools;
  hasWorkToLose: () => boolean;
  askBeforeExit: () => void;
  exitApp: () => void;
}

export function pressBackButton(ctx: BackButtonContext): void {
  const closable = topmostClosable();
  if (closable) {
    pressEscapeOn(closable);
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

function pressEscapeOn(element: Element): void {
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}
