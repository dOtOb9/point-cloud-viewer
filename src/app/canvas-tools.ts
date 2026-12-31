import { isWithinClickTolerance } from "../renderer/orbit-camera";
import { findLayer, isMeasureLayer, pointCloudInUse } from "../state/layers";
import type { Measurement, MeasureKind, Vec3 } from "../state/measure";
import {
  INITIAL_LAYER_TOOL_MODEL,
  updateLayerTool,
  type LayerToolEffects,
  type LayerToolMode,
  type LayerToolModel,
  type LayerToolMsg,
  type SectionSettings,
} from "./layer-tool";
import { INITIAL_MEASURE_MODEL, updateMeasure, type CanvasPoint, type MeasureEffects, type MeasureModel, type MeasureMsg } from "./measure-tool";
import { extractFromLayer, type PointCloudToolsContext } from "./point-cloud-tools";
import { createProgram, type Program } from "./tea";
import { isFormControl } from "./typing-target";

const MEASURE_NOTICE_MS = 2500;
const LAYER_TOOL_NOTICE_MS = 3000;

export interface CanvasToolsContext {
  getCanvas: () => HTMLCanvasElement | null;
  getViewSnapshot: () => { viewProj: number[]; up: Vec3 } | null;
  pickPoint: (cssX: number, cssY: number) => Promise<{ point: Vec3 } | null>;
  addMeasurement: (measurement: Measurement) => void;
  selectLayer: (id: string) => void;
  setDoubleTapFlyAllowed: (allowed: boolean) => void;
  getToolContext: () => PointCloudToolsContext;
}

interface Press extends CanvasPoint {
  readonly pointerType: string;
}

export interface CanvasTools {
  context: CanvasToolsContext;
  measure: Program<MeasureModel, MeasureMsg>;
  layerTool: Program<LayerToolModel, LayerToolMsg>;
}

export function createCanvasTools(context: CanvasToolsContext): CanvasTools {
  const measureEffects = createMeasureEffects(context);
  const layerToolEffects = createLayerToolEffects(context);
  const report = (error: unknown) => reportCanvasToolFailure(context, error);
  return {
    context,
    measure: createProgram<MeasureModel, MeasureMsg>(INITIAL_MEASURE_MODEL, (model, msg) => updateMeasure(model, msg, measureEffects), {
      effectFailed: (error) => ({ type: "effectFailed", error }),
      report,
    }),
    layerTool: createProgram<LayerToolModel, LayerToolMsg>(INITIAL_LAYER_TOOL_MODEL, (model, msg) => updateLayerTool(model, msg, layerToolEffects), {
      effectFailed: (error) => ({ type: "effectFailed", error }),
      report,
    }),
  };
}

export function toggleMeasure(tools: CanvasTools, kind: MeasureKind): void {
  tools.layerTool.dispatch({ type: "stopped" });
  tools.measure.dispatch({ type: "toggled", kind });
}

export function toggleLayerTool(tools: CanvasTools, mode: LayerToolMode): void {
  tools.measure.dispatch({ type: "stopped" });
  if (tools.layerTool.getModel().mode !== mode) selectPointCloudInsteadOfMeasurement(tools.context);
  tools.layerTool.dispatch({ type: "toggled", mode });
}

function selectPointCloudInsteadOfMeasurement(context: CanvasToolsContext): void {
  const state = context.getToolContext().getLayersState();
  const selected = findLayer(state.layers, state.selectedLayerId);
  if (!selected || !isMeasureLayer(selected)) return;
  const measured = pointCloudInUse(state);
  if (measured) context.selectLayer(measured.id);
}

export function finishPolygon({ context, layerTool }: CanvasTools): void {
  const canvas = context.getCanvas();
  if (!canvas) return;
  layerTool.dispatch({
    type: "polygonFinishRequested",
    canvas: { width: canvas.clientWidth, height: canvas.clientHeight },
    viewProj: context.getViewSnapshot()?.viewProj ?? null,
    targetLayerId: selectedPointCloudLayerId(context),
  });
}

export function confirmSection({ context, layerTool }: CanvasTools, settings: SectionSettings): void {
  layerTool.dispatch({ type: "sectionConfirmed", settings, up: viewUp(context), targetLayerId: selectedPointCloudLayerId(context) });
}

