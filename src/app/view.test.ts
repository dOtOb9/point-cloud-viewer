import { describe, expect, it, vi } from "vitest";
import { FAKE_PLACE_BEFORE_MAP, fakeViewRenderer as fakeRenderer } from "./fake-view-renderer";
import {
  attachViewRenderer,
  createViewContext,
  detachViewRenderer,
  enterMapMode,
  fitAllView,
  focusLayerFacing,
  hasPointCloudLayer,
  isMapMode,
  leaveMapMode,
  setViewProjection,
  showViewPreset,
  addMapTileImage,
  mapTilesCovering,
  mapViewports,
  showMapTiles,
  syncViewWithLayers,
  syncViewWithStats,
} from "./view";
import { fakeCloudLayer, layersWithFakeRenderer } from "./fake-layers";
import type { ViewerLayer } from "../state/layers";

function attachedContext() {
  const ctx = createViewContext();
  const renderer = fakeRenderer();
  attachViewRenderer(ctx, renderer);
  return { ctx, renderer };
}

describe("view commands go to the renderer of this viewer", () => {
  it("a preset goes to the renderer", () => {
    const { ctx, renderer } = attachedContext();
    expect(showViewPreset(ctx, "front")).toBe(true);
    expect(renderer.setViewPreset).toHaveBeenCalledWith("front");
  });

  it("fit all goes to the renderer", () => {
    const { ctx, renderer } = attachedContext();
    expect(fitAllView(ctx)).toBe(true);
    expect(renderer.fitAll).toHaveBeenCalledTimes(1);
  });

  it("does nothing (and does not fail) before the renderer exists", () => {
    const ctx = createViewContext();
    expect(fitAllView(ctx)).toBe(false);
    expect(showViewPreset(ctx, "top")).toBe(false);
    expect(() => setViewProjection(ctx, "orthographic")).not.toThrow();
  });

  it("reports false when the renderer has no visible layer", () => {
    const { ctx, renderer } = attachedContext();
    renderer.fitAll.mockReturnValue(false);
    expect(fitAllView(ctx)).toBe(false);
  });

  it("two viewers do not share a view context", () => {
    const a = attachedContext();
    const b = attachedContext();
    setViewProjection(a.ctx, "orthographic");
    expect(b.ctx.state.get().projection).toBe("perspective");
    expect(b.renderer.setProjectionMode).not.toHaveBeenCalledWith("orthographic");
  });
});

