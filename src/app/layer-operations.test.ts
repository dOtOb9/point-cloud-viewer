import { describe, expect, it, vi } from "vitest";
import type { Measurement } from "../state/measure";
import { fakeCloudLayer, layersWithFakeRenderer } from "./fake-layers";
import {
  addMeasurement,
  focusLayer,
  layerSelection,
  nextLayerId,
  removeLayer,
  selectLayer,
  selectLayerRange,
  setLayerColorMode,
  setLayerClassVisible,
  setLayerFoundClasses,
  showAllLayerClasses,
  toggleLayerShown,
  showOnlyLayerClass,
  setLayerPointShape,
  setLayerPointSize,
  setLayerVisible,
  toggleLayerClassList,
  toggleLayerSelection,
  type LayerContext,
} from "./layer-operations";

const cloud = (id: string, cloudId = 1) => fakeCloudLayer(id, { cloudId, colorMode: "elevation" });

function setUp(...added: Parameters<typeof layersWithFakeRenderer>) {
  const { layers: ctx, ...fakes } = layersWithFakeRenderer(...added);
  return { ctx, ...fakes };
}

const selection = (ctx: LayerContext) => layerSelection(ctx.state.get(), ctx.extraSelectedIds.get());
const layerIds = (ctx: LayerContext) => ctx.state.get().layers.map((l) => l.id);
const DISTANCE: Measurement = { kind: "distance", points: [[0, 0, 0], [3, 4, 0]], up: [0, 0, 1] };

describe("selecting layers", () => {
  it("selects the layer that was added last", () => {
    const { ctx } = setUp(cloud("a"), cloud("b"));
    expect(selection(ctx)).toMatchObject({ selectedLayerId: "b", selectedLayerIds: ["b"], selectedLayer: { id: "b" } });
  });

  it("adds and drops layers one by one, and a plain selection forgets the others", () => {
    const { ctx } = setUp(cloud("a"), cloud("b"), cloud("c"));
    toggleLayerSelection(ctx, "a");
    toggleLayerSelection(ctx, "b");
    expect(selection(ctx)).toMatchObject({ selectedLayerId: "b", selectedLayerIds: ["c", "a", "b"] });
    toggleLayerSelection(ctx, "b");
    expect(selection(ctx)).toMatchObject({ selectedLayerId: "a", selectedLayerIds: ["c", "a"] });
    selectLayer(ctx, "c");
    expect(selection(ctx).selectedLayerIds).toEqual(["c"]);
  });

  it("selects the range from the selected layer, which stays the main one", () => {
    const { ctx } = setUp(cloud("a"), cloud("b"), cloud("c"));
    selectLayerRange(ctx, "a");
    expect(selection(ctx)).toMatchObject({ selectedLayerId: "c", selectedLayerIds: ["a", "b", "c"] });
  });
});

describe("the look of a layer", () => {
  it("changes the list and the renderer together", () => {
    const { ctx, renderer } = setUp(cloud("a"), cloud("b"));
    setLayerVisible(ctx, "a", false);
    setLayerColorMode(ctx, "a", "intensity");
    setLayerPointShape(ctx, "a", "square");
    setLayerPointSize(ctx, "a", 9);
    expect(ctx.state.get().layers[0]).toMatchObject({ visible: false, colorMode: "intensity", pointShape: "square", pointSize: 9 });
    expect(ctx.state.get().layers[1]).toEqual(cloud("b"));
    expect(renderer.setLayerVisible).toHaveBeenCalledWith("a", false);
    expect(renderer.setLayerColorMode).toHaveBeenCalledWith("a", "intensity");
    expect(renderer.setLayerPointShape).toHaveBeenCalledWith("a", "square");
    expect(renderer.setLayerPointSize).toHaveBeenCalledWith("a", 9);
  });

  it("does nothing for a layer that is gone", () => {
    const { ctx, renderer } = setUp(cloud("a"));
    const before = ctx.state.get();
    setLayerVisible(ctx, "gone", false);
    setLayerColorMode(ctx, "gone", "intensity");
    setLayerPointShape(ctx, "gone", "square");
    setLayerPointSize(ctx, "gone", 9);
    removeLayer(ctx, "gone");
    expect(ctx.state.get()).toBe(before);
    for (const [name, fn] of Object.entries(renderer)) expect(fn, name).not.toHaveBeenCalled();
  });

  it("does not color a measurement", () => {
    const { ctx, renderer } = setUp(cloud("a"));
    addMeasurement(ctx, DISTANCE);
    setLayerColorMode(ctx, selection(ctx).selectedLayerId ?? "", "intensity");
    expect(renderer.setLayerColorMode).not.toHaveBeenCalled();
  });
});

