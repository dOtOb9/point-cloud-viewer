// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function setup(open: boolean, onClose: () => void, accent?: "primary" | "secondary" | "error") {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = (isOpen: boolean) =>
    act(() => {
      root.render(
        <Dialog open={isOpen} title="テスト" accent={accent} onClose={onClose} footer={<button type="button">フッター</button>}>
          <button type="button" data-testid="first">
            本文のボタン
          </button>
        </Dialog>,
      );
    });
  render(open);
  return { container, render, root };
}

describe("Dialog", () => {
  it("閉じているときは何も描画しない", () => {
    const { container } = setup(false, () => {});
    expect(container.innerHTML).toBe("");
  });

  it("開くと本文の最初の操作要素にフォーカスが移り、EscでonCloseが呼ばれる", () => {
    const onClose = vi.fn();
    const { container } = setup(true, onClose);
    const first = container.querySelector('[data-testid="first"]');
    expect(document.activeElement).toBe(first);
    act(() => {
      first?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("moves focus into the body on open without scrolling it", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      const { container } = setup(true, () => {});
      const first = container.querySelector('[data-testid="first"]');
      expect(focus.mock.contexts).toEqual([first]);
      expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    } finally {
      focus.mockRestore();
    }
  });

  it("✕ボタンは無い", () => {
    const { container } = setup(true, () => {});
    expect(container.querySelector('button[aria-label="閉じる"]')).toBeNull();
  });

  it("閉じるとフォーカスが元の要素へ戻る", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const { render } = setup(false, () => {});
    render(true);
    render(false);
    expect(document.activeElement).toBe(opener);
  });

  const press = (down: Element, up: Element) => {
    act(() => {
      down.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      up.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  };

  it("暗幕クリック(押すのも離すのも暗幕)でonCloseが呼ばれる", () => {
    const onClose = vi.fn();
    const { container } = setup(true, onClose);
    const backdrop = container.querySelector('[role="dialog"]')?.parentElement as Element;
    press(backdrop, backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("パネル内のクリックでは閉じない", () => {
    const onClose = vi.fn();
    const { container } = setup(true, onClose);
    const panel = container.querySelector('[role="dialog"]') as Element;
    press(panel, panel);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("暗幕はぼかしで、暗幕クリックで閉じる(パネル内では閉じない)", () => {
    const onClose = vi.fn();
    const { container } = setup(true, onClose);
    const panel = container.querySelector('[role="dialog"]') as Element;
    const backdrop = panel.parentElement as HTMLElement;
    expect(backdrop.className).toContain("backdrop-blur");
    expect(backdrop.className).not.toContain("bg-black/50");
    press(panel, panel);
    expect(onClose).not.toHaveBeenCalled();
    press(backdrop, backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("パネル内で押して暗幕で離しても閉じない", () => {
    const onClose = vi.fn();
    const { container } = setup(true, onClose);
    const panel = container.querySelector('[role="dialog"]') as Element;
    const backdrop = panel.parentElement as Element;
    press(panel, backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("the panel is glass (blur + translucent tint), not opaque white/slate", () => {
    const { container } = setup(true, () => {});
    const panel = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(panel.className).toContain("backdrop-blur-md");
    expect(panel.className).toContain("bg-white/65");
    expect(panel.className).toContain("dark:bg-slate-950/70");
  });

  it("with glassEnabled=false (mobile profile) the panel is an opaque tint without blur", () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("pointer: coarse"), media: q }) as MediaQueryList) as typeof window.matchMedia;
    try {
      const { container } = setup(true, () => {});
      const panel = container.querySelector('[role="dialog"]') as HTMLElement;
      expect(panel.className).not.toContain("backdrop-blur");
      expect(panel.className).toContain("bg-white ");
    } finally {
      window.matchMedia = original;
    }
  });

  it.each(["primary", "secondary", "error"] as const)("keeps the %s top border color in both light and dark themes", (accent) => {
    const { container } = setup(true, () => {}, accent);
    const panel = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(panel.classList).toContain(`border-t-${accent}`);
    expect(panel.classList).toContain(`dark:border-t-${accent}`);
  });
});
