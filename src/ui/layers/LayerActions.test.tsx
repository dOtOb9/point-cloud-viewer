// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { fakeCloudLayer, layersWithFakeRenderer, previewWithoutRuns } from "../../app/fake-layers";
import { fakePluginHost } from "../../core/fake-plugin-host";
import { LayerActions } from "./LayerActions";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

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

const buttons = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="layer-actions"] button'));

describe("LayerActions", () => {
  it("レイヤーが無いときは着色・見た目・削除が全部無効", () => {
    const { layers } = layersWithFakeRenderer();
    const cleanup = mount(<LayerActions layers={layers} preview={previewWithoutRuns()} pluginHost={fakePluginHost()} />);
    expect(buttons().map((b) => b.textContent)).toEqual(["着色", "見た目", "移動", "削除"]);
    expect(buttons().every((b) => b.disabled)).toBe(true);
    cleanup();
  });

  it("計測レイヤーだけのときは着色・見た目が無効で、移動・削除は有効（L2-F）", () => {
    const { layers } = layersWithFakeRenderer(fakeCloudLayer("layer-2", { name: "距離 1", measurement: { kind: "distance", points: [], up: [0, 0, 1] } }));
    const cleanup = mount(<LayerActions layers={layers} preview={previewWithoutRuns()} pluginHost={fakePluginHost()} />);
    const state = Object.fromEntries(buttons().map((b) => [b.textContent, b.disabled]));
    expect(state).toEqual({ 着色: true, 見た目: true, 移動: false, 削除: false });
    cleanup();
  });

  it("計測レイヤーを選んでいても点群があれば見た目は有効で、視点の節が出る。着色は無効", () => {
    const { layers } = layersWithFakeRenderer(
      fakeCloudLayer("layer-1"),
      fakeCloudLayer("layer-2", { name: "距離 1", measurement: { kind: "distance", points: [], up: [0, 0, 1] } }),
    );
    const pluginHost = fakePluginHost();
    pluginHost.activateAll([
      { id: "demo.section", name: "節", apiVersion: 1, activate: (host) => (host.appearanceSections.add({ render: () => "視点の節" }), () => {}) },
    ]);
    const cleanup = mount(<LayerActions layers={layers} preview={previewWithoutRuns()} pluginHost={pluginHost} />);
    const state = Object.fromEntries(buttons().map((b) => [b.textContent, b.disabled]));
    expect(state).toEqual({ 着色: true, 見た目: false, 移動: false, 削除: false });
    act(() => buttons().find((b) => b.textContent === "見た目")?.click());
    expect(document.body.textContent).toContain("視点の節");
    expect(document.body.textContent).toContain("点の形と大きさは、点群のレイヤーを選ぶと変えられます");
    const shape = document.querySelector<HTMLInputElement>('input[name="point-shape"]');
    expect(shape?.disabled).toBe(true);
    cleanup();
  });

  it("削除ボタンで選択中のレイヤーのremoveLayerが呼ばれる", () => {
    const { layers, renderer } = layersWithFakeRenderer(fakeCloudLayer("layer-1"));
    const cleanup = mount(<LayerActions layers={layers} preview={previewWithoutRuns()} pluginHost={fakePluginHost()} />);
    const del = buttons().find((b) => b.textContent === "削除");
    expect(del?.disabled).toBe(false);
    act(() => del?.click());
    expect(renderer.removeLayer).toHaveBeenCalledWith("layer-1");
    cleanup();
  });

  it("移動ボタンで選択中のレイヤーのfocusLayerが呼ばれる", () => {
    const { layers, renderer } = layersWithFakeRenderer(fakeCloudLayer("layer-1"));
    const cleanup = mount(<LayerActions layers={layers} preview={previewWithoutRuns()} pluginHost={fakePluginHost()} />);
    act(() => buttons().find((b) => b.textContent === "移動")?.click());
    expect(renderer.focusLayer).toHaveBeenCalledWith("layer-1", undefined);
    cleanup();
  });

  it("Delete キーで消えるが、入力欄にフォーカスがあるときは消えない", () => {
    const { layers, renderer } = layersWithFakeRenderer(fakeCloudLayer("layer-1"));
    const cleanup = mount(<LayerActions layers={layers} preview={previewWithoutRuns()} pluginHost={fakePluginHost()} />);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    });
    expect(renderer.removeLayer).toHaveBeenCalledTimes(1);
    const input = document.createElement("input");
    document.body.appendChild(input);
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    });
    expect(renderer.removeLayer).toHaveBeenCalledTimes(1);
    input.remove();
    cleanup();
  });

  it("着色ボタンで着色ダイアログが開く", () => {
    const { layers } = layersWithFakeRenderer(fakeCloudLayer("layer-1"));
    const cleanup = mount(<LayerActions layers={layers} preview={previewWithoutRuns()} pluginHost={fakePluginHost()} />);
    act(() => buttons().find((b) => b.textContent === "着色")?.click());
    expect(document.body.textContent).toContain("点の色の付け方");
    cleanup();
  });
});