describe("measurements as layers", () => {
  it("numbers each kind on its own and shares the layer numbers", () => {
    const { ctx } = setUp(cloud(`layer-1`));
    expect(nextLayerId(ctx)).toBe("layer-1");
    addMeasurement(ctx, DISTANCE);
    addMeasurement(ctx, { ...DISTANCE, kind: "height" });
    addMeasurement(ctx, DISTANCE);
    expect(ctx.state.get().layers.slice(1).map((l) => [l.id, l.name])).toEqual([["layer-2", "距離 1"], ["layer-3", "高さ 1"], ["layer-4", "距離 2"]]);
  });

  it("remembers the measured cloud through several measurements in a row", () => {
    const { ctx } = setUp(cloud("a"), cloud("b"));
    selectLayer(ctx, "b");
    addMeasurement(ctx, DISTANCE);
    addMeasurement(ctx, DISTANCE);
    expect(ctx.state.get().layers.slice(2).map((l) => l.measuredLayerId)).toEqual(["b", "b"]);
  });

  it("moves the camera to the box of a measurement, and to the points of a cloud", () => {
    const { ctx, renderer } = setUp(cloud("a"));
    addMeasurement(ctx, DISTANCE);
    focusLayer(ctx, selection(ctx).selectedLayerId ?? "");
    expect(renderer.focusBox).toHaveBeenCalledWith([0, 0, 0], [3, 4, 0]);
    expect(renderer.focusLayer).not.toHaveBeenCalled();
    focusLayer(ctx, "a", { yaw: 1, pitch: 2 });
    expect(renderer.focusLayer).toHaveBeenCalledWith("a", { yaw: 1, pitch: 2 });
  });
});

describe("removing a layer", () => {
  it("closes the file, and tells when the last layer is gone", () => {
    const { ctx, renderer, close, lastLayerRemoved } = setUp(cloud("a", 7), cloud("b", 8));
    removeLayer(ctx, "b");
    expect(layerIds(ctx)).toEqual(["a"]);
    expect(selection(ctx).selectedLayerId).toBe("a");
    expect(renderer.removeLayer).toHaveBeenCalledWith("b");
    expect(close).toHaveBeenCalledWith(8);
    expect(lastLayerRemoved).not.toHaveBeenCalled();
    removeLayer(ctx, "a");
    expect(lastLayerRemoved).toHaveBeenCalledTimes(1);
  });

  it("does not close a file for a measurement", () => {
    const { ctx, close } = setUp(cloud("a"));
    addMeasurement(ctx, DISTANCE);
    removeLayer(ctx, selection(ctx).selectedLayerId ?? "");
    expect(close).not.toHaveBeenCalled();
  });

  it("shows a file that could not be closed", async () => {
    const { ctx, close, reportError } = setUp(cloud("a"));
    close.mockRejectedValueOnce(new Error("busy"));
    removeLayer(ctx, "a");
    await vi.waitFor(() => expect(reportError).toHaveBeenCalledWith("ファイルを閉じられませんでした: Error: busy", "node-read"));
  });
});

describe("classes of a layer", () => {
  it("keeps the hidden classes of each layer apart and hands them to the renderer", () => {
    const { ctx: layers, renderer } = setUp(cloud("a"), cloud("b"));
    setLayerClassVisible(layers, "a", 6, false);
    setLayerClassVisible(layers, "a", 2, false);
    setLayerClassVisible(layers, "a", 6, true);

    expect(renderer.setLayerHiddenClasses.mock.calls).toEqual([
      ["a", 1n << 6n],
      ["a", (1n << 2n) | (1n << 6n)],
      ["a", 1n << 2n],
    ]);
    expect(layers.state.get().layers.map((l) => l.hiddenClasses)).toEqual([1n << 2n, undefined]);
  });

  it("stores the found classes and opens and closes the list of one layer", () => {
    const { ctx: layers, renderer } = setUp(cloud("a"), cloud("b"));
    setLayerFoundClasses(layers, "a", 0b1100n);
    toggleLayerClassList(layers, "a");
    expect(layers.state.get().layers.map((l) => [l.foundClasses, l.classListOpen])).toEqual([
      [0b1100n, true],
      [undefined, undefined],
    ]);
    toggleLayerClassList(layers, "a");
    expect(layers.state.get().layers[0].classListOpen).toBe(false);
    expect(renderer.setLayerHiddenClasses).not.toHaveBeenCalled();
  });

  it("does nothing for a layer that is gone", () => {
    const { ctx: layers, renderer } = setUp(cloud("a"));
    const before = layers.state.get();
    setLayerClassVisible(layers, "gone", 2, false);
    setLayerFoundClasses(layers, "gone", 4n);
    expect(layers.state.get()).toBe(before);
    expect(renderer.setLayerHiddenClasses).not.toHaveBeenCalled();
  });
});

