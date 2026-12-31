import type { DataSource } from "../datasource/api/DataSource";
import type { ExtractFilter, ToolOptions, ToolProgress, ToolResult } from "../datasource/api/tools";
import type { FilterRequest, ThinRequest } from "../datasource/api/thin-filter";
import type { DtmFile, DtmFileKind, DtmInfo, DtmRequest } from "../datasource/api/dtm";
import { NO_CLASSES } from "../renderer/class-set";
import type { ColorMode } from "../renderer/colormap";
import type { GpuErrorSource } from "../renderer/gpu-error-log";
import { horizontalBasis } from "../renderer/up-axis";
import type { SectionGroundLine } from "../datasource/api/section-line";
import { findLayer, hiddenFoundClasses, isMeasureLayer, type LayersState, type SectionInfo } from "../state/layers";
import { effectiveSelectedIds, toolSourceLayers } from "../state/layer-selection";
import { sectionYaw } from "../state/tool-math";
import { lengthUnitsFor } from "../state/units";
import { sectionLineRequestFor } from "./csf-params";
import type { ViewerStatus } from "../state/viewer-status";
import { hiddenClassesAreIncludedMessage } from "../state/class-names";

export interface ToolProgressState {
  title: string;
  pointsRead: number;
  totalPoints: number;
  showAsPercent?: boolean;
  isExport?: boolean;
}

export const ANOTHER_TOOL_IS_RUNNING_MESSAGE = "別の点群ツールを実行中です。終わってからやり直してください";

export interface PointCloudToolsContext {
  getSource: () => DataSource | null;
  getLayersState: () => LayersState;
  getViewUp: () => readonly [number, number, number];
  getExtraSelectedIds: () => readonly string[];
  getTempDir: () => string | null;
  isMobile: boolean;
  addOpenedLayer: (path: string, name: string, section?: SectionInfo) => Promise<{ layerId: string }>;
  setSectionLine: (layerId: string, line: SectionGroundLine) => void;
  setLayerDtm: (layerId: string, dtm: DtmInfo) => void;
  setLayerColorMode: (id: string, mode: ColorMode) => void;
  focusLayer: (id: string, orientation?: { yaw: number; pitch: number }) => void;
  setLayerVisible: (id: string, visible: boolean) => void;
  setStatus: (status: ViewerStatus) => void;
  setToolProgress: (progress: ToolProgressState | null) => void;
  reportError: (message: string, source?: GpuErrorSource) => void;
  toolLock: { running: boolean };
}

function reportToolMessage(ctx: PointCloudToolsContext, message: string): void {
  ctx.reportError(message, "tool");
}

export function tellThatHiddenClassesAreIncluded(ctx: PointCloudToolsContext, sourceLayerIds: readonly string[]): void {
  for (const id of sourceLayerIds) {
    const layer = findLayer(ctx.getLayersState().layers, id);
    const hidden = layer ? hiddenFoundClasses(layer) : NO_CLASSES;
    if (!layer || hidden === NO_CLASSES) continue;
    reportToolMessage(ctx, hiddenClassesAreIncludedMessage(layer.name, hidden));
  }
}

export function toolOptionsFor(ctx: PointCloudToolsContext, onProgress: (progress: ToolProgress) => void): ToolOptions {
  return { tempDir: ctx.getTempDir(), isMobile: ctx.isMobile, onProgress };
}

export function hideSourceLayers(ctx: PointCloudToolsContext, sourceLayerIds: readonly string[]): void {
  for (const id of sourceLayerIds) ctx.setLayerVisible(id, false);
}

async function runTool(
  ctx: PointCloudToolsContext,
  title: string,
  resultName: string,
  sourceLayerIds: readonly string[],
  run: (source: DataSource, options: ToolOptions) => Promise<ToolResult>,
  viewNormal?: readonly [number, number, number],
  section?: SectionInfo,
  showAsPercent = false,
): Promise<string | null> {
  const source = ctx.getSource();
  if (!source) return null;
  if (ctx.toolLock.running) {
    reportToolMessage(ctx, ANOTHER_TOOL_IS_RUNNING_MESSAGE);
    return null;
  }
  ctx.toolLock.running = true;
  tellThatHiddenClassesAreIncluded(ctx, sourceLayerIds);
  ctx.setToolProgress({ title, pointsRead: 0, totalPoints: 0, ...(showAsPercent ? { showAsPercent } : {}) });
  try {
    const result = await run(
      source,
      toolOptionsFor(ctx, (p) =>
        ctx.setToolProgress({ title, pointsRead: p.pointsRead, totalPoints: p.totalPoints, ...(showAsPercent ? { showAsPercent } : {}) }),
      ),
    );
    for (const warning of result.warnings) reportToolMessage(ctx, warning);
    const { layerId } = await ctx.addOpenedLayer(result.outputPath, resultName, section);
    ctx.setStatus({ kind: "ready" });
    hideSourceLayers(ctx, sourceLayerIds);
    if (viewNormal) {
      const { right, forward } = horizontalBasis(ctx.getViewUp());
      ctx.focusLayer(layerId, { yaw: sectionYaw(viewNormal, right, forward), pitch: 0 });
    }
    return layerId;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    reportToolMessage(ctx, message.includes("キャンセル") ? `${title}をキャンセルしました` : message);
    return null;
  } finally {
    ctx.toolLock.running = false;
    ctx.setToolProgress(null);
  }
}

