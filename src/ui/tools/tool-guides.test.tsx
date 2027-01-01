// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCanvasTools, toggleLayerTool, toggleMeasure, type CanvasTools } from "../../app/canvas-tools";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import { LayerToolOverlay } from "./LayerToolOverlay";
import { MeasureHud } from "./MeasureHud";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
let tools: CanvasTools;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  tools = createCanvasTools({
    getCanvas: () => null,
    getViewSnapshot: () => null,
    pickPoint: async () => null,
    addMeasurement: () => {},
    selectLayer: () => {},
    setDoubleTapFlyAllowed: () => {},
    getToolContext: () => ({ getLayersState: () => ({ layers: [], selectedLayerId: "" }) }) as unknown as PointCloudToolsContext,
  });
  act(() =>
    root.render(
      <>
        <LayerToolOverlay tools={tools} canvasRef={{ current: null }} glassEnabled={false} />
        <MeasureHud tools={tools} glassEnabled={false} />
      </>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const buttons = () => [...host.querySelectorAll("button")].map((button) => button.textContent);

describe("the guides and buttons of the canvas tools", () => {
  it.each([
    ["cut", () => toggleLayerTool(tools, "select"), "残したい範囲の角を選ぶ（0点。視点を動かすと描き直し）", ["切り出す", "やめる"]],
    ["section", () => toggleLayerTool(tools, "section"), "線の1点目を選ぶ", ["やめる"]],
    ["area", () => toggleMeasure(tools, "area"), "角を選ぶ（0点）", ["確定", "やめる"]],
    ["distance", () => toggleMeasure(tools, "distance"), "1点目を選ぶ", ["やめる"]],
  ])("work for a mouse and a finger alike (%s)", (_name, start, guide, names) => {
    act(start);
    expect(host.textContent).toContain(guide);
    expect(buttons()).toEqual(names);
  });
});
