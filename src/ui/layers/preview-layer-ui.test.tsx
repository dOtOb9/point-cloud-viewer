// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { ConversionPreview, DataSource } from "../../datasource/DataSource";
import { createCanvasTools } from "../../app/canvas-tools";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import { createPreviewProgram } from "../../app/preview-layer-effects";
import type { ViewerLayer } from "../../state/layers";
import type { CopcViewerState } from "../../state/useCopcViewer";
import { DtmButton } from "../toolbar/buttons/DtmButton";
import { FilterButton } from "../toolbar/buttons/FilterButton";
import { MeasureButton } from "../toolbar/buttons/MeasureButton";
import { MergeLayersButton } from "../toolbar/buttons/MergeLayersButton";
import { RasterizeButton } from "../toolbar/buttons/RasterizeButton";
import { SectionButton } from "../toolbar/buttons/SectionButton";
import { SelectPointsButton } from "../toolbar/buttons/SelectPointsButton";
import { ThinButton } from "../toolbar/buttons/ThinButton";
import { PREVIEW_BLOCKS_TOOL_TITLE } from "../toolbar/toolbar-state";
import { LayerActions } from "./LayerActions";
import { LayerList } from "./LayerList";
import { PreviewRemovalDialog } from "./PreviewRemovalDialog";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function mount(node: ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  return () => {
    act(() => root.unmount());
    container.remove();
  };
}

const COPC = { id: "layer-1", name: "a.copc.laz", visible: true, sourcePath: "C:/a.copc.laz", info: { hasColor: true } } as unknown as ViewerLayer;
const PREVIEW = { id: "preview-4", name: "beer.laz", visible: true, provisional: true, cloudId: -1, info: { hasColor: true } } as unknown as ViewerLayer;

function viewerSelecting(...selected: ViewerLayer[]): CopcViewerState {
  return {
    status: { kind: "converting" },
    layers: [COPC, PREVIEW],
    selectedLayerId: selected[0]?.id ?? null,
    selectedLayer: selected[0] ?? null,
    selectedLayerIds: selected.map((l) => l.id),
    toolProgress: null,
    selectLayer: vi.fn(),
    toggleLayerSelection: vi.fn(),
    selectLayerRange: vi.fn(),
    setLayerVisible: vi.fn(),
    removeLayer: vi.fn(),
    focusLayer: vi.fn(),
  } as unknown as CopcViewerState;
}

const tools = createCanvasTools({
  getCanvas: () => null,
  getViewSnapshot: () => null,
  pickPoint: async () => null,
  addMeasurement: vi.fn(),
  getToolContext: () => ({}) as PointCloudToolsContext,
});

function layerTools(viewer: CopcViewerState): ReactNode {
  return (
    <>
      <MeasureButton kind="distance" viewer={viewer} tools={tools} />
      <MeasureButton kind="height" viewer={viewer} tools={tools} />
      <MeasureButton kind="area" viewer={viewer} tools={tools} />
      <SelectPointsButton viewer={viewer} tools={tools} />
      <SectionButton viewer={viewer} tools={tools} />
      <RasterizeButton viewer={viewer} onOpen={vi.fn()} />
      <ThinButton viewer={viewer} onOpen={vi.fn()} />
      <FilterButton viewer={viewer} onOpen={vi.fn()} />
      <DtmButton viewer={viewer} onOpen={vi.fn()} />
      <MergeLayersButton viewer={viewer} />
    </>
  );
}

const TOOL_LABELS = ["距離", "高さ", "面積", "カット", "断面", "ラスタ化", "間引き", "フィルタ", "DTM", "合成"];

function buttonsByLabel(): Map<string, HTMLButtonElement> {
  const map = new Map<string, HTMLButtonElement>();
  for (const button of document.querySelectorAll<HTMLButtonElement>("button")) map.set(button.textContent ?? "", button);
  return map;
}

describe("the preview layer in the layer list (PF-1c AC-4, AC-8)", () => {
  it("marks only the provisional layer with 下見", () => {
    const cleanup = mount(<LayerList viewer={viewerSelecting(PREVIEW)} />);
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="layer-row"]')];
    expect(rows.map((row) => row.querySelector('[data-testid="layer-preview-badge"]')?.textContent ?? null)).toEqual([null, "下見"]);
    cleanup();
  });
});

