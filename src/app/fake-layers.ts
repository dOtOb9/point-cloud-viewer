import { vi } from "vitest";
import type { ViewerLayer } from "../state/layers";
import { addLayerToList, createLayerContext, type LayerRenderer } from "./layer-operations";
import { createPreviewProgram, type PreviewProgram } from "./preview-layer-effects";

const INFO = { hasColor: true, min: [0, 0, 0], max: [1, 1, 1], crs: { name: "", kind: "none" }, pointCount: 10 };

export function fakeCloudLayer(id: string, change: Record<string, unknown> = {}): ViewerLayer {
  const layer = { id, name: `${id}.copc.laz`, cloudId: 1, visible: true, colorMode: "rgb", pointShape: "round", pointSize: 4, info: INFO, ...change };
  return layer as unknown as ViewerLayer;
}

export function layersWithFakeRenderer(...added: ViewerLayer[]) {
  const renderer = {
    setLayerVisible: vi.fn(),
    setLayerColorMode: vi.fn(),
    setLayerPointShape: vi.fn(),
    setLayerPointSize: vi.fn(),
    setLayerHiddenClasses: vi.fn(),
    focusLayer: vi.fn(),
    focusBox: vi.fn(),
    removeLayer: vi.fn(),
  } satisfies LayerRenderer;
  const close = vi.fn(async () => {});
  const lastLayerRemoved = vi.fn();
  const reportError = vi.fn();
  const layers = createLayerContext({ getRenderer: () => renderer, getSource: () => ({ close }), lastLayerRemoved, reportError });
  for (const layer of added) addLayerToList(layers, layer);
  return { layers, renderer, close, lastLayerRemoved, reportError };
}

export function previewWithoutRuns(): PreviewProgram {
  return createPreviewProgram({
    getRenderer: () => null,
    getSource: () => null,
    addLayerToList: () => {},
    removeLayer: () => {},
    reportError: () => {},
    pointShape: "round",
  });
}