describe("the projection lives in the view context, not in the renderer", () => {
  it("setting it stores it and tells the renderer", () => {
    const { ctx, renderer } = attachedContext();
    setViewProjection(ctx, "orthographic");
    expect(ctx.state.get().projection).toBe("orthographic");
    expect(renderer.setProjectionMode).toHaveBeenLastCalledWith("orthographic");
  });

  it("a new renderer gets the mode chosen before it existed", () => {
    const ctx = createViewContext();
    setViewProjection(ctx, "orthographic");
    const renderer = fakeRenderer();
    attachViewRenderer(ctx, renderer);
    expect(renderer.setProjectionMode).toHaveBeenCalledWith("orthographic");
    detachViewRenderer(ctx);
    expect(fitAllView(ctx)).toBe(false);
  });

  it("a renderer made again after the first one is gone gets the mode chosen with the first one", () => {
    const { ctx } = attachedContext();
    setViewProjection(ctx, "orthographic");
    detachViewRenderer(ctx);
    const next = fakeRenderer();
    attachViewRenderer(ctx, next);
    expect(next.setProjectionMode).toHaveBeenCalledTimes(1);
    expect(next.setProjectionMode).toHaveBeenCalledWith("orthographic");
  });

  it("subscribers are told when the projection changes, and only then", () => {
    const { ctx } = attachedContext();
    const listener = vi.fn();
    const stop = ctx.state.subscribe(listener);
    setViewProjection(ctx, "orthographic");
    expect(listener).toHaveBeenCalledTimes(1);
    setViewProjection(ctx, "orthographic");
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    setViewProjection(ctx, "perspective");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("hasPointCloudLayer / syncViewWithLayers (the one rule for the button and the keys)", () => {
  const point = { id: "a", info: { crs: { name: "", kind: "none" } } } as unknown as ViewerLayer;
  const measure = { id: "m", measurement: { kind: "distance" } } as unknown as ViewerLayer;

  it("only measurement layers (or none) -> false; a point-cloud layer -> true", () => {
    expect(hasPointCloudLayer([])).toBe(false);
    expect(hasPointCloudLayer([measure])).toBe(false);
    expect(hasPointCloudLayer([measure, point])).toBe(true);
  });

  it("syncViewWithLayers puts the answer into the context", () => {
    const ctx = createViewContext();
    syncViewWithLayers(ctx, [measure]);
    expect(ctx.pointCloud.get()).toBe(false);
    syncViewWithLayers(ctx, [measure, point]);
    expect(ctx.pointCloud.get()).toBe(true);
  });

  it("the coordinate system of the map is the one of the first point cloud that has one", () => {
    const ctx = createViewContext();
    const inEpsg = (epsg: number) => ({ id: String(epsg), info: { crs: { epsg, name: "", kind: "plane-rectangular" } } }) as unknown as ViewerLayer;
    syncViewWithLayers(ctx, [measure, point, inEpsg(6677), inEpsg(6678)]);
    expect(ctx.epsg.get()).toBe(6677);
    syncViewWithLayers(ctx, [point]);
    expect(ctx.epsg.get()).toBeNull();
  });
});

describe("the background of the map", () => {
  const area = { minX: 0, minY: 0, maxX: 10, maxY: 10, unitsPerPixel: 0.1 };
  const tile = { zoom: 18, x: 1, y: 2, corners: [0, 1, 1, 1, 1, 0, 0, 0] };

  it("asks the data source for the tiles of the shown area in the coordinate system of the points", async () => {
    const { ctx, renderer } = attachedContext();
    renderer.shownMapAreas.mockReturnValue([area]);
    const source = { mapTilesCovering: vi.fn(async () => ({ supported: true, tiles: [tile] })) };
    ctx.mapTileSource.set(source);
    ctx.epsg.set(6677);
    expect((await mapTilesCovering(ctx, mapViewports(ctx)[0])).tiles).toEqual([tile]);
    expect(source.mapTilesCovering).toHaveBeenCalledWith({ ...area, epsg: 6677 });
  });

  it("does not ask without a coordinate system", async () => {
    const { ctx, renderer } = attachedContext();
    renderer.shownMapAreas.mockReturnValue([area]);
    const source = { mapTilesCovering: vi.fn() };
    ctx.mapTileSource.set(source);
    expect(await mapTilesCovering(ctx, mapViewports(ctx)[0])).toEqual({ supported: false, tiles: [] });
    expect(source.mapTilesCovering).not.toHaveBeenCalled();
  });

  it("names a tile the same way when it is shown and when its picture arrives", () => {
    const { ctx, renderer } = attachedContext();
    const image = {} as ImageBitmap;
    showMapTiles(ctx, [tile]);
    addMapTileImage(ctx, tile, image);
    expect(renderer.setMapTiles).toHaveBeenCalledWith(["18/1/2"]);
    expect(renderer.addMapTileImage).toHaveBeenCalledWith({ key: "18/1/2", zoom: 18, corners: tile.corners }, image);
  });
});

describe("syncViewWithStats (the current viewpoint comes from the renderer stats)", () => {
  it("takes the viewpoint and whether the renderer draws a layer", () => {
    const ctx = createViewContext();
    syncViewWithStats(ctx, { viewPreset: "top", layerCount: 2 });
    expect(ctx.state.get()).toEqual({ projection: "perspective", preset: "top", rendererHasLayers: true });
    syncViewWithStats(ctx, { viewPreset: null, layerCount: 0 });
    expect(ctx.state.get()).toEqual({ projection: "perspective", preset: null, rendererHasLayers: false });
  });

  it("knows nothing before the first stats", () => {
    const ctx = createViewContext();
    syncViewWithStats(ctx, null);
    expect(ctx.state.get()).toEqual({ projection: "perspective", preset: null, rendererHasLayers: false });
  });

  it("does not tell subscribers when the stats change something else", () => {
    const ctx = createViewContext();
    syncViewWithStats(ctx, { viewPreset: "front", layerCount: 1 });
    const listener = vi.fn();
    ctx.state.subscribe(listener);
    syncViewWithStats(ctx, { viewPreset: "front", layerCount: 3 });
    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps the projection chosen by the user", () => {
    const ctx = createViewContext();
    setViewProjection(ctx, "orthographic");
    syncViewWithStats(ctx, { viewPreset: "left", layerCount: 1 });
    expect(ctx.state.get().projection).toBe("orthographic");
  });
});

describe("the map mode", () => {
  it("shows the map in parallel projection and goes back to the place and the projection from before", () => {
    const { ctx, renderer } = attachedContext();
    enterMapMode(ctx);
    expect(isMapMode(ctx.map.get())).toBe(true);
    expect(renderer.setProjectionMode).toHaveBeenLastCalledWith("orthographic");
    leaveMapMode(ctx);
    expect(isMapMode(ctx.map.get())).toBe(false);
    expect(renderer.leaveMapView).toHaveBeenLastCalledWith(FAKE_PLACE_BEFORE_MAP);
    expect(renderer.setProjectionMode).toHaveBeenLastCalledWith("perspective");
    expect(ctx.state.get().projection).toBe("perspective");
  });

  it("goes back to the parallel projection when that was used before", () => {
    const { ctx } = attachedContext();
    setViewProjection(ctx, "orthographic");
    enterMapMode(ctx);
    leaveMapMode(ctx);
    expect(ctx.state.get().projection).toBe("orthographic");
  });

  it("entering twice keeps the first place", () => {
    const { ctx, renderer } = attachedContext();
    enterMapMode(ctx);
    enterMapMode(ctx);
    expect(renderer.enterMapView).toHaveBeenCalledTimes(1);
  });

  it("choosing another view leaves the map without going back first", () => {
    const { ctx, renderer } = attachedContext();
    enterMapMode(ctx);
    showViewPreset(ctx, "front");
    expect(isMapMode(ctx.map.get())).toBe(false);
    expect(renderer.leaveMapView).toHaveBeenLastCalledWith(null);
    expect(renderer.setViewPreset).toHaveBeenCalledWith("front");
  });

  it("choosing a projection leaves the map and uses that projection", () => {
    const { ctx, renderer } = attachedContext();
    enterMapMode(ctx);
    setViewProjection(ctx, "perspective");
    expect(isMapMode(ctx.map.get())).toBe(false);
    expect(renderer.setProjectionMode).toHaveBeenLastCalledWith("perspective");
  });

  it("showing everything stays on the map", () => {
    const { ctx } = attachedContext();
    enterMapMode(ctx);
    fitAllView(ctx);
    expect(isMapMode(ctx.map.get())).toBe(true);
  });

  it("facing a cross-section leaves the map, and moving to a layer does not", () => {
    const { ctx } = attachedContext();
    const { layers } = layersWithFakeRenderer(fakeCloudLayer("layer-1"));
    enterMapMode(ctx);
    focusLayerFacing(ctx, layers, "layer-1");
    expect(isMapMode(ctx.map.get())).toBe(true);
    focusLayerFacing(ctx, layers, "layer-1", { yaw: 1, pitch: 0 });
    expect(isMapMode(ctx.map.get())).toBe(false);
  });

  it("a renderer made again starts in 3D with the projection from before the map", () => {
    const { ctx } = attachedContext();
    enterMapMode(ctx);
    detachViewRenderer(ctx);
    const next = fakeRenderer();
    attachViewRenderer(ctx, next);
    expect(isMapMode(ctx.map.get())).toBe(false);
    expect(next.setProjectionMode).toHaveBeenLastCalledWith("perspective");
  });

  it("does nothing before the renderer exists", () => {
    const ctx = createViewContext();
    enterMapMode(ctx);
    expect(isMapMode(ctx.map.get())).toBe(false);
  });
});
