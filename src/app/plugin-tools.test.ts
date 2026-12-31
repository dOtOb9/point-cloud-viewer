import { describe, expect, it, vi } from "vitest";
import type { DtmRequest } from "../datasource/api/dtm";
import type { LayersState, ViewerLayer } from "../state/layers";
import { UNKNOWN_UNIT_NOTE, type DisplayUnit } from "../state/units";
import { pluginToolsOf, pluginUnitsOf } from "./plugin-tools";
import type { PointCloudToolsContext, ToolProgressState } from "./point-cloud-tools";
import { createStore } from "./store";

const PROGRESS: ToolProgressState = { title: "DTM", pointsRead: 0, totalPoints: 0 };

function layersSelecting(horizontalUnitToMeter: number | undefined) {
  const layer = { id: "layer-1", info: { crs: { name: "", kind: "other", horizontalUnitToMeter } } } as unknown as ViewerLayer;
  return createStore<LayersState>({ layers: [layer], selectedLayerId: "layer-1" });
}

describe("pluginToolsOf", () => {
  it("tells when a tool starts and ends, not every time its progress moves", () => {
    const progress = createStore<ToolProgressState | null>(null);
    const tools = pluginToolsOf({} as PointCloudToolsContext, progress, {
      getDisplayUnit: () => "meter",
      getDtmOutput: () => ({ format: "landxml", tiff: "colored" }),
    });
    const listener = vi.fn();
    tools.onRunningChange(listener);

    progress.set(PROGRESS);
    progress.set({ ...PROGRESS, pointsRead: 5 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(tools.isRunning()).toBe(true);
    progress.set(null);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(tools.isRunning()).toBe(false);
    expect(tools.dtmOutputDescription()).toBe("LandXML");
  });

  it("gives the presets in the display unit of the moment", () => {
    let display: DisplayUnit = "meter";
    const tools = pluginToolsOf({} as PointCloudToolsContext, createStore<ToolProgressState | null>(null), {
      getDisplayUnit: () => display,
      getDtmOutput: () => ({ format: "geotiff", tiff: "colored" }),
    });

    expect(tools.csfPresets().standard.clothResolution).toBe(0.5);
    display = "foot";
    expect(tools.csfPresets().standard.clothResolution).toBeCloseTo(0.5 / 0.3048, 9);
    expect(tools.csfPresets().steep.iterations).toBe(1500);
  });

  it("makes the DTM of the layer with the output setting and warns about an unknown unit", async () => {
    const layers = createStore<LayersState>({
      layers: [{ id: "layer-1", name: "site.laz", sourcePath: "site.laz", info: { crs: { name: "", kind: "none" } } } as unknown as ViewerLayer],
      selectedLayerId: "layer-1",
    });
    const reportError = vi.fn();
    const dtmCopc = vi.fn<(path: string, request: DtmRequest) => Promise<never>>(async () => {
      throw new Error("stop after the request");
    });
    const context = {
      getSource: () => ({ tools: { dtmCopc } }),
      getLayersState: layers.get,
      getTempDir: () => null,
      isMobile: false,
      setToolProgress: () => {},
      setStatus: () => {},
      reportError,
      toolLock: { running: false },
    } as unknown as PointCloudToolsContext;
    const tools = pluginToolsOf(context, createStore<ToolProgressState | null>(null), {
      getDisplayUnit: () => "meter",
      getDtmOutput: () => ({ format: "both", tiff: "values" }),
    });
    const presets = tools.csfPresets();

    tools.makeDtm("layer-1", { csf: presets.standard, cellSize: 2 });
    await vi.waitFor(() => expect(reportError).toHaveBeenCalledTimes(2));

    expect(reportError.mock.calls[0][0]).toContain("座標の単位が分からない");
    expect(dtmCopc.mock.calls[0][1]).toMatchObject({ cellSize: 2, output: { geotiff: true, landxml: true, tiff: "values", unit: "unknown" } });
  });
});

describe("pluginUnitsOf", () => {
  it.each([
    ["meter", 1, "m", 3],
    ["foot", 1, "ft", 3 / 0.3048],
    ["foot", undefined, UNKNOWN_UNIT_NOTE, 3 / 0.3048],
  ] as const)("in %s over a layer whose unit is %s", (display, horizontalUnitToMeter, label, converted) => {
    const units = pluginUnitsOf(layersSelecting(horizontalUnitToMeter), () => display);
    expect(units.selectedLayerLabel()).toBe(label);
    expect(units.fromMeters(3)).toBeCloseTo(converted, 9);
  });
});
