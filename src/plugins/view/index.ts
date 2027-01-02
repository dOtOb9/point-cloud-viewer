import { createElement } from "react";
import { PLUGIN_API_VERSION, type Cleanup, type PcvPlugin, type PluginHost, type Program } from "../../plugin-api";
import { createViewEffects } from "./effects";
import { VIEW_SHORTCUTS } from "./labels";
import { initialViewModel, updateView, type ViewModel, type ViewMsg } from "./model";
import { ViewpointSection } from "./view/ViewpointSection";
import { ViewStatus } from "./view/ViewStatus";

function activateView(host: PluginHost): Cleanup {
  const effects = createViewEffects(host);
  const program: Program<ViewModel, ViewMsg> = host.program<ViewModel, ViewMsg>(
    initialViewModel(host.layers.hasPointCloud(), host.view.get()),
    (model, msg) => updateView(model, msg, effects),
    (error) => ({ type: "effectFailed", error }),
  );

  const enabled = program.getModel().pointCloud;
  host.appearanceSections.add({ render: () => createElement(ViewpointSection, { program }) });
  const keys = VIEW_SHORTCUTS.map((shortcut) =>
    host.shortcuts.add({ key: shortcut.key, label: shortcut.label, kind: "harmless", enabled, run: () => program.dispatch(shortcut.msg) }),
  );
  host.status.add({ render: () => createElement(ViewStatus, { program }) });

  const unsubscribeFromProgram = program.subscribe(() => {
    const pointCloud = program.getModel().pointCloud;
    for (const key of keys) key.setEnabled(pointCloud);
  });
  const stopFollowingLayers = host.layers.onChange(() => program.dispatch({ type: "layersChanged", pointCloud: host.layers.hasPointCloud() }));
  const stopFollowingView = host.view.onChange(() => program.dispatch({ type: "viewChanged", view: host.view.get() }));

  return () => {
    stopFollowingView();
    stopFollowingLayers();
    unsubscribeFromProgram();
  };
}

export const viewPlugin: PcvPlugin = {
  id: "pcv.view",
  name: "視点",
  apiVersion: PLUGIN_API_VERSION,
  activate: activateView,
};
