// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { addLayerToList, createLayerContext } from "../../app/layer-operations";
import type { RasterContext } from "../../app/raster-window";
import { CLOSED_RASTER_WINDOW } from "../../state/raster-window";
import type { ViewerLayer } from "../../state/layers";
import { RasterWindow } from "./RasterWindow";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function textOfWindowFor(hiddenClasses: bigint): string {
  const layers = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
  const info = { min: [0, 0, 0], max: [10, 10, 10], hasColor: false, crs: null };
  addLayerToList(layers, { id: "layer-1", name: "地形", visible: true, hiddenClasses, info } as unknown as ViewerLayer);
  const holder = { state: { ...CLOSED_RASTER_WINDOW, open: true, layerId: "layer-1" }, context: {} as RasterContext };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<RasterWindow layers={layers} toolRunning={false} holder={holder} />));
  const text = document.body.textContent ?? "";
  act(() => root.unmount());
  container.remove();
  return text;
}

describe("RasterWindow", () => {
  it("says inside the window that the hidden classes are rasterized too", () => {
    expect(textOfWindowFor(1n << 2n)).toContain("「地形」で隠している分類（2 地表）の点も、ツールの対象に含まれます");
  });

  it("says nothing about classes when none are hidden", () => {
    expect(textOfWindowFor(0n)).not.toContain("隠している分類");
  });
});
