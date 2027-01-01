// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCloudLayer, layersWithFakeRenderer } from "../../app/fake-layers";
import { createSectionViewContext } from "../../app/section-view";
import { newHistory } from "../../app/section-math";
import { asFirefoxWheel } from "../../renderer/fake-firefox-wheel";
import { useStore } from "../../state/useStore";
import { pressBackButton } from "../../app/back-button";
import { createCanvasTools } from "../../app/canvas-tools";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import type { LayerContext } from "../../app/layer-operations";
import type { SectionViewContext } from "../../app/section-view";
import type { DataSource } from "../../datasource/api/DataSource";
import { SectionPanel } from "./SectionPanel";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function Panel({ layers, ctx }: { layers: LayerContext; ctx: SectionViewContext }) {
  const sectionView = useStore(ctx.state);
  return <SectionPanel layers={layers} section={{ sectionView, sectionContext: ctx }} glassEnabled={false} />;
}

function mountClosedPanel() {
  const saveText = vi.fn<DataSource["tools"]["saveText"]>(async () => {});
  const source = { tools: { saveText } } as unknown as DataSource;
  const points = new Float32Array([0, 1, 10, 2]);
  const section = {
    a: [0, 0, 0],
    b: [10, 0, 0],
    up: [0, 0, 1],
    thickness: 1,
    sourceLayerId: "source",
    linePreset: "ground",
    line: { original: { points }, history: newHistory({ points }) },
  };
  const { layers } = layersWithFakeRenderer(fakeCloudLayer("layer-1", { section }));
  const ctx = createSectionViewContext({
    getSource: () => source,
    getLayersState: layers.state.get,
    reportError: () => {},
    setSectionLineHistory: () => {},
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<Panel layers={layers} ctx={ctx} />));
  return {
    saveText,
    open: () => act(() => ctx.state.set({ ...ctx.state.get(), openLayerId: "layer-1" })),
    enlarged: () => ctx.state.get().enlarged,
    view: () => ctx.state.get().view,
    showView: (view: { scale: number; offsetX: number; offsetY: number }) => act(() => ctx.state.set({ ...ctx.state.get(), view })),
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function idleCanvasTools() {
  return createCanvasTools({
    getCanvas: () => null,
    getViewSnapshot: () => null,
    pickPoint: async () => null,
    addMeasurement: () => {},
    selectLayer: () => {},
    setDoubleTapFlyAllowed: () => {},
    getToolContext: () => ({ reportError: () => {} }) as unknown as PointCloudToolsContext,
  });
}

function enlargeButton(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>('[data-testid="section-panel-enlarge"]')!;
}

function toolbarWithWidths(scrollWidth: number, clientWidth: number): HTMLElement {
  const toolbar = enlargeButton().parentElement!;
  Object.defineProperty(toolbar, "scrollWidth", { value: scrollWidth, configurable: true });
  Object.defineProperty(toolbar, "clientWidth", { value: clientWidth, configurable: true });
  return toolbar;
}

function overflowingToolbar(): HTMLElement {
  return toolbarWithWidths(500, 200);
}

function dragFromButtonAndClick(button: HTMLButtonElement) {
  mouse(button, "pointerdown", 100);
  mouse(window, "pointermove", 88);
  mouse(window, "pointerup", 88);
  act(() => button.click());
}

function mouse(target: EventTarget, type: string, clientX: number) {
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, button: 0, clientX });
    Object.defineProperty(event, "pointerType", { value: "mouse" });
    target.dispatchEvent(event);
  });
}

