import { describe, expect, it } from "vitest";
import type { CachedNode } from "./node-cache";
import { shownFrameOf, showsTheSame, type ShownNode, type ShownScreen } from "./shown-frame";

const node = { key: "a" } as CachedNode;

function screen(): ShownScreen {
  return {
    viewProj: [1, 0, 0, 0],
    width: 800,
    height: 600,
    mapTilesVersion: 0,
    layerColors: [{ colorMode: "rgb", elevationRange: { min: 0, max: 1 }, intensityRange: { min: 0, max: 1 }, hiddenClasses: 0n }],
    settings: {
      backgroundMode: "solid-dark",
      gridEnabled: true,
      mapPlane: null,
      gridCellSize: 1,
      gridFadeDistance: 100,
      gridGroundHeight: 0,
      edlEnabled: false,
      edlStrength: 1,
      edlRadiusPx: 1,
      canvasPixelsPerCssPixel: 1,
      cameraEye: [0, 0, 1],
      cameraTarget: [0, 0, 0],
      upAxis: [0, 0, 1],
      projection: { mode: "perspective", matrix: [1], near: 1, far: 10, halfHeight: 1 },
      fadeEnabled: true,
    },
  };
}

function shownNode(): ShownNode {
  return {
    node,
    fade: 1,
    portion: { drawnPoints: 2, runs: [{ firstPoint: 0, pointCount: 2 }], shareAtUnitDepth: 1, shareCoveredByAncestors: 0 },
    style: { shape: "square", sizePx: 4 },
  };
}

describe("showsTheSame", () => {
  it("is false before anything has been drawn", () => {
    expect(showsTheSame(null, shownFrameOf(screen(), []))).toBe(false);
  });

  it("is true for equal values built anew", () => {
    expect(showsTheSame(shownFrameOf(screen(), [shownNode()]), shownFrameOf(screen(), [shownNode()]))).toBe(true);
  });

  it.each<[string, (s: ShownScreen) => void]>([
    ["the view", (s) => (s.viewProj[3] = 5)],
    ["the width", (s) => (s.width = 801)],
    ["the height", (s) => (s.height = 601)],
    ["the map tiles", (s) => (s.mapTilesVersion = 1)],
    ["a color mode", (s) => (s.layerColors[0].colorMode = "elevation")],
    ["an intensity range", (s) => (s.layerColors[0].intensityRange = { min: 0, max: 2 })],
    ["the hidden classes", (s) => (s.layerColors[0].hiddenClasses = 1n << 6n)],
    ["the background", (s) => (s.settings.backgroundMode = "sky")],
    ["the grid", (s) => (s.settings.gridEnabled = false)],
    ["EDL", (s) => (s.settings.edlEnabled = true)],
    ["the map plane", (s) => (s.settings.mapPlane = { height: 0, within: null })],
    ["the pixels per CSS pixel", (s) => (s.settings.canvasPixelsPerCssPixel = 2)],
    ["a nested projection value", (s) => (s.settings.projection = { ...s.settings.projection, far: 11 })],
    ["the fade setting", (s) => (s.settings.fadeEnabled = false)],
  ])("is false when %s changes, even inside an object that was changed in place", (_, change) => {
    const live = screen();
    const drawn = shownFrameOf(live, []);
    change(live);
    expect(showsTheSame(drawn, shownFrameOf(live, []))).toBe(false);
  });

  it.each<[string, Partial<ShownNode>]>([
    ["another node object for the same key", { node: { key: "a" } as CachedNode }],
    ["the fade", { fade: 0.5 }],
    ["the drawn run", { portion: { ...shownNode().portion, runs: [{ firstPoint: 0, pointCount: 1 }] } }],
    ["the share", { portion: { ...shownNode().portion, shareAtUnitDepth: 2 } }],
    ["the point size", { style: { shape: "square", sizePx: 5 } }],
    ["the point shape", { style: { shape: "round", sizePx: 4 } }],
  ])("is false for %s", (_, change) => {
    const next = shownFrameOf(screen(), [{ ...shownNode(), ...change }]);
    expect(showsTheSame(shownFrameOf(screen(), [shownNode()]), next)).toBe(false);
  });

  it("is false when a node is added or removed", () => {
    expect(showsTheSame(shownFrameOf(screen(), []), shownFrameOf(screen(), [shownNode()]))).toBe(false);
    expect(showsTheSame(shownFrameOf(screen(), [shownNode()]), shownFrameOf(screen(), []))).toBe(false);
  });
});
