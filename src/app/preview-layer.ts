import type { ConversionPreview } from "../datasource/api/DataSource";
import type { LayerStats } from "../renderer/render-stats";
import type { Effect } from "./tea";

export type PreviewPhase = "converting" | "converted" | "switching" | "stopped";

export interface PreviewRun {
  readonly conversionId: number;
  readonly layerId: string;
  readonly phase: PreviewPhase;
  readonly copcLayerId: string | null;
  readonly preview: ConversionPreview;
}

export interface PreviewModel {
  readonly runs: readonly PreviewRun[];
  readonly abandonedConversionId: number | null;
  readonly confirmingRemovalOf: string | null;
  readonly newestEndedConversionHadNoPreview: boolean;
}

export type PreviewMsg =
  | { type: "conversionStarted" }
  | { type: "previewArrived"; preview: ConversionPreview; name: string }
  | { type: "conversionFinished" }
  | { type: "conversionFailed" }
  | { type: "conversionCancelled" }
  | { type: "copcLayerAdded"; layerId: string }
  | { type: "copcStatsSampled"; copcLayerId: string; stats: LayerStats | null; pointBudget: number }
  | { type: "previewRemovalRequested"; layerId: string }
  | { type: "previewRemovalConfirmed" }
  | { type: "previewRemovalDismissed" }
  | { type: "effectFailed"; error: unknown };

export interface PreviewEffects {
  addPreviewLayer(layerId: string, preview: ConversionPreview, name: string): Effect<PreviewMsg>;
  replacePreviewHierarchy(layerId: string, preview: ConversionPreview): Effect<PreviewMsg>;
  removePreviewLayer(layerId: string): Effect<PreviewMsg>;
  discardPreview(preview: ConversionPreview): Effect<PreviewMsg>;
  cancelConversion: Effect<PreviewMsg>;
  reportFailure(error: unknown): Effect<PreviewMsg>;
}

export type OpenAfterConversion = "drop" | "openKeepingCamera" | "open";

export const MAX_ENDED_PREVIEWS_KEPT = 1;

export const WEB_PREVIEW_POINT_CAP = 4_000_000;

export function previewPointCapFor(pointBudgetMax: number): number {
  return Math.min(WEB_PREVIEW_POINT_CAP, Math.floor(pointBudgetMax / 2));
}

export const INITIAL_PREVIEW_MODEL: PreviewModel = {
  runs: [],
  abandonedConversionId: null,
  confirmingRemovalOf: null,
  newestEndedConversionHadNoPreview: false,
};

export function previewLayerIdFor(conversionId: number): string {
  return `preview-${conversionId}`;
}

export function copcCoversPreview(stats: LayerStats, pointBudget: number): boolean {
  const drawsHalfTheBudget = stats.drawnPoints >= pointBudget / 2;
  const hasNothingLeftToLoad = stats.loadingNodes === 0 && stats.queuedNodes === 0;
  return drawsHalfTheBudget || hasNothingLeftToLoad;
}

export function openAfterConversion(model: PreviewModel): OpenAfterConversion {
  if (model.abandonedConversionId !== null) return "drop";
  return hasConvertingPreview(model) ? "openKeepingCamera" : "open";
}

export function hasConvertingPreview(model: PreviewModel): boolean {
  return model.runs.some((run) => run.phase === "converting");
}

export interface ConversionDialogView {
  readonly converting: boolean;
  readonly convertingPreviewShown: boolean;
}

export type ConversionDialogChange = "open" | "close" | "keep";

export function conversionDialogChange(prev: ConversionDialogView, next: ConversionDialogView): ConversionDialogChange {
  if (next.convertingPreviewShown && !prev.convertingPreviewShown) return "close";
  if (next.converting && !prev.converting && !next.convertingPreviewShown) return "open";
  return "keep";
}

export function isPreviewLayer(model: PreviewModel, layerId: string): boolean {
  return model.runs.some((run) => run.layerId === layerId);
}

type Step = [PreviewModel, Effect<PreviewMsg>[]];

function withRun(model: PreviewModel, run: PreviewRun): PreviewModel {
  return { ...model, runs: model.runs.map((r) => (r.conversionId === run.conversionId ? run : r)) };
}

function withoutRun(model: PreviewModel, run: PreviewRun): PreviewModel {
  const confirmingRemovalOf = model.confirmingRemovalOf === run.layerId ? null : model.confirmingRemovalOf;
  return { ...model, runs: model.runs.filter((r) => r.conversionId !== run.conversionId), confirmingRemovalOf };
}

function removeRun(model: PreviewModel, run: PreviewRun, effects: PreviewEffects): Step {
  return [withoutRun(model, run), [effects.removePreviewLayer(run.layerId), effects.discardPreview(run.preview)]];
}

