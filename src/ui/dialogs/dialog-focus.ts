const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function moveFocusIntoPanel(panel: HTMLElement): () => void {
  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const body = panel.querySelector<HTMLElement>("[data-dialog-body]");
  const target = body?.querySelector<HTMLElement>(FOCUSABLE) ?? panel;
  target.focus({ preventScroll: true });
  return () => previouslyFocused?.focus();
}

export function wrapFocusAtPanelEdge(panel: HTMLElement, direction: "forward" | "backward"): boolean {
  const controls = panel.querySelectorAll<HTMLElement>(FOCUSABLE);
  if (controls.length === 0) return true;
  const first = controls[0];
  const last = controls[controls.length - 1];
  const focused = document.activeElement;
  const atEdge = direction === "forward" ? focused === last : focused === first || focused === panel;
  if (!atEdge) return false;
  (direction === "forward" ? first : last).focus();
  return true;
}
