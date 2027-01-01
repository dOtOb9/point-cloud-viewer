import type { DataSource } from "../datasource/api/DataSource";
import type { DtmInfo } from "../datasource/api/dtm";
import type { SectionGroundLine } from "../datasource/api/section-line";
import { NO_CLASSES, type ClassSet } from "../renderer/classification-set";
import type { ColorMode } from "../renderer/colormap";
import type { PointShape } from "../renderer/device-profile";
import type { GpuErrorSource } from "../renderer/gpu-error-log";
import type { PointCloudRenderer } from "../renderer/point-cloud-renderer";
import { effectiveSelectedIds, rangeSelectedIds, toggleSelectedId } from "../state/layer-selection";
import {
  EMPTY_LAYERS,
  addLayerToState,
  findLayer,
  hidesEveryFoundClass,
  layerShown,
  isMeasureLayer,
  pointCloudInUse,
  layerHoldsOpenFile,
  makeMeasureLayer,
  removeLayerFromState,
  resolveLayerColorMode,
  selectLayerInState,
  setLayerClassVisibleInList,
  setLayerColorModeInList,
  setLayerDtmInList,
  setLayerFoundClassesInList,
  setLayerPointShapeInList,
  setLayerPointSizeInList,
  setLayerSectionLineHistoryInList,
  setLayerSectionLineInList,
  setLayerVisibleInList,
  showAllLayerClassesInList,
  showOnlyLayerClassInList,
  toggleLayerClassListInList,
  type LayersState,
  type ViewerLayer,
} from "../state/layers";
import { MEASURE_KIND_NAME, type Measurement } from "../state/measure";
import type { History } from "./section-math";
import { createStore, type Store } from "./store";

export type LayerRenderer = Pick<
  PointCloudRenderer,
  "setLayerVisible" | "setLayerColorMode" | "setLayerPointShape" | "setLayerPointSize" | "setLayerHiddenClasses" | "focusLayer" | "focusBox" | "removeLayer"
>;

export interface LayerContext {
  state: Store<LayersState>;
  extraSelectedIds: Store<string[]>;
  numbering: { nextLayer: number; measured: Record<Measurement["kind"], number> };
  getRenderer: () => LayerRenderer | null;
  getSource: () => Pick<DataSource, "close"> | null;
  lastLayerRemoved: () => void;
  reportError: (message: string, source?: GpuErrorSource) => void;
}

export interface LayerSelection {
  layers: ViewerLayer[];
  selectedLayerId: string | null;
  selectedLayer: ViewerLayer | null;
  selectedLayerIds: string[];
}

export function createLayerContext(outside: Pick<LayerContext, "getRenderer" | "getSource" | "lastLayerRemoved" | "reportError">): LayerContext {
  return {
    state: createStore(EMPTY_LAYERS),
    extraSelectedIds: createStore<string[]>([]),
    numbering: { nextLayer: 1, measured: { distance: 0, height: 0, area: 0 } },
    ...outside,
  };
}

export function layerSelection({ layers, selectedLayerId }: LayersState, extraSelectedIds: readonly string[]): LayerSelection {
  return {
    layers,
    selectedLayerId,
    selectedLayer: findLayer(layers, selectedLayerId),
    selectedLayerIds: effectiveSelectedIds(layers, selectedLayerId, extraSelectedIds),
  };
}

function changeLayerList(ctx: LayerContext, change: (layers: ViewerLayer[]) => ViewerLayer[]): void {
  const current = ctx.state.get();
  ctx.state.set({ ...current, layers: change(current.layers) });
}

export function nextLayerId(ctx: LayerContext): string {
  return `layer-${ctx.numbering.nextLayer++}`;
}

export function addLayerToList(ctx: LayerContext, layer: ViewerLayer): void {
  ctx.state.set(addLayerToState(ctx.state.get(), layer));
}

export function selectLayer(ctx: LayerContext, id: string): void {
  ctx.extraSelectedIds.set([]);
  ctx.state.set(selectLayerInState(ctx.state.get(), id));
}

export function toggleLayerSelection(ctx: LayerContext, id: string): void {
  const current = ctx.state.get();
  if (!findLayer(current.layers, id)) return;
  const next = toggleSelectedId(current.layers, current.selectedLayerId, ctx.extraSelectedIds.get(), id);
  ctx.extraSelectedIds.set(next.ids);
  ctx.state.set({ ...current, selectedLayerId: next.primaryId });
}

export function selectLayerRange(ctx: LayerContext, id: string): void {
  const current = ctx.state.get();
  ctx.extraSelectedIds.set(rangeSelectedIds(current.layers, current.selectedLayerId, id));
  ctx.state.set(selectLayerInState(current, current.selectedLayerId ?? id));
}

export function setLayerVisible(ctx: LayerContext, id: string, visible: boolean): void {
  if (!findLayer(ctx.state.get().layers, id)) return;
  ctx.getRenderer()?.setLayerVisible(id, visible);
  changeLayerList(ctx, (layers) => setLayerVisibleInList(layers, id, visible));
}

