import { findLayer, layerHoldsOpenFile } from "../state/layers";
import { pointCloudFileName } from "./export-file-name";
import {
  ANOTHER_TOOL_IS_RUNNING_MESSAGE,
  hiddenClassProgress,
  toolOptionsFor,
  type PointCloudToolsContext,
} from "./point-cloud-tools";

const CANCELLED_BY_THE_BACKEND = "キャンセルされた";

export async function exportPointCloudLayer(ctx: PointCloudToolsContext, layerId: string): Promise<void> {
  const source = ctx.getSource();
  if (!source) return;
  const layer = findLayer(ctx.getLayersState().layers, layerId);
  if (!layer || !layerHoldsOpenFile(layer) || layer.sourcePath === undefined) {
    ctx.reportError("点群のレイヤーを選んでください", "tool");
    return;
  }
  if (ctx.toolLock.running) {
    ctx.reportError(ANOTHER_TOOL_IS_RUNNING_MESSAGE, "tool");
    return;
  }
  const cloud = { path: layer.sourcePath, cloudId: layer.cloudId, fileName: pointCloudFileName(layer.name) };
  const title = `書き出し（${layer.name}）`;
  ctx.toolLock.running = true;
  try {
    const destination = await source.tools.choosePointCloudDestination(cloud.fileName);
    if (destination === null) return;
    const unchanging = { title, isExport: true, ...hiddenClassProgress(ctx, [layerId]) };
    const showProgress = (pointsRead: number, totalPoints: number) => ctx.setToolProgress({ ...unchanging, pointsRead, totalPoints });
    if (destination.kind === "file") showProgress(0, 0);
    await source.tools.exportPointCloud(
      cloud,
      destination,
      toolOptionsFor(ctx, (p) => showProgress(p.pointsRead, p.totalPoints)),
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    ctx.reportError(message === CANCELLED_BY_THE_BACKEND ? `${title}をキャンセルしました` : message, "tool");
  } finally {
    ctx.toolLock.running = false;
    ctx.setToolProgress(null);
  }
}
