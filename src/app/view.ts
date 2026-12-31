import type { PlaceBeforeMapView, PointCloudRenderer, RenderStats } from "../renderer/point-cloud-renderer";
import type { DataSource } from "../datasource/api/DataSource";
import type { MapTile, MapTileCover, MapViewport, ViewState } from "../plugin-api";
import { DEFAULT_PROJECTION_MODE, type ProjectionMode } from "../renderer/projection";
import type { ViewPresetId } from "../renderer/view-presets";
import { isMeasureLayer, type ViewerLayer } from "../state/layers";
import { focusLayer, type LayerContext } from "./layer-operations";
import { createStore, type Store } from "./store";

export type ViewRenderer = Pick<
  PointCloudRenderer,
  | "setViewPreset"
  | "fitAll"
  | "setProjectionMode"
  | "enterMapView"
  | "leaveMapView"
  | "shownMapAreas"
  | "setMapTiles"
  | "hasMapTileImage"
  | "addMapTileImage"
  | "clearMapTiles"
>;

export type MapTileSource = Pick<DataSource, "mapTilesCovering">;

export interface ViewBeforeMap {
  projection: ProjectionMode;
  place: PlaceBeforeMapView;
}

export interface MapModeState {
  before: ViewBeforeMap | null;
}

export interface ViewContext {
  state: Store<ViewState>;
  pointCloud: Store<boolean>;
  renderer: Store<ViewRenderer | null>;
  map: Store<MapModeState>;
  epsg: Store<number | null>;
  mapTileSource: Store<MapTileSource | null>;
}

export type ViewStats = Pick<RenderStats, "viewPreset" | "layerCount">;

export function createViewContext(): ViewContext {
  return {
    state: createStore<ViewState>({ projection: DEFAULT_PROJECTION_MODE, preset: null, rendererHasLayers: false }),
    pointCloud: createStore(false),
    renderer: createStore<ViewRenderer | null>(null),
    map: createStore<MapModeState>({ before: null }),
    epsg: createStore<number | null>(null),
    mapTileSource: createStore<MapTileSource | null>(null),
  };
}

function changeViewState(ctx: ViewContext, change: Partial<ViewState>): void {
  const current = ctx.state.get();
  const next = { ...current, ...change };
  const same = next.projection === current.projection && next.preset === current.preset && next.rendererHasLayers === current.rendererHasLayers;
  if (!same) ctx.state.set(next);
}

export function hasPointCloudLayer(layers: readonly ViewerLayer[]): boolean {
  return layers.some((layer) => !isMeasureLayer(layer));
}

function epsgOfPointClouds(layers: readonly ViewerLayer[]): number | null {
  for (const layer of layers) {
    if (!isMeasureLayer(layer) && layer.info.crs.epsg !== undefined) return layer.info.crs.epsg;
  }
  return null;
}

export function syncViewWithLayers(ctx: ViewContext, layers: readonly ViewerLayer[]): void {
  ctx.epsg.set(epsgOfPointClouds(layers));
  ctx.pointCloud.set(hasPointCloudLayer(layers));
}

export function syncViewWithStats(ctx: ViewContext, stats: ViewStats | null): void {
  changeViewState(ctx, { preset: stats?.viewPreset ?? null, rendererHasLayers: (stats?.layerCount ?? 0) > 0 });
}

export function attachViewRenderer(ctx: ViewContext, renderer: ViewRenderer): void {
  ctx.renderer.set(renderer);
  renderer.setProjectionMode(ctx.state.get().projection);
}

export function detachViewRenderer(ctx: ViewContext): void {
  forgetMapMode(ctx);
  ctx.renderer.set(null);
}

export function isMapMode(map: MapModeState): boolean {
  return map.before !== null;
}

function applyProjection(ctx: ViewContext, mode: ProjectionMode): void {
  changeViewState(ctx, { projection: mode });
  ctx.renderer.get()?.setProjectionMode(mode);
}

function forgetMapMode(ctx: ViewContext): void {
  const map = ctx.map.get();
  if (!map.before) return;
  changeViewState(ctx, { projection: map.before.projection });
  ctx.map.set({ before: null });
}

export function enterMapMode(ctx: ViewContext): void {
  const renderer = ctx.renderer.get();
  if (!renderer || isMapMode(ctx.map.get())) return;
  const before = { projection: ctx.state.get().projection, place: renderer.enterMapView() };
  applyProjection(ctx, "orthographic");
  ctx.map.set({ before });
}

function leaveMapModeTo(ctx: ViewContext, place: PlaceBeforeMapView | null): void {
  const renderer = ctx.renderer.get();
  const map = ctx.map.get();
  if (!renderer || !map.before) return;
  renderer.leaveMapView(place);
  applyProjection(ctx, map.before.projection);
  ctx.map.set({ before: null });
}

export function leaveMapMode(ctx: ViewContext): void {
  leaveMapModeTo(ctx, ctx.map.get().before?.place ?? null);
}

export function leaveMapModeForAnotherView(ctx: ViewContext): void {
  leaveMapModeTo(ctx, null);
}

export function mapViewports(ctx: ViewContext): MapViewport[] {
  const areas = ctx.renderer.get()?.shownMapAreas() ?? [];
  return areas.map((area) => ({ ...area, epsg: ctx.epsg.get() }));
}

export async function mapTilesCovering(ctx: ViewContext, viewport: MapViewport): Promise<MapTileCover> {
  const source = ctx.mapTileSource.get();
  const { epsg } = viewport;
  if (!source || epsg === null) return { supported: false, tiles: [] };
  return await source.mapTilesCovering({ ...viewport, epsg });
}

function mapTileKey(tile: MapTile): string {
  return `${tile.zoom}/${tile.x}/${tile.y}`;
}

export function showMapTiles(ctx: ViewContext, tiles: readonly MapTile[]): void {
  ctx.renderer.get()?.setMapTiles(tiles.map(mapTileKey));
}

export function hasMapTileImage(ctx: ViewContext, tile: MapTile): boolean {
  return ctx.renderer.get()?.hasMapTileImage(mapTileKey(tile)) ?? false;
}

export function addMapTileImage(ctx: ViewContext, tile: MapTile, image: ImageBitmap): void {
  ctx.renderer.get()?.addMapTileImage({ key: mapTileKey(tile), zoom: tile.zoom, corners: tile.corners }, image);
}

export function clearMapTiles(ctx: ViewContext): void {
  ctx.renderer.get()?.clearMapTiles();
}

export function setViewProjection(ctx: ViewContext, mode: ProjectionMode): void {
  leaveMapMode(ctx);
  applyProjection(ctx, mode);
}

export function showViewPreset(ctx: ViewContext, id: ViewPresetId): boolean {
  leaveMapModeForAnotherView(ctx);
  return ctx.renderer.get()?.setViewPreset(id) ?? false;
}

export function fitAllView(ctx: ViewContext): boolean {
  return ctx.renderer.get()?.fitAll() ?? false;
}

export function focusLayerFacing(ctx: ViewContext, layers: LayerContext, id: string, orientation?: { yaw: number; pitch: number }): void {
  if (orientation) leaveMapModeForAnotherView(ctx);
  focusLayer(layers, id, orientation);
}
