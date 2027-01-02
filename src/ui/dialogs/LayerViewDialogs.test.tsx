// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { fakeCloudLayer, layersWithFakeRenderer } from "../../app/fake-layers";
import { AppearanceDialog } from "./AppearanceDialog";
import { ColorModeDialog } from "./ColorModeDialog";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function layersWithOne(hasColor = true) {
  return layersWithFakeRenderer(fakeCloudLayer("layer-1", { name: "a.copc.laz", info: { hasColor } }));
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

describe("ColorModeDialog and AppearanceDialog", () => {
  it("着色: ラジオを選ぶと選択中のレイヤーのsetLayerColorModeが呼ばれる。RGBを持たないレイヤーではRGBが選べない", () => {
    const { layers, renderer } = layersWithOne(false);
    const m = mount(<ColorModeDialog layers={layers} open onClose={() => {}} />);
    const radios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="color-mode"]'));
    expect(radios.map((r) => r.value)).toEqual(["rgb", "elevation", "intensity", "classification"]);
    expect(radios[0].disabled).toBe(true);
    act(() => radios[1].click());
    expect(renderer.setLayerColorMode).toHaveBeenCalledWith("layer-1", "elevation");
    expect(document.body.textContent).toContain("a.copc.laz");
    unmount(m);
  });

  it("着色: レイヤーが無いときは全部選べず、その旨が出る", () => {
    const { layers } = layersWithFakeRenderer();
    const m = mount(<ColorModeDialog layers={layers} open onClose={() => {}} />);
    const radios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="color-mode"]'));
    expect(radios.every((r) => r.disabled)).toBe(true);
    expect(document.body.textContent).toContain("着色を変えるレイヤーがありません");
    unmount(m);
  });

  it("見た目: 選択中のレイヤーの点の形でsetLayerPointShapeが呼ばれ、レイヤー名が出る。EDLの操作は無い", () => {
    const { layers, renderer } = layersWithOne();
    const m = mount(<AppearanceDialog layers={layers} open onClose={() => {}} />);
    expect(document.body.textContent).toContain("a.copc.laz");
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    act(() => document.querySelector<HTMLInputElement>('input[name="point-shape"][value="square"]')?.click());
    expect(renderer.setLayerPointShape).toHaveBeenCalledWith("layer-1", "square");
    unmount(m);
  });

  it("見た目: 点の大きさのスライダーでsetLayerPointSizeが数値で呼ばれる", () => {
    const { layers, renderer } = layersWithOne();
    const m = mount(<AppearanceDialog layers={layers} open onClose={() => {}} />);
    const slider = document.querySelector<HTMLInputElement>('input[name="point-size"]');
    expect(slider?.value).toBe("4");
    act(() => {
      if (!slider) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(slider, "9");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(renderer.setLayerPointSize).toHaveBeenCalledWith("layer-1", 9);
    unmount(m);
  });

  it("見た目: レイヤーが無いときは操作できず、その旨が出る", () => {
    const { layers } = layersWithFakeRenderer();
    const m = mount(<AppearanceDialog layers={layers} open onClose={() => {}} />);
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>("input"));
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every((i) => i.disabled)).toBe(true);
    expect(document.body.textContent).toContain("点の形と大きさは、点群のレイヤーを選ぶと変えられます");
    unmount(m);
  });

  it("見た目: 計測レイヤーを選んでいると点の形と大きさは操作できず、渡した節は出る", () => {
    const { layers } = layersWithFakeRenderer(
      fakeCloudLayer("layer-1"),
      fakeCloudLayer("layer-2", { name: "距離 1", measurement: { kind: "distance", points: [], up: [0, 0, 1] } }),
    );
    const m = mount(
      <AppearanceDialog layers={layers} open onClose={() => {}}>
        <p>視点の節</p>
      </AppearanceDialog>,
    );
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="point-shape"], input[name="point-size"]'));
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every((i) => i.disabled)).toBe(true);
    expect(document.body.textContent).toContain("視点の節");
    expect(document.body.textContent).not.toContain("距離 1");
    unmount(m);
  });

  it("見た目: 渡した節（視点）は点の形と大きさより上に出る", () => {
    const { layers } = layersWithOne();
    const m = mount(
      <AppearanceDialog layers={layers} open onClose={() => {}}>
        <p>視点の節</p>
      </AppearanceDialog>,
    );
    const text = document.body.textContent ?? "";
    unmount(m);
    expect(text.indexOf("視点の節")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("視点の節")).toBeLessThan(text.indexOf("対象のレイヤー"));
    expect(text.indexOf("視点の節")).toBeLessThan(text.indexOf("点の形"));
    expect(text.indexOf("視点の節")).toBeLessThan(text.indexOf("点の大きさ"));
  });

  it("フッターの「閉じる」でonCloseが呼ばれる", () => {
    const { layers } = layersWithOne();
    const onClose = vi.fn();
    const m = mount(<ColorModeDialog layers={layers} open onClose={onClose} />);
    const close = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("閉じる"));
    act(() => close?.click());
    expect(onClose).toHaveBeenCalled();
    unmount(m);
  });
});
