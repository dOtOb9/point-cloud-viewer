import type { CSSProperties } from "react";

export const PLACEMENT_CLASS = {
  center: {
    backdrop: "items-center justify-center",
    panel: "max-h-[85vh]",
    header: "py-3",
    body: "gap-4 p-4",
    footer: "py-3",
  },
  side: {
    backdrop: "items-end justify-center pb-14 md:items-start md:justify-end md:pt-28",
    panel: "max-h-[45vh] md:max-h-[85vh]",
    header: "py-2 md:py-3",
    body: "gap-2 p-3 md:gap-4 md:p-4",
    footer: "py-2 md:py-3",
  },
} as const;

export const LAYER_CLASS = { normal: "z-40", top: "z-50" } as const;

export const HEADER_TONE_CLASS = {
  normal: "border-b border-black/10 dark:border-white/10",
  error: "bg-error text-on-error",
} as const;

export const ACCENT_BORDER_CLASS = {
  primary: "border-t-primary dark:border-t-primary",
  secondary: "border-t-secondary dark:border-t-secondary",
  error: "border-t-error dark:border-t-error",
} as const;

export type DialogPlacement = keyof typeof PLACEMENT_CLASS;
export type DialogLayer = keyof typeof LAYER_CLASS;
export type DialogTone = keyof typeof HEADER_TONE_CLASS;
export type DialogAccent = keyof typeof ACCENT_BORDER_CLASS;

export function backdropTintClass(placement: DialogPlacement, blurEnabled: boolean): string {
  if (placement === "side") return "";
  return blurEnabled ? "bg-black/10 backdrop-blur-sm" : "bg-black/30";
}

export function fadeStyle(shown: boolean): CSSProperties {
  return {
    transitionProperty: "opacity, transform",
    transitionDuration: shown ? "var(--motion-dialog-in)" : "var(--motion-dialog-out)",
    transitionTimingFunction: shown ? "var(--motion-ease-out)" : "var(--motion-ease-in)",
    opacity: shown ? 1 : 0,
  };
}

export function fadeAndScaleStyle(shown: boolean): CSSProperties {
  return { ...fadeStyle(shown), transform: shown ? "scale(1)" : "scale(0.96)" };
}