export function listenToCanvas(tools: CanvasTools, canvas: HTMLCanvasElement): () => void {
  let press: Press | null = null;
  const onPointerDown = (e: PointerEvent) => {
    press = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY, pointerType: e.pointerType } : null;
  };
  const onPointerMove = (e: PointerEvent) => {
    if (press && !isWithinClickTolerance(press.pointerType, press, e)) press = null;
  };
  const onClick = (e: MouseEvent) => {
    const start = press;
    press = null;
    if (start === null || !isSingleClickInPlace(start, e)) return;
    const rect = canvas.getBoundingClientRect();
    clickActiveTool(tools, { x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  const onDoubleClick = (e: MouseEvent) => {
    if (!isAnyToolActive(tools)) return;
    e.stopImmediatePropagation();
    finishActiveTool(tools);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isAnyToolActive(tools) || isFormControl(e.target)) return;
    if (e.key === "Escape") stopActiveTool(tools);
    else if (e.key === "Enter") finishActiveTool(tools);
  };

  const stopFollowingTools = allowDoubleTapFlyOnlyWithoutTool(tools);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("click", onClick);
  canvas.addEventListener("dblclick", onDoubleClick, true);
  window.addEventListener("keydown", onKeyDown);
  return () => {
    stopFollowingTools();
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("click", onClick);
    canvas.removeEventListener("dblclick", onDoubleClick, true);
    window.removeEventListener("keydown", onKeyDown);
  };
}

export function sampleCameraEveryFrame({ context, layerTool }: CanvasTools): () => void {
  let frame = 0;
  const sample = () => {
    const snapshot = context.getViewSnapshot();
    if (snapshot) layerTool.dispatch({ type: "cameraSampled", viewProj: snapshot.viewProj });
    frame = requestAnimationFrame(sample);
  };
  frame = requestAnimationFrame(sample);
  return () => cancelAnimationFrame(frame);
}

function allowDoubleTapFlyOnlyWithoutTool(tools: CanvasTools): () => void {
  const update = () => tools.context.setDoubleTapFlyAllowed(!isAnyToolActive(tools));
  update();
  const unsubscribes = [tools.measure.subscribe(update), tools.layerTool.subscribe(update)];
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
    tools.context.setDoubleTapFlyAllowed(true);
  };
}

function isSingleClickInPlace(start: Press, e: MouseEvent): boolean {
  return e.detail < 2 && isWithinClickTolerance(start.pointerType, start, e);
}

export function isAnyToolActive({ measure, layerTool }: CanvasTools): boolean {
  return measure.getModel().mode !== null || layerTool.getModel().mode !== null;
}

function clickActiveTool({ context, measure, layerTool }: CanvasTools, at: CanvasPoint): void {
  if (measure.getModel().mode !== null) measure.dispatch({ type: "canvasClicked", at });
  else layerTool.dispatch({ type: "canvasClicked", at, viewProj: context.getViewSnapshot()?.viewProj ?? null });
}

function finishActiveTool(tools: CanvasTools): void {
  if (tools.measure.getModel().mode !== null) tools.measure.dispatch({ type: "finishRequested" });
  else finishPolygon(tools);
}

export function stopActiveTool({ measure, layerTool }: CanvasTools): void {
  if (measure.getModel().mode !== null) measure.dispatch({ type: "stopped" });
  else layerTool.dispatch({ type: "stopped" });
}

function selectedPointCloudLayerId(context: CanvasToolsContext): string | null {
  const { layers, selectedLayerId } = context.getToolContext().getLayersState();
  const layer = findLayer(layers, selectedLayerId);
  return layer && !isMeasureLayer(layer) && layer.sourcePath !== undefined ? layer.id : null;
}

function viewUp(context: CanvasToolsContext): Vec3 {
  return context.getViewSnapshot()?.up ?? [0, 0, 1];
}

function unitVector([x, y, z]: Vec3): Vec3 {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

function reportCanvasToolFailure(context: CanvasToolsContext, error: unknown): void {
  context.getToolContext().reportError(`画面の操作を続けられませんでした: ${String(error)}`, "tool");
}

function createMeasureEffects(context: CanvasToolsContext): MeasureEffects {
  return {
    pickPoint: (at, session) => async (dispatch) => {
      const picked = await context.pickPoint(at.x, at.y);
      dispatch({ type: "pointPicked", session, point: picked?.point ?? null });
    },
    addMeasurement: (kind, points) => () => context.addMeasurement({ kind, points: [...points], up: unitVector(viewUp(context)) }),
    expireNotice: (notice) => (dispatch) => {
      setTimeout(() => dispatch({ type: "noticeExpired", notice }), MEASURE_NOTICE_MS);
    },
    reportFailure: (error) => () => reportCanvasToolFailure(context, error),
  };
}

function createLayerToolEffects(context: CanvasToolsContext): LayerToolEffects {
  return {
    pickPoint: (at, session) => async (dispatch) => {
      const picked = await context.pickPoint(at.x, at.y);
      dispatch({ type: "pointPicked", session, point: picked?.point ?? null });
    },
    extractCut: (layerId, filter) => () => extractFromLayer(context.getToolContext(), layerId, filter, "カット"),
    extractSection: (layerId, filter, normal, section) => () => {
      const [x, y, z] = normal;
      return extractFromLayer(context.getToolContext(), layerId, filter, "断面", [x, y, z], section);
    },
    expireNotice: (notice) => (dispatch) => {
      setTimeout(() => dispatch({ type: "noticeExpired", notice }), LAYER_TOOL_NOTICE_MS);
    },
    reportFailure: (error) => () => reportCanvasToolFailure(context, error),
  };
}