export function setLayerColorMode(ctx: LayerContext, id: string, mode: ColorMode): void {
  const { layers } = ctx.state.get();
  const resolved = resolveLayerColorMode(layers, id, mode);
  const target = findLayer(layers, id);
  if (resolved === null || !target || isMeasureLayer(target)) return;
  ctx.getRenderer()?.setLayerColorMode(id, resolved);
  changeLayerList(ctx, (current) => setLayerColorModeInList(current, id, mode));
}

export function setLayerPointShape(ctx: LayerContext, id: string, shape: PointShape): void {
  if (!findLayer(ctx.state.get().layers, id)) return;
  ctx.getRenderer()?.setLayerPointShape(id, shape);
  changeLayerList(ctx, (layers) => setLayerPointShapeInList(layers, id, shape));
}

export function setLayerPointSize(ctx: LayerContext, id: string, px: number): void {
  if (!findLayer(ctx.state.get().layers, id)) return;
  ctx.getRenderer()?.setLayerPointSize(id, px);
  changeLayerList(ctx, (layers) => setLayerPointSizeInList(layers, id, px));
}

export function setLayerFoundClasses(ctx: LayerContext, id: string, found: ClassSet): void {
  if (!findLayer(ctx.state.get().layers, id)) return;
  changeLayerList(ctx, (layers) => setLayerFoundClassesInList(layers, id, found));
}

function changeHiddenClasses(ctx: LayerContext, id: string, change: (layers: ViewerLayer[]) => ViewerLayer[]): void {
  if (!findLayer(ctx.state.get().layers, id)) return;
  changeLayerList(ctx, change);
  ctx.getRenderer()?.setLayerHiddenClasses(id, findLayer(ctx.state.get().layers, id)?.hiddenClasses ?? NO_CLASSES);
}

export function setLayerClassVisible(ctx: LayerContext, id: string, code: number, visible: boolean): void {
  changeHiddenClasses(ctx, id, (layers) => setLayerClassVisibleInList(layers, id, code, visible));
}

export function showOnlyLayerClass(ctx: LayerContext, id: string, code: number): void {
  changeHiddenClasses(ctx, id, (layers) => showOnlyLayerClassInList(layers, id, code));
}

export function showAllLayerClasses(ctx: LayerContext, id: string): void {
  changeHiddenClasses(ctx, id, (layers) => showAllLayerClassesInList(layers, id));
}

export function toggleLayerShown(ctx: LayerContext, id: string): void {
  const layer = findLayer(ctx.state.get().layers, id);
  if (!layer) return;
  const shown = layerShown(layer);
  if (shown === "all") {
    setLayerVisible(ctx, id, false);
    return;
  }
  if (shown === "some" || hidesEveryFoundClass(layer)) showAllLayerClasses(ctx, id);
  if (shown === "none") setLayerVisible(ctx, id, true);
}

export function toggleLayerClassList(ctx: LayerContext, id: string): void {
  changeLayerList(ctx, (layers) => toggleLayerClassListInList(layers, id));
}

export function setLayerDtm(ctx: LayerContext, id: string, dtm: DtmInfo): void {
  changeLayerList(ctx, (layers) => setLayerDtmInList(layers, id, dtm));
}

export function setLayerSectionLine(ctx: LayerContext, id: string, line: SectionGroundLine): void {
  changeLayerList(ctx, (layers) => setLayerSectionLineInList(layers, id, line));
}

export function setLayerSectionLineHistory(ctx: LayerContext, id: string, history: History<SectionGroundLine>): void {
  changeLayerList(ctx, (layers) => setLayerSectionLineHistoryInList(layers, id, history));
}

export function focusLayer(ctx: LayerContext, id: string, orientation?: { yaw: number; pitch: number }): void {
  const layer = findLayer(ctx.state.get().layers, id);
  if (layer?.measurement) ctx.getRenderer()?.focusBox(layer.info.min, layer.info.max);
  else ctx.getRenderer()?.focusLayer(id, orientation);
}

export function removeLayer(ctx: LayerContext, id: string): void {
  const current = ctx.state.get();
  const layer = findLayer(current.layers, id);
  if (!layer) return;
  ctx.getRenderer()?.removeLayer(id);
  if (layer.download) URL.revokeObjectURL(layer.download.url);
  const next = removeLayerFromState(current, id);
  ctx.state.set(next);
  if (next.layers.length === 0) ctx.lastLayerRemoved();
  if (!layerHoldsOpenFile(layer)) return;
  ctx.getSource()
    ?.close(layer.cloudId)
    .catch((e: unknown) => ctx.reportError(`ファイルを閉じられませんでした: ${String(e)}`, "node-read"));
}

export function addMeasurement(ctx: LayerContext, measurement: Measurement): void {
  const source = pointCloudInUse(ctx.state.get());
  ctx.numbering.measured[measurement.kind] += 1;
  const name = `${MEASURE_KIND_NAME[measurement.kind]} ${ctx.numbering.measured[measurement.kind]}`;
  addLayerToList(ctx, makeMeasureLayer(nextLayerId(ctx), name, measurement, source));
}

export async function copyConversionBreakdown(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e: unknown) {
    console.error("copyConversionBreakdown failed", e);
    return false;
  }
}
