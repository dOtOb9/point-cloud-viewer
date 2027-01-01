import { describe, expect, it } from "vitest";
import type { CloudInfo } from "../datasource/api/DataSource";
import {
  EMPTY_LAYERS,
  addLayerToState,
  findLayer,
  initialColorModeFor,
  isMeasureLayer,
  layerHoldsOpenFile,
  makeMeasureLayer,
  removeLayerFromState,
  resolveLayerColorMode,
  selectLayerInState,
  setLayerColorModeInList,
  setLayerPointShapeInList,
  setLayerPointSizeInList,
  setLayerVisibleInList,
  layerShown,
  type ViewerLayer,
} from "./layers";

describe("点の形・大きさ（L2-B）", () => {
  it("指定したレイヤーだけが変わる", () => {
    const layers = [layer("a"), layer("b")];
    expect(setLayerPointShapeInList(layers, "a", "square").map((l) => l.pointShape)).toEqual(["square", "round"]);
    expect(setLayerPointSizeInList(layers, "b", 8).map((l) => l.pointSize)).toEqual([4, 8]);
  });

  it("大きさは範囲に丸める", () => {
    expect(setLayerPointSizeInList([layer("a")], "a", 1000)[0].pointSize).toBe(32);
    expect(setLayerPointSizeInList([layer("a")], "a", 0)[0].pointSize).toBe(1);
  });
});

function info(hasColor: boolean): CloudInfo {
  return { hasColor } as CloudInfo;
}

function layer(id: string, hasColor = true): ViewerLayer {
  return {
    id,
    name: id,
    info: info(hasColor),
    nodeCount: 1,
    visible: true,
    colorMode: hasColor ? "rgb" : "elevation",
    pointShape: "round",
    pointSize: 4,
    cloudId: 1,
    conversionBreakdownText: null,
    download: null,
  };
}

describe("計測レイヤー (L2-D)", () => {
  const m = { kind: "distance" as const, points: [[1, 2, 3], [4, 6, 3]] as [number, number, number][], up: [0, 0, 1] as const };
  it("元の点群の座標系を引き継ぎ、点数0・範囲は計測の点の箱", () => {
    const src = { ...layer("a"), info: { ...info(true), scale: [0.01, 0.01, 0.01], offset: [5, 5, 5], crs: { name: "x", kind: "utm" } } as CloudInfo };
    const ml = makeMeasureLayer("m", "距離 1", m, src);
    expect(isMeasureLayer(ml)).toBe(true);
    expect(isMeasureLayer(src)).toBe(false);
    expect(ml.info.crs.kind).toBe("utm");
    expect(ml.info.pointCount).toBe(0);
    expect(ml.info.min).toEqual([1, 2, 3]);
    expect(ml.info.max).toEqual([4, 6, 3]);
    expect(ml.cloudId).toBe(-1);
  });
  it("元が無ければ CRS なし。着色は変えられない", () => {
    const ml = makeMeasureLayer("m", "距離 1", m, null);
    expect(ml.info.crs.kind).toBe("none");
    expect(setLayerColorModeInList([ml], "m", "intensity")[0].colorMode).toBe("elevation");
  });
});

describe("layerHoldsOpenFile (PF-1c)", () => {
  it("is true for an opened point cloud, and false for a measurement and for a provisional preview, which have no file to close", () => {
    const m = { kind: "distance" as const, points: [[0, 0, 0], [1, 0, 0]] as [number, number, number][], up: [0, 0, 1] as const };
    expect(layerHoldsOpenFile(layer("a"))).toBe(true);
    expect(layerHoldsOpenFile(makeMeasureLayer("m", "距離 1", m, null))).toBe(false);
    expect(layerHoldsOpenFile({ ...layer("p"), cloudId: -1, provisional: true })).toBe(false);
  });
});

describe("addLayerToState", () => {
  it("末尾に足し、足したレイヤーを選択にする", () => {
    const s1 = addLayerToState(EMPTY_LAYERS, layer("a"));
    const s2 = addLayerToState(s1, layer("b"));
    expect(s2.layers.map((l) => l.id)).toEqual(["a", "b"]);
    expect(s2.selectedLayerId).toBe("b");
  });
});

describe("removeLayerFromState", () => {
  const two = addLayerToState(addLayerToState(EMPTY_LAYERS, layer("a")), layer("b"));

  it("選択中を消したら、残りの先頭を選ぶ", () => {
    const r = removeLayerFromState(two, "b");
    expect(r.layers.map((l) => l.id)).toEqual(["a"]);
    expect(r.selectedLayerId).toBe("a");
  });

  it("選択中でないものを消しても選択は変わらない", () => {
    const r = removeLayerFromState(two, "a");
    expect(r.selectedLayerId).toBe("b");
  });

  it("最後の1つを消すと選択は null", () => {
    const r = removeLayerFromState(removeLayerFromState(two, "a"), "b");
    expect(r).toEqual({ layers: [], selectedLayerId: null });
  });

  it("存在しない id は何もしない", () => {
    expect(removeLayerFromState(two, "zzz")).toBe(two);
  });
});

describe("selectLayerInState", () => {
  it("一覧にある id だけ選べる", () => {
    const s = addLayerToState(addLayerToState(EMPTY_LAYERS, layer("a")), layer("b"));
    expect(selectLayerInState(s, "a").selectedLayerId).toBe("a");
    expect(selectLayerInState(s, "zzz")).toBe(s);
  });
});

describe("表示・着色", () => {
  it("setLayerVisibleInList は指定したレイヤーだけ変える", () => {
    const r = setLayerVisibleInList([layer("a"), layer("b")], "a", false);
    expect(r.map((l) => l.visible)).toEqual([false, true]);
  });

  it("RGB が無いレイヤーで rgb を選ぶと標高に落ちる。他のレイヤーは変わらない", () => {
    const list = [layer("a", false), layer("b", true)];
    const r = setLayerColorModeInList(list, "a", "rgb");
    expect(r[0].colorMode).toBe("elevation");
    expect(r[1].colorMode).toBe("rgb");
    expect(resolveLayerColorMode(list, "a", "rgb")).toBe("elevation");
    expect(resolveLayerColorMode(list, "b", "rgb")).toBe("rgb");
    expect(resolveLayerColorMode(list, "zzz", "rgb")).toBeNull();
  });

  it("着色の初期値は RGB があれば rgb、無ければ標高", () => {
    expect(initialColorModeFor(info(true))).toBe("rgb");
    expect(initialColorModeFor(info(false))).toBe("elevation");
  });


  it("findLayer", () => {
    expect(findLayer([layer("a")], "a")?.id).toBe("a");
    expect(findLayer([layer("a")], null)).toBeNull();
    expect(findLayer([layer("a")], "x")).toBeNull();
  });
});

describe("layerShown", () => {
  const GROUND = 1n << 2n;
  const BUILDING = 1n << 6n;

  it.each([
    ["分類の無いレイヤー", true, undefined, undefined, "all"],
    ["隠した分類が無い", true, GROUND | BUILDING, 0n, "all"],
    ["見つかっていない分類だけを隠している", true, GROUND | BUILDING, 1n << 9n, "all"],
    ["一部の分類を隠している", true, GROUND | BUILDING, BUILDING, "some"],
    ["見つかった分類を全部隠している", true, GROUND | BUILDING, GROUND | BUILDING, "none"],
    ["レイヤーを隠している", false, GROUND | BUILDING, BUILDING, "none"],
  ])("%s", (_name, visible, foundClasses, hiddenClasses, expected) => {
    expect(layerShown({ ...layer("a"), visible, foundClasses, hiddenClasses })).toBe(expected);
  });
});
