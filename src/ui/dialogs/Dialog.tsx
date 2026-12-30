import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { defaultRenderSettings, readDeviceProfileInput } from "../../renderer/device-profile";
import { glassSurfaceClass } from "../common/glass";
import { useTransitionMount } from "../common/useTransitionMount";
import { DialogBackdrop } from "./DialogBackdrop";
import { moveFocusIntoPanel, wrapFocusAtPanelEdge } from "./dialog-focus";
import {
  ACCENT_BORDER_CLASS,
  HEADER_TONE_CLASS,
  LAYER_CLASS,
  PLACEMENT_CLASS,
  backdropTintClass,
  fadeAndScaleStyle,
  fadeStyle,
  type DialogAccent,
  type DialogLayer,
  type DialogPlacement,
  type DialogTone,
} from "./dialog-layout";

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
  fitContent?: boolean;
  placement?: DialogPlacement;
  layer?: DialogLayer;
  tone?: DialogTone;
  accent?: DialogAccent;
}

const EXIT_MS = 120;

export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  widthClass = "max-w-lg",
  fitContent = false,
  placement = "center",
  layer = "normal",
  tone = "normal",
  accent = "primary",
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const [blurEnabled] = useState(() => defaultRenderSettings(readDeviceProfileInput()).glassEnabled);

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;

    return moveFocusIntoPanel(panel);
  }, [open]);

  const { mounted, shown } = useTransitionMount(open, EXIT_MS);

  if (!mounted) return null;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key === "Tab") {
      const direction = e.shiftKey ? "backward" : "forward";
      const wrapped = wrapFocusAtPanelEdge(e.currentTarget, direction);

      if (wrapped) e.preventDefault();
    }
  };

  const placementClass = PLACEMENT_CLASS[placement];

  return (
    <DialogBackdrop
      onClose={onClose}
      style={fadeStyle(shown)}
      className={`fixed inset-0 flex p-3 md:p-4 ${LAYER_CLASS[layer]} ${placementClass.backdrop} ${backdropTintClass(placement, blurEnabled)} ${shown ? "" : "pointer-events-none"}`}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={fadeAndScaleStyle(shown)}
        onKeyDown={onKeyDown}
        className={`flex w-full flex-col overflow-hidden rounded-2xl border-t-[3px] shadow-2xl outline-none ${placementClass.panel} ${widthClass} ${fitContent ? "md:w-fit" : ""} ${glassSurfaceClass(blurEnabled)} ${ACCENT_BORDER_CLASS[accent]}`}
      >
        <div className={`px-4 text-center ${placementClass.header} ${HEADER_TONE_CLASS[tone]}`}>
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
        </div>
        <div data-dialog-body className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${placementClass.body}`}>
          {children}
        </div>
        {footer && (
          <div className={`flex flex-wrap items-center justify-center gap-2 border-t border-black/10 px-4 dark:border-white/10 ${placementClass.footer}`}>{footer}</div>
        )}
      </div>
    </DialogBackdrop>
  );
}
