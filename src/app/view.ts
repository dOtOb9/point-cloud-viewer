import type { PlaceBeforeMapView, PointCloudRenderer, RenderStats } from "../renderer/point-cloud-renderer";
import type { ViewState } from "../plugin-api";
import { DEFAULT_PROJECTION_MODE, type ProjectionMode } from "../renderer/projection";
import type { ViewPresetId } from "../renderer/view-presets";
import { isMeasureLayer, type ViewerLayer } from "../state/layers";
import { focusLayer, type LayerContext } from "./layer-operations";
import { createStore, type Store } from "./store";

export type ViewRenderer = Pick<
  PointCloudRenderer,
  "setViewPreset" | "fitAll" | "setProjectionMode" | "enterMapView" | "leaveMapView" | "captureThumbnail"
>;

export interface ViewBeforeMap {
  projection: ProjectionMode;
  place: PlaceBeforeMapView;
}

export interface MapModeState {
  before: ViewBeforeMap | null;
  thumbnail3d: string | null;
  thumbnailMap: string | null;
}

const THUMBNAIL_PX = 144;

export interface ViewContext {
  state: Store<ViewState>;
  pointCloud: Store<boolean>;
  renderer: Store<ViewRenderer | null>;
  map: Store<MapModeState>;
}

export type ViewStats = Pick<RenderStats, "viewPreset" | "layerCount">;

export function createViewContext(): ViewContext {
  return {
    state: createStore<ViewState>({ projection: DEFAULT_PROJECTION_MODE, preset: null, rendererHasLayers: false }),
    pointCloud: createStore(false),
    renderer: createStore<ViewRenderer | null>(null),
    map: createStore<MapModeState>({ before: null, thumbnail3d: null, thumbnailMap: null }),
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

export function syncViewWithLayers(ctx: ViewContext, layers: readonly ViewerLayer[]): void {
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
  ctx.map.set({ ...map, before: null });
}

export function enterMapMode(ctx: ViewContext): void {
  const renderer = ctx.renderer.get();
  const map = ctx.map.get();
  if (!renderer || isMapMode(map)) return;
  const thumbnail3d = renderer.captureThumbnail(THUMBNAIL_PX);
  const before = { projection: ctx.state.get().projection, place: renderer.enterMapView() };
  applyProjection(ctx, "orthographic");
  ctx.map.set({ ...map, before, thumbnail3d });
}

function leaveMapModeTo(ctx: ViewContext, place: PlaceBeforeMapView | null): void {
  const renderer = ctx.renderer.get();
  const map = ctx.map.get();
  if (!renderer || !map.before) return;
  const thumbnailMap = renderer.captureThumbnail(THUMBNAIL_PX);
  renderer.leaveMapView(place);
  applyProjection(ctx, map.before.projection);
  ctx.map.set({ ...map, before: null, thumbnailMap });
}

export function leaveMapMode(ctx: ViewContext): void {
  leaveMapModeTo(ctx, ctx.map.get().before?.place ?? null);
}

export function leaveMapModeForAnotherView(ctx: ViewContext): void {
  leaveMapModeTo(ctx, null);
}

export function toggleMapMode(ctx: ViewContext): void {
  if (isMapMode(ctx.map.get())) leaveMapMode(ctx);
  else enterMapMode(ctx);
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