describe("the layer tools while a preview is selected (PF-1c AC-4, AC-8)", () => {
  it("greys out every tool that works from layers and says it waits for the conversion", () => {
    const cleanup = mount(layerTools(viewerSelecting(PREVIEW)));
    const buttons = buttonsByLabel();
    for (const label of TOOL_LABELS) {
      expect(buttons.get(label)?.disabled, label).toBe(true);
      expect(buttons.get(label)?.title, label).toBe(PREVIEW_BLOCKS_TOOL_TITLE);
    }
    cleanup();
  });

  it("greys out merging when the preview is one of the selected layers", () => {
    const cleanup = mount(<MergeLayersButton viewer={viewerSelecting(COPC, PREVIEW)} />);
    const button = buttonsByLabel().get("合成");
    expect(button?.disabled).toBe(true);
    expect(button?.title).toBe(PREVIEW_BLOCKS_TOOL_TITLE);
    cleanup();
  });

  it("leaves the tools usable when a converted layer is selected", () => {
    const cleanup = mount(layerTools(viewerSelecting(COPC)));
    const buttons = buttonsByLabel();
    for (const label of TOOL_LABELS.filter((l) => l !== "合成")) {
      expect(buttons.get(label)?.disabled, label).toBe(false);
      expect(buttons.get(label)?.title, label).not.toBe(PREVIEW_BLOCKS_TOOL_TITLE);
    }
    cleanup();
  });

  it("keeps the display settings (着色・見た目) usable for the preview", () => {
    const cleanup = mount(<LayerActions viewer={viewerSelecting(PREVIEW)} />);
    const buttons = buttonsByLabel();
    expect(buttons.get("着色")?.disabled).toBe(false);
    expect(buttons.get("見た目")?.disabled).toBe(false);
    cleanup();
  });
});

describe("PreviewRemovalDialog (PF-1c AC-5, AC-8)", () => {
  function setUp() {
    const cancelConversion = vi.fn();
    const discard = vi.fn(() => Promise.resolve());
    const removed: string[] = [];
    const program = createPreviewProgram({
      getRenderer: () => null,
      getSource: () => ({ cancelConversion }) as unknown as DataSource,
      addLayerToList: () => {},
      removeLayer: (id) => removed.push(id),
      reportError: () => {},
      pointShape: "square",
    });
    const preview = { conversionId: 4, nodes: [], replacements: [], discard } as unknown as ConversionPreview;
    act(() => program.dispatch({ type: "previewArrived", preview, name: "beer.laz" }));
    return { program, cancelConversion, discard, removed };
  }

  function dialog(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[role="dialog"]');
  }

  it("asks before removing a converting preview, and does nothing when the user cancels", () => {
    const { program, cancelConversion, discard, removed } = setUp();
    const cleanup = mount(<PreviewRemovalDialog preview={program} />);
    expect(dialog()).toBeNull();

    act(() => program.dispatch({ type: "previewRemovalRequested", layerId: "preview-4" }));
    expect(dialog()?.textContent).toContain("変換も中止します");
    expect(dialog()?.textContent).toContain("下見を削除すると、変換も中止します");
    act(() => buttonsByLabel().get("キャンセル")?.click());

    expect(program.getModel().confirmingRemovalOf).toBeNull();
    expect(cancelConversion).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
    expect(removed).toEqual([]);
    cleanup();
  });

  it("cancels the conversion and removes and discards the preview when confirmed", () => {
    const { program, cancelConversion, discard, removed } = setUp();
    const cleanup = mount(<PreviewRemovalDialog preview={program} />);
    act(() => program.dispatch({ type: "previewRemovalRequested", layerId: "preview-4" }));
    act(() => document.querySelector<HTMLButtonElement>('[data-testid="preview-removal-confirm"]')?.click());

    expect(cancelConversion).toHaveBeenCalledTimes(1);
    expect(discard).toHaveBeenCalledTimes(1);
    expect(removed).toEqual(["preview-4"]);
    cleanup();
  });
});
