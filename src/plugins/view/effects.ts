import type { PluginHost } from "../../plugin-api";
import type { ViewEffects } from "./model";

export function createViewEffects(host: PluginHost): ViewEffects {
  return {
    fitAll: () => host.view.fitAll(),
    showPreset: (id) => () => host.view.showPreset(id),
    setProjection: (mode) => () => host.view.setProjection(mode),
  };
}
