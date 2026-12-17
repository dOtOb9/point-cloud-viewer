import type { PointCloudRenderer, RenderStats } from "../renderer/point-cloud-renderer";
import { receiveStats, type DisplayContext } from "./display-settings";
import { samplePreviewSwitch, type PreviewProgram } from "./preview-layer-effects";
import { syncViewWithStats, type ViewContext } from "./view";

export interface FrameStatsContext {
  display: DisplayContext;
  viewContext: ViewContext;
  preview: PreviewProgram;
  getRenderer: () => PointCloudRenderer | null;
}

export function receiveFrameStats(ctx: FrameStatsContext, stats: RenderStats): void {
  receiveStats(ctx.display, stats);
  syncViewWithStats(ctx.viewContext, stats);
  samplePreviewSwitch(ctx.preview, ctx.getRenderer());
}
