// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createDisplayContext, setAutoPointBudgetEnabled, type DisplayRenderer } from "../../app/display-settings";
import { BackgroundDialog } from "./pages/BackgroundDialog";
import { EdlDialog } from "./pages/EdlDialog";
import { LoadPriorityDialog } from "./pages/LoadPriorityDialog";
import { PointBudgetDialog } from "./pages/PointBudgetDialog";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function displayWithFakeRenderer() {
  const setters = {
    setBackgroundMode: vi.fn(),
    setGridEnabled: vi.fn(),
    setPointBudget: vi.fn(),
    setAutoPointBudgetEnabled: vi.fn(),
    setCenterPriorityStrength: vi.fn(),
    setMinCenterPriorityWeight: vi.fn(),
    setEdlEnabled: vi.fn(),
    setAnimationEnabled: vi.fn(),
    setRenderScale: vi.fn(),
  } satisfies DisplayRenderer;
  const defaults = { isMobile: false, renderScale: 1, movingRenderScale: null, pixelRatio: 1, pickReachCssPx: 4, pointShape: "round", edlEnabled: true, glassEnabled: true, pointBudgetMax: 1_000_000, pointBudgetStart: 1_000_000, movingFrameTargetMs: null, loadMultipliers: { stillLoad: 2, retained: 2 } } as const;
  return { display: createDisplayContext(defaults, true, () => setters), setters };
}

function mount(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  return { root, container };
}

function unmount(m: { root: ReturnType<typeof createRoot>; container: HTMLElement }) {
  act(() => m.root.unmount());
  m.container.remove();
}

describe("settings pages", () => {
  it("背景: ラジオで3つから選べ、グリッドのチェックでsetterが呼ばれる", () => {
    const { display, setters } = displayWithFakeRenderer();
    const m = mount(<BackgroundDialog display={display} open onBack={() => {}} onClose={() => {}} />);
    const radios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="background-mode"]'));
    expect(radios.map((r) => r.value)).toEqual(["solid-dark", "solid-light", "sky"]);
    expect(radios[0].checked).toBe(true);
    act(() => radios[2].click());
    expect(setters.setBackgroundMode).toHaveBeenCalledWith("sky");
    act(() => document.querySelector<HTMLInputElement>('input[name="grid-enabled"]')?.click());
    expect(setters.setGridEnabled).toHaveBeenCalledWith(false);
    unmount(m);
  });

  it("点予算: 自動調整のチェックでsetterが呼ばれる。自動中は手動の値を変えられない", () => {
    const { display, setters } = displayWithFakeRenderer();
    setAutoPointBudgetEnabled(display, false);
    const m = mount(<PointBudgetDialog display={display} open onBack={() => {}} onClose={() => {}} />);
    const input = document.querySelector<HTMLInputElement>('input[name="point-budget"]');
    expect(input?.disabled).toBe(false);
    act(() => document.querySelector<HTMLInputElement>('input[name="auto-point-budget"]')?.click());
    expect(setters.setAutoPointBudgetEnabled).toHaveBeenLastCalledWith(true);
    expect(input?.disabled).toBe(true);
    unmount(m);
  });

  it("読み込み優先(設定ページ): スライダーを動かすとsetterが数値で呼ばれる", () => {
    const { display, setters } = displayWithFakeRenderer();
    const m = mount(<LoadPriorityDialog display={display} open onBack={() => {}} onClose={() => {}} />);
    const [strength, minWeight] = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="range"]'));
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setValue?.call(strength, "8");
      strength.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(setters.setCenterPriorityStrength).toHaveBeenCalledWith(8);
    act(() => {
      setValue?.call(minWeight, "0.3");
      minWeight.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(setters.setMinCenterPriorityWeight).toHaveBeenCalledWith(0.3);
    unmount(m);
  });

  it("陰影(EDL): チェックでsetEdlEnabledが呼ばれる", () => {
    const { display, setters } = displayWithFakeRenderer();
    const m = mount(<EdlDialog display={display} open onBack={() => {}} onClose={() => {}} />);
    const box = document.querySelector<HTMLInputElement>('input[name="edl-enabled"]');
    expect(box?.checked).toBe(true);
    act(() => box?.click());
    expect(setters.setEdlEnabled).toHaveBeenCalledWith(false);
    unmount(m);
  });

  it("フッター: 戻るだけが灰色(tertiary)で置かれ、閉じるは無い", () => {
    const { display } = displayWithFakeRenderer();
    const onBack = vi.fn();
    const onClose = vi.fn();
    const m = mount(<BackgroundDialog display={display} open onBack={onBack} onClose={onClose} />);
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("button"));
    const back = buttons.find((b) => b.textContent === "戻る");
    expect(back?.className).toContain("bg-tertiary");
    expect(buttons.some((b) => b.textContent === "閉じる")).toBe(false);
    act(() => back?.click());
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    unmount(m);
  });
});
