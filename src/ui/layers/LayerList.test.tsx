// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { fakeCloudLayer, layersWithFakeRenderer, previewWithoutRuns } from "../../app/fake-layers";
import { layerSelection, selectLayer, toggleLayerSelection } from "../../app/layer-operations";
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
