import type { PluginHost } from "../../plugin-api";
import type { ExportEffects } from "./model";

export function createExportEffects(host: PluginHost): ExportEffects {
  return {
    exportPointCloud: (layerId) => () => host.layers.exportPointCloud(layerId),
  };
}