describe("断面図のボタンの列", () => {
  let panel: ReturnType<typeof mountClosedPanel>;

  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    panel = mountClosedPanel();
    expect(enlargeButton()).toBeNull();
    panel.open();
  });

  afterEach(() => {
    panel.cleanup();
    vi.unstubAllGlobals();
  });

  it("拡大しているときに Android の「戻る」を押すと縮小し、アプリは終了しない", () => {
    const exitApp = vi.fn();
    const askBeforeExit = vi.fn();
    const pressBack = () => act(() => pressBackButton({ canvasTools: idleCanvasTools(), hasWorkToLose: () => true, askBeforeExit, exitApp }));
    act(() => enlargeButton().click());
    expect(panel.enlarged()).toBe(true);

    pressBack();
    expect(panel.enlarged()).toBe(false);
    expect(askBeforeExit).not.toHaveBeenCalled();

    pressBack();
    expect(panel.enlarged()).toBe(false);
    expect(askBeforeExit).toHaveBeenCalledTimes(1);
    expect(exitApp).not.toHaveBeenCalled();
  });

  it("ボタンの文字は折り返さず、列は横にスクロールできる。レイヤーの名前は列の外にある", () => {
    const toolbar = enlargeButton().parentElement!;
    expect(toolbar.classList).toContain("overflow-x-auto");
    const buttons = [...toolbar.querySelectorAll("button")];
    expect(buttons).toHaveLength(7);
    for (const button of buttons) {
      expect(button.classList).toContain("whitespace-nowrap");
      expect(button.classList).toContain("shrink-0");
    }
    expect(toolbar.querySelector("h2")).toBeNull();
  });

  it("断面図が後から開いても、ホイールで列が横に動く", () => {
    const toolbar = overflowingToolbar();
    act(() => {
      toolbar.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120 }));
    });
    expect(toolbar.scrollLeft).toBe(120);
  });

  it("ピンチの wheel では列が横に動かない", () => {
    const toolbar = overflowingToolbar();
    act(() => {
      toolbar.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120, ctrlKey: true }));
    });
    expect(toolbar.scrollLeft).toBe(0);
  });

  it("断面図の上のホイールは、カーソルの下の点を動かさずに拡大する。Firefox の3行も1段の約1.1倍になる", () => {
    panel.showView({ scale: 2, offsetX: 10, offsetY: 100 });
    const area = document.querySelector<HTMLElement>('[data-testid="section-canvas"]')!.parentElement!;
    area.getBoundingClientRect = () => ({ left: 30, top: 40 }) as DOMRect;
    const wheel = asFirefoxWheel(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: 80, clientY: 100 }), -3);
    act(() => {
      area.dispatchEvent(wheel);
    });
    const view = panel.view()!;
    expect(wheel.defaultPrevented).toBe(true);
    expect(view.scale).toBeCloseTo(2 * 1.105, 2);
    expect((50 - view.offsetX) / view.scale).toBeCloseTo((50 - 10) / 2);
    expect((view.offsetY - 60) / view.scale).toBeCloseTo((100 - 60) / 2);
  });

  it("マウスのドラッグで列が動き、ドラッグの終わりのクリックではボタンが押されない", () => {
    const toolbar = overflowingToolbar();
    const button = enlargeButton();
    mouse(button, "pointerdown", 100);
    mouse(window, "pointermove", 40);
    mouse(window, "pointerup", 40);
    act(() => button.click());
    expect(toolbar.scrollLeft).toBe(60);
    expect(panel.enlarged()).toBe(false);
  });

  it("列がはみ出していなければ、ボタンの上で12px動いて離しても押される", () => {
    const toolbar = toolbarWithWidths(200, 200);
    dragFromButtonAndClick(enlargeButton());
    expect(panel.enlarged()).toBe(true);
    expect(toolbar.scrollLeft).toBe(0);
  });

  it("列がはみ出していれば、ボタンの上で12px動いて離すと押されない", () => {
    const toolbar = overflowingToolbar();
    dragFromButtonAndClick(enlargeButton());
    expect(toolbar.scrollLeft).toBe(12);
    expect(panel.enlarged()).toBe(false);
  });

  it.each(["csv", "dxf"])("%s のボタンを押すと、その形式で断面線を書き出す", (format) => {
    act(() => document.querySelector<HTMLButtonElement>(`[data-testid="section-export-${format}"]`)!.click());
    expect(panel.saveText).toHaveBeenCalledTimes(1);
    expect(panel.saveText).toHaveBeenCalledWith(`layer-1.copc.laz-断面線.${format}`, expect.any(String), format);
  });

  it("ドラッグせずに押すと、ボタンは動く", () => {
    const button = enlargeButton();
    mouse(button, "pointerdown", 100);
    mouse(window, "pointerup", 100);
    act(() => button.click());
    expect(panel.enlarged()).toBe(true);
  });

  it("キーボードでフォーカスしたボタンだけを、見える位置まで送る", () => {
    const button = enlargeButton();
    const scrollIntoView = vi.fn();
    button.scrollIntoView = scrollIntoView;
    const focusVisible = vi.spyOn(button, "matches").mockReturnValue(false);
    act(() => button.focus());
    expect(scrollIntoView).not.toHaveBeenCalled();
    act(() => button.blur());
    focusVisible.mockReturnValue(true);
    act(() => button.focus());
    expect(focusVisible).toHaveBeenCalledWith(":focus-visible");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });
});
