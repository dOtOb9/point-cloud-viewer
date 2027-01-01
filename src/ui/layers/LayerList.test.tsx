// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { fakeCloudLayer, layersWithFakeRenderer, previewWithoutRuns } from "../../app/fake-layers";
import { layerSelection, selectLayer, setLayerClassVisible, setLayerFoundClasses, setLayerVisible, toggleLayerSelection } from "../../app/layer-operations";
import type { ViewerStatus } from "../../state/viewer-status";
import { LayerList } from "./LayerList";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const READY: ViewerStatus = { kind: "ready" };

function firstOfTwoSelected() {
  const { layers, renderer } = layersWithFakeRenderer(fakeCloudLayer("layer-1"), fakeCloudLayer("layer-2", { visible: false }));
  selectLayer(layers, "layer-1");
  const selection = () => layerSelection(layers.state.get(), layers.extraSelectedIds.get());
  return { layers, renderer, selection };
}

function mount(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  return () => {
    act(() => root.unmount());
    container.remove();
  };
}

describe("LayerList", () => {
  it("チェックで表示を切り替える。行の選択は起きない", () => {
    const { layers, renderer, selection } = firstOfTwoSelected();
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={READY} />);
    const boxes = document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes).toHaveLength(2);
    expect(boxes[0].checked).toBe(true);
    expect(boxes[1].checked).toBe(false);
    act(() => boxes[1].click());
    expect(renderer.setLayerVisible).toHaveBeenCalledWith("layer-2", true);
    expect(boxes[1].checked).toBe(true);
    expect(selection().selectedLayerId).toBe("layer-1");
    cleanup();
  });

  it("Ctrl+クリックは追加/解除、Shift+クリックは範囲選択（L2-F）", () => {
    const { layers, selection } = firstOfTwoSelected();
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={READY} />);
    const rows = document.querySelectorAll<HTMLElement>('[data-testid="layer-row"]');
    act(() => {
      rows[1].dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    });
    expect(selection()).toMatchObject({ selectedLayerId: "layer-2", selectedLayerIds: ["layer-1", "layer-2"] });
    selectLayer(layers, "layer-1");
    act(() => {
      rows[1].dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    });
    expect(selection()).toMatchObject({ selectedLayerId: "layer-1", selectedLayerIds: ["layer-1", "layer-2"] });
    cleanup();
  });

  it("行クリックで選択", () => {
    const { layers, selection } = firstOfTwoSelected();
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={READY} />);
    const rows = document.querySelectorAll<HTMLElement>('[data-testid="layer-row"]');
    act(() => rows[1].click());
    expect(selection().selectedLayerIds).toEqual(["layer-2"]);
    expect([...rows].map((row) => row.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    cleanup();
  });

  it("右クリックでメニューが出て「削除」でremoveLayerが呼ばれ、メニューは閉じる", () => {
    const { layers, selection } = firstOfTwoSelected();
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={READY} />);
    const rows = document.querySelectorAll<HTMLElement>('[data-testid="layer-row"]');
    act(() => {
      rows[1].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 20 }));
    });
    const items = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="layer-context-menu"] button'));
    expect(items.map((i) => i.textContent)).toEqual(["移動", "一緒に選ぶ", "削除"]);
    act(() => items[2].click());
    expect(selection().layers.map((l) => l.id)).toEqual(["layer-1"]);
    expect(document.querySelector('[data-testid="layer-context-menu"]')).toBeNull();
    cleanup();
  });

  it("adds a layer to the selection from the menu, and takes it out again", () => {
    const { layers, selection } = firstOfTwoSelected();
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={READY} />);
    const secondRow = () => document.querySelectorAll<HTMLElement>('[data-testid="layer-row"]')[1];
    const chooseFromMenu = (label: string) => {
      act(() => void secondRow().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
      const items = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="layer-context-menu"] button'));
      act(() => items.find((item) => item.textContent === label)!.click());
    };

    chooseFromMenu("一緒に選ぶ");
    expect([...selection().selectedLayerIds].sort()).toEqual(["layer-1", "layer-2"]);
    expect(document.querySelector('[data-testid="layer-context-menu"]')).toBeNull();

    chooseFromMenu("選択から外す");
    expect(selection().selectedLayerIds).toEqual(["layer-1"]);
    cleanup();
  });

  it("keeps the selection when the layer of the open menu is already gone", () => {
    const { layers, selection } = firstOfTwoSelected();
    toggleLayerSelection(layers, "layer-that-is-gone");
    expect(selection().selectedLayerIds).toEqual(["layer-1"]);
  });

  it("ダブルクリックと、メニューの「移動」でfocusLayerが呼ばれる", () => {
    const { layers, renderer } = firstOfTwoSelected();
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={READY} />);
    const rows = document.querySelectorAll<HTMLElement>('[data-testid="layer-row"]');
    act(() => {
      rows[1].dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    });
    expect(renderer.focusLayer).toHaveBeenCalledWith("layer-2", undefined);
    act(() => {
      rows[0].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    act(() => document.querySelector<HTMLElement>('[data-testid="layer-context-menu"] button')?.click());
    expect(renderer.focusLayer).toHaveBeenLastCalledWith("layer-1", undefined);
    expect(document.querySelector('[data-testid="layer-context-menu"]')).toBeNull();
    cleanup();
  });

  it("Escと外側クリックでメニューが閉じる", () => {
    const { layers, selection } = firstOfTwoSelected();
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={READY} />);
    const row = document.querySelector<HTMLElement>('[data-testid="layer-row"]');
    const open = () =>
      act(() => {
        row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      });
    open();
    expect(document.querySelector('[data-testid="layer-context-menu"]')).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[data-testid="layer-context-menu"]')).toBeNull();
    open();
    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(document.querySelector('[data-testid="layer-context-menu"]')).toBeNull();
    expect(selection().layers).toHaveLength(2);
    cleanup();
  });

  it("読み込み中は「読み込み中…」の行が出る", () => {
    const { layers } = firstOfTwoSelected();
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={{ kind: "opening" }} />);
    expect(document.body.textContent).toContain("読み込み中…");
    cleanup();
  });
});

