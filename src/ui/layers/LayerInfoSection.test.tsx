// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { addLayerToList, createLayerContext, selectLayer, toggleLayerSelection, type LayerContext } from "../../app/layer-operations";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import type { ViewerLayer } from "../../state/layers";
import { LayerInfoSection } from "./LayerInfoSection";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const info = { pointCount: 10, min: [0, 0, 0], max: [1, 1, 1], hasColor: false, crs: { name: "なし", kind: "none" } };
const bits = (...codes: number[]) => codes.reduce((set, code) => set | (1n << BigInt(code)), 0n);

function opened(...hidden: bigint[]): LayerContext {
  const layers = createLayerContext({ getRenderer: () => null, getSource: () => null, lastLayerRemoved: () => {}, reportError: () => {} });
  hidden.forEach((hiddenClasses, index) => {
    const layer = { id: `layer-${index + 1}`, name: `点群${index + 1}`, visible: true, info, foundClasses: bits(2, 6), hiddenClasses };
    addLayerToList(layers, layer as unknown as ViewerLayer);
  });
  return layers;
}

function noteOf(layers: LayerContext): string | null {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<LayerInfoSection layers={layers} status={{ kind: "ready" }} toolContext={{} as PointCloudToolsContext} isBrowser />));
  const note = container.querySelector('[data-testid="hidden-classes-note"]')?.textContent ?? null;
  act(() => root.unmount());
  container.remove();
  return note;
}

const NOTE = "ツールと書き出しは、隠した分類の点も対象にします";

describe("LayerInfoSection with hidden classes", () => {
  it("says that tools and export include the hidden points of the selected layer", () => {
    expect(noteOf(opened(bits(6)))).toBe(NOTE);
  });

  it("says nothing when no found class is hidden", () => {
    expect(noteOf(opened(0n))).toBeNull();
    expect(noteOf(opened(bits(9)))).toBeNull();
  });

  it("says nothing for a layer that hides classes but is not selected", () => {
    const layers = opened(bits(6), 0n);
    selectLayer(layers, "layer-2");
    expect(noteOf(layers)).toBeNull();
  });

  it("says it when any of the layers selected together hides classes", () => {
    const layers = opened(bits(6), 0n);
    selectLayer(layers, "layer-1");
    toggleLayerSelection(layers, "layer-2");
    expect(layers.state.get().selectedLayerId).toBe("layer-2");
    expect(noteOf(layers)).toBe(NOTE);
  });
});