function runInPhase(model: PreviewModel, phase: PreviewPhase): PreviewRun | undefined {
  return model.runs.find((run) => run.phase === phase);
}

function previewArrived(model: PreviewModel, preview: ConversionPreview, name: string, effects: PreviewEffects): Step {
  if (preview.conversionId === model.abandonedConversionId) return [model, []];
  const run = model.runs.find((r) => r.conversionId === preview.conversionId);
  if (run) return [withRun(model, { ...run, preview }), [effects.replacePreviewHierarchy(run.layerId, preview)]];
  const layerId = previewLayerIdFor(preview.conversionId);
  const added: PreviewRun = { conversionId: preview.conversionId, layerId, phase: "converting", copcLayerId: null, preview };
  const withAdded = { ...model, runs: [...model.runs, added], newestEndedConversionHadNoPreview: false };
  return [withAdded, [effects.addPreviewLayer(layerId, preview, name)]];
}

function endedPreviewsToKeep(model: PreviewModel): number {
  return model.newestEndedConversionHadNoPreview ? 0 : MAX_ENDED_PREVIEWS_KEPT;
}

function removeEndedRunsBeyond(limit: number, model: PreviewModel, effects: PreviewEffects): Step {
  const ended = model.runs.filter((run) => run.phase !== "converting");
  let kept = model;
  const removing: Effect<PreviewMsg>[] = [];
  for (const run of ended.slice(0, Math.max(0, ended.length - limit))) {
    const [next, effectsOfRun] = removeRun(kept, run, effects);
    kept = next;
    removing.push(...effectsOfRun);
  }
  return [kept, removing];
}

function conversionEnded(model: PreviewModel, phase: "converted" | "stopped"): Step {
  const converting = runInPhase(model, "converting") ?? (phase === "stopped" ? runInPhase(model, "converted") : undefined);
  const hadPreview = converting !== undefined || model.abandonedConversionId !== null;
  const ended = {
    ...model,
    abandonedConversionId: null,
    newestEndedConversionHadNoPreview: hadPreview ? model.newestEndedConversionHadNoPreview : true,
  };
  return [converting ? withRun(ended, { ...converting, phase }) : ended, []];
}

function copcLayerAdded(model: PreviewModel, copcLayerId: string): Step {
  const converted = runInPhase(model, "converted");
  if (!converted) return [model, []];
  return [withRun(model, { ...converted, phase: "switching", copcLayerId }), []];
}

function copcStatsSampled(model: PreviewModel, msg: Extract<PreviewMsg, { type: "copcStatsSampled" }>, effects: PreviewEffects): Step {
  const run = model.runs.find((r) => r.phase === "switching" && r.copcLayerId === msg.copcLayerId);
  if (!run) return [model, []];
  if (msg.stats !== null && !copcCoversPreview(msg.stats, msg.pointBudget)) return [model, []];
  return removeRun(model, run, effects);
}

function previewRemovalRequested(model: PreviewModel, layerId: string, effects: PreviewEffects): Step {
  const run = model.runs.find((r) => r.layerId === layerId);
  if (!run) return [model, []];
  if (run.phase === "converting") return [{ ...model, confirmingRemovalOf: layerId }, []];
  return removeRun(model, run, effects);
}

function previewRemovalConfirmed(model: PreviewModel, effects: PreviewEffects): Step {
  const run = model.runs.find((r) => r.layerId === model.confirmingRemovalOf);
  if (!run) return [{ ...model, confirmingRemovalOf: null }, []];
  const [removed, removing] = removeRun(model, run, effects);
  if (run.phase !== "converting") return [removed, removing];
  return [{ ...removed, abandonedConversionId: run.conversionId }, [effects.cancelConversion, ...removing]];
}

export function updatePreview(model: PreviewModel, msg: PreviewMsg, effects: PreviewEffects): Step {
  switch (msg.type) {
    case "conversionStarted":
      return removeEndedRunsBeyond(endedPreviewsToKeep(model), model, effects);
    case "previewArrived":
      return previewArrived(model, msg.preview, msg.name, effects);
    case "conversionFinished":
      return conversionEnded(model, "converted");
    case "conversionFailed":
    case "conversionCancelled":
      return conversionEnded(model, "stopped");
    case "copcLayerAdded":
      return copcLayerAdded(model, msg.layerId);
    case "copcStatsSampled":
      return copcStatsSampled(model, msg, effects);
    case "previewRemovalRequested":
      return previewRemovalRequested(model, msg.layerId, effects);
    case "previewRemovalConfirmed":
      return previewRemovalConfirmed(model, effects);
    case "previewRemovalDismissed":
      return [model.confirmingRemovalOf === null ? model : { ...model, confirmingRemovalOf: null }, []];
    case "effectFailed":
      return [model, [effects.reportFailure(msg.error)]];
  }
}