export async function extractFromLayer(
  ctx: PointCloudToolsContext,
  layerId: string,
  filter: ExtractFilter,
  label: "カット" | "断面",
  viewNormal?: readonly [number, number, number],
  section?: SectionInfo,
): Promise<void> {
  const layer = findLayer(ctx.getLayersState().layers, layerId);
  if (!layer || isMeasureLayer(layer) || layer.sourcePath === undefined) {
    reportToolMessage(ctx, "点群のレイヤーを選んでください");
    return;
  }
  const path = layer.sourcePath;
  const newLayerId = await runTool(
    ctx,
    `${label}（${layer.name}）`,
    `${label} - ${layer.name}`,
    [layer.id],
    (source, options) => source.tools.extractToCopc(path, filter, options),
    viewNormal,
    section,
  );
  if (section && newLayerId !== null) await computeSectionLine(ctx, newLayerId, section);
}

export async function computeSectionLine(ctx: PointCloudToolsContext, sectionLayerId: string, section: SectionInfo): Promise<void> {
  const source = ctx.getSource();
  if (!source) return;
  const sourceLayer = findLayer(ctx.getLayersState().layers, section.sourceLayerId);
  if (!sourceLayer || isMeasureLayer(sourceLayer)) {
    reportToolMessage(ctx, "断面線の元になるレイヤーが見つからないため、断面線は作れませんでした");
    return;
  }
  if (ctx.toolLock.running) {
    reportToolMessage(ctx, ANOTHER_TOOL_IS_RUNNING_MESSAGE);
    return;
  }
  const title = `断面線の計算（${sourceLayer.name}）`;
  ctx.toolLock.running = true;
  ctx.setToolProgress({ title, pointsRead: 0, totalPoints: 0, showAsPercent: true });
  try {
    const line = { a: section.a, b: section.b, up: section.up };
    const { request, warning } = sectionLineRequestFor(section.linePreset, lengthUnitsFor(sourceLayer.info.crs, "meter"));
    if (warning) reportToolMessage(ctx, warning);
    const options = toolOptionsFor(ctx, (p) =>
      ctx.setToolProgress({ title, pointsRead: p.pointsRead, totalPoints: p.totalPoints, showAsPercent: true }),
    );
    const result = await source.tools.computeSectionLine(sourceLayer.cloudId, line, request, options);
    ctx.setSectionLine(sectionLayerId, result);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    reportToolMessage(ctx, message.includes("キャンセル") ? `${title}をキャンセルしました` : message);
  } finally {
    ctx.toolLock.running = false;
    ctx.setToolProgress(null);
  }
}

export async function mergeSelectedLayers(ctx: PointCloudToolsContext): Promise<void> {
  const current = ctx.getLayersState();
  const sources = toolSourceLayers(
    current.layers,
    effectiveSelectedIds(current.layers, current.selectedLayerId, ctx.getExtraSelectedIds()),
  );
  if (sources.length < 2) {
    reportToolMessage(ctx, "合成するには点群のレイヤーを2つ以上選んでください（Ctrl か Shift を押しながらクリック。タッチでは長押しして「一緒に選ぶ」）");
    return;
  }
  const paths = sources.map((l) => l.sourcePath as string);
  await runTool(
    ctx,
    `合成（${sources.length}レイヤー）`,
    `合成 (${sources.length})`,
    sources.map((l) => l.id),
    (source, options) => source.tools.mergeCopcs(paths, options),
  );
}

export function cancelTool(ctx: PointCloudToolsContext): void {
  ctx.getSource()?.tools.cancel();
}

export async function thinLayer(ctx: PointCloudToolsContext, layerId: string, request: ThinRequest): Promise<void> {
  const layer = findLayer(ctx.getLayersState().layers, layerId);
  if (!layer || isMeasureLayer(layer) || layer.sourcePath === undefined) {
    reportToolMessage(ctx, "点群のレイヤーを選んでください");
    return;
  }
  const path = layer.sourcePath;
  await runTool(
    ctx,
    `間引き（${layer.name}）`,
    `間引き - ${layer.name}`,
    [layer.id],
    (source, options) => source.tools.thinCopc(path, request, options),
  );
}

export async function filterLayer(ctx: PointCloudToolsContext, layerId: string, request: FilterRequest): Promise<void> {
  const layer = findLayer(ctx.getLayersState().layers, layerId);
  if (!layer || isMeasureLayer(layer) || layer.sourcePath === undefined) {
    reportToolMessage(ctx, "点群のレイヤーを選んでください");
    return;
  }
  const path = layer.sourcePath;
  await runTool(
    ctx,
    `フィルタ（${layer.name}）`,
    `フィルタ - ${layer.name}`,
    [layer.id],
    (source, options) => source.tools.filterCopc(path, request, options),
  );
}

export async function makeDtm(ctx: PointCloudToolsContext, layerId: string, request: DtmRequest): Promise<void> {
  const layer = findLayer(ctx.getLayersState().layers, layerId);
  if (!layer || isMeasureLayer(layer) || layer.sourcePath === undefined) {
    reportToolMessage(ctx, "点群のレイヤーを選んでください");
    return;
  }
  const path = layer.sourcePath;
  const made: { dtm: DtmInfo | null } = { dtm: null };
  const newLayerId = await runTool(
    ctx,
    `DTM（${layer.name}）`,
    `地表 - ${layer.name}`,
    [layer.id],
    async (source, options) => {
      const result = await source.tools.dtmCopc(path, request, options);
      made.dtm = result.dtm;
      return result;
    },
    undefined,
    undefined,
    true,
  );
  if (newLayerId === null || made.dtm === null) return;
  ctx.setLayerDtm(newLayerId, made.dtm);
  ctx.setLayerColorMode(newLayerId, "classification");
}

export async function saveDtmFile(ctx: PointCloudToolsContext, file: DtmFile, kind: DtmFileKind): Promise<void> {
  const source = ctx.getSource();
  if (!source) return;
  try {
    await source.tools.saveDtmFile(file, kind);
  } catch (e) {
    reportToolMessage(ctx, e instanceof Error ? e.message : String(e));
  }
}