describe("LayerList の分類", () => {
  const GROUND_AND_BUILDING = (1n << 2n) | (1n << 6n);
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="layer-class-row"]')];
  const toggle = () => document.querySelector<HTMLButtonElement>('[data-testid="layer-classes-toggle"]');

  function mounted(foundClasses: bigint) {
    const { layers, renderer } = layersWithFakeRenderer(fakeCloudLayer("layer-1", { foundClasses }), fakeCloudLayer("layer-2"));
    selectLayer(layers, "layer-2");
    const cleanup = mount(<LayerList layers={layers} preview={previewWithoutRuns()} status={READY} />);
    return { layers, renderer, cleanup };
  }

  it("最初は閉じていて、開くと色・番号・名前の子の行が出る。親の行の数は増えない", () => {
    const { layers, cleanup } = mounted(GROUND_AND_BUILDING);
    expect(rows()).toHaveLength(0);
    expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
    act(() => toggle()?.click());
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(toggle()?.getAttribute("aria-controls") ?? "")?.getAttribute("aria-label")).toBe("layer-1.copc.lazの分類");
    expect(rows().map((row) => row.querySelector("label")?.textContent)).toEqual(["2地表", "6建物"]);
    expect(rows()[0].querySelector<HTMLElement>("label > span")?.style.backgroundColor).toBe("rgb(140, 102, 56)");
    expect(document.querySelectorAll('[data-testid="layer-row"]')).toHaveLength(2);
    expect(layers.state.get().selectedLayerId).toBe("layer-2");
    act(() => toggle()?.click());
    expect(rows()).toHaveLength(0);
    cleanup();
  });

  it("子の行のチェックを外すと分類が隠れ、親の行に印が出る。戻すと消える", () => {
    const { layers, renderer, cleanup } = mounted(GROUND_AND_BUILDING);
    act(() => toggle()?.click());
    const building = () => rows()[1].querySelector<HTMLInputElement>("input")!;
    const badge = () => document.querySelectorAll('[data-testid="layer-hidden-classes-badge"]');
    expect(badge()).toHaveLength(0);
    act(() => building().click());
    expect(building().checked).toBe(false);
    expect(rows()[0].querySelector<HTMLInputElement>("input")!.checked).toBe(true);
    expect(renderer.setLayerHiddenClasses).toHaveBeenLastCalledWith("layer-1", 1n << 6n);
    expect(badge()).toHaveLength(1);
    expect(layers.state.get().selectedLayerId).toBe("layer-2");
    act(() => building().click());
    expect(building().checked).toBe(true);
    expect(badge()).toHaveLength(0);
    cleanup();
  });

  const parent = () => document.querySelector<HTMLInputElement>('[data-testid="layer-row"] input')!;
  const parentState = () => (parent().indeterminate ? "some" : parent().checked ? "all" : "none");
  const checks = () => rows().map((row) => row.querySelector<HTMLInputElement>("input")!.checked);
  const only = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid="layer-class-only"]')];
  const notes = () => [...document.querySelectorAll('[data-testid="hidden-classes-note"]')];

  it("「これだけ」で他の分類を隠すと親が横線になり、親を押すと全部出る。後から見つかった分類は隠れたまま出る", () => {
    const { layers, renderer, cleanup } = mounted(GROUND_AND_BUILDING);
    act(() => toggle()?.click());
    expect(parentState()).toBe("all");
    expect(only()[0].getAttribute("aria-label")).toBe("2 地表 これだけ表示");
    act(() => only()[0].click());
    expect(checks()).toEqual([true, false]);
    expect(parentState()).toBe("some");
    act(() => setLayerFoundClasses(layers, "layer-1", GROUND_AND_BUILDING | (1n << 9n)));
    expect(checks()).toEqual([true, false, false]);
    act(() => parent().click());
    expect(checks()).toEqual([true, true, true]);
    expect(parentState()).toBe("all");
    expect(renderer.setLayerVisible).not.toHaveBeenCalled();
    expect(renderer.setLayerHiddenClasses).toHaveBeenLastCalledWith("layer-1", 0n);
    expect(layers.state.get().selectedLayerId).toBe("layer-2");
    cleanup();
  });

  it("分類を全部隠すと親のチェックが外れ、親を押すと全部の分類が出る", () => {
    const { renderer, cleanup } = mounted(GROUND_AND_BUILDING);
    act(() => toggle()?.click());
    act(() => rows()[0].querySelector<HTMLInputElement>("input")!.click());
    act(() => rows()[1].querySelector<HTMLInputElement>("input")!.click());
    expect(parentState()).toBe("none");
    act(() => parent().click());
    expect(parentState()).toBe("all");
    expect(checks()).toEqual([true, true]);
    expect(renderer.setLayerVisible).toHaveBeenLastCalledWith("layer-1", true);
    cleanup();
  });

  it("レイヤーを隠して戻すと、隠した分類はそのままで横線に戻る", () => {
    const { layers, cleanup } = mounted(GROUND_AND_BUILDING);
    act(() => toggle()?.click());
    act(() => setLayerVisible(layers, "layer-1", false));
    act(() => rows()[1].querySelector<HTMLInputElement>("input")!.click());
    expect(parentState()).toBe("none");
    act(() => parent().click());
    expect(parentState()).toBe("some");
    expect(checks()).toEqual([true, false]);
    cleanup();
  });

  it("分類の知らせを、子の行を開いている間は隠していなくても一覧の先頭に、閉じている間は隠しているときだけ行の下に出す", () => {
    const { cleanup } = mounted(GROUND_AND_BUILDING);
    expect(notes()).toHaveLength(0);
    act(() => toggle()?.click());
    const list = () => document.querySelector('ul[aria-label$="の分類"]')!;
    expect(notes().map((note) => note.textContent)).toEqual(["ツールと書き出しは、隠した分類の点も対象にします"]);
    expect(list().children[0].contains(notes()[0])).toBe(true);
    act(() => rows()[1].querySelector<HTMLInputElement>("input")!.click());
    expect(notes()).toHaveLength(1);
    expect(list().children[0].contains(notes()[0])).toBe(true);
    act(() => toggle()?.click());
    expect(notes()).toHaveLength(1);
    const items = [...document.querySelector("ul")!.children];
    const noteAt = items.findIndex((item) => item.contains(notes()[0]));
    expect(items[noteAt - 1].getAttribute("data-testid")).toBe("layer-row");
    act(() => parent().click());
    expect(notes()).toHaveLength(0);
    cleanup();
  });

  it("隠した分類がどれも見つかっていないときは、印も文も出さない", () => {
    const { layers, cleanup } = mounted(GROUND_AND_BUILDING);
    act(() => setLayerClassVisible(layers, "layer-1", 9, false));
    expect(document.querySelectorAll('[data-testid="hidden-classes-note"]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-testid="layer-hidden-classes-badge"]')).toHaveLength(0);
    cleanup();
  });

  it.each([
    ["分類が1種類", 1n << 6n],
    ["分類なしと未分類だけ", 0b11n],
  ])("%sのときは開くボタンを出さない", (_name, foundClasses) => {
    const { cleanup } = mounted(foundClasses);
    expect(toggle()).toBeNull();
    cleanup();
  });
});