describe("showing only one class", () => {
  const GROUND = 1n << 2n;
  const BUILDING = 1n << 6n;
  const WATER = 1n << 9n;
  const hiddenOf = (ctx: LayerContext) => ctx.state.get().layers[0].hiddenClasses!;

  function onlyGround() {
    const { ctx, renderer } = setUp(cloud("a"), cloud("b"));
    setLayerFoundClasses(ctx, "a", GROUND | BUILDING);
    showOnlyLayerClass(ctx, "a", 2);
    return { ctx, renderer };
  }

  it("hides every other class, the ones not found yet included, and leaves the other layer", () => {
    const { ctx, renderer } = onlyGround();
    setLayerFoundClasses(ctx, "a", GROUND | BUILDING | WATER);
    expect(hiddenOf(ctx) & (GROUND | BUILDING | WATER)).toBe(BUILDING | WATER);
    expect(renderer.setLayerHiddenClasses).toHaveBeenLastCalledWith("a", hiddenOf(ctx));
    expect(ctx.state.get().layers[1].hiddenClasses).toBeUndefined();
  });

  it("keeps hiding the classes not found yet while one found class is still hidden", () => {
    const { ctx } = onlyGround();
    setLayerFoundClasses(ctx, "a", GROUND | BUILDING | WATER);
    setLayerClassVisible(ctx, "a", 6, true);
    expect(hiddenOf(ctx) & (GROUND | BUILDING | WATER)).toBe(WATER);
    expect(hiddenOf(ctx) & (1n << 64n)).not.toBe(0n);
  });

  it("forgets it once every found class is checked again", () => {
    const { ctx, renderer } = onlyGround();
    setLayerClassVisible(ctx, "a", 6, true);
    expect(hiddenOf(ctx)).toBe(0n);
    expect(renderer.setLayerHiddenClasses).toHaveBeenLastCalledWith("a", 0n);
  });

  it("shows every class again, the ones not found yet included", () => {
    const { ctx, renderer } = onlyGround();
    showAllLayerClasses(ctx, "a");
    expect(hiddenOf(ctx)).toBe(0n);
    expect(renderer.setLayerHiddenClasses).toHaveBeenLastCalledWith("a", 0n);
  });
});

describe("toggleLayerShown", () => {
  const GROUND = 1n << 2n;
  const BUILDING = 1n << 6n;

  function layerWith(visible: boolean, hiddenClasses: bigint) {
    const made = layersWithFakeRenderer(fakeCloudLayer("a", { visible, foundClasses: GROUND | BUILDING, hiddenClasses }));
    const now = () => {
      const { visible, hiddenClasses } = made.layers.state.get().layers[0];
      return { visible, hiddenClasses };
    };
    return { ...made, now };
  }

  it.each([
    ["全部見えていれば、レイヤーを隠す", true, 0n, { visible: false, hiddenClasses: 0n }],
    ["一部の分類が隠れていれば、全部の分類を出す", true, BUILDING, { visible: true, hiddenClasses: 0n }],
    ["分類が全部隠れていれば、全部の分類を出す", true, GROUND | BUILDING, { visible: true, hiddenClasses: 0n }],
    ["レイヤーと分類が全部隠れていれば、どちらも出す", false, GROUND | BUILDING, { visible: true, hiddenClasses: 0n }],
    ["レイヤーが隠れていれば、隠した分類を残して出す", false, BUILDING, { visible: true, hiddenClasses: BUILDING }],
  ])("%s", (_name, visible, hidden, expected) => {
    const { layers, now } = layerWith(visible, hidden);
    toggleLayerShown(layers, "a");
    expect(now()).toMatchObject(expected);
  });

  it("無いレイヤーは何もしない", () => {
    const { layers, renderer } = layerWith(true, 0n);
    toggleLayerShown(layers, "gone");
    expect(renderer.setLayerVisible).not.toHaveBeenCalled();
  });
});
