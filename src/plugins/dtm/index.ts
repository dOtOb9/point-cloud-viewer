import { createElement } from "react";
import { Mountain } from "lucide-react";
import { PLUGIN_API_VERSION, type Cleanup, type PcvPlugin, type PluginHost, type Program } from "../../plugin-api";
import { createDtmEffects, type OpenedDialog } from "./effects";
import { DTM_DEFAULT_CELL_SIZE_M } from "./form";
import { dtmButtonTitle } from "./labels";
import { canOpenDialog, initialDtmModel, updateDtm, type DtmDialogDefaults, type DtmModel, type DtmMsg } from "./model";
import { csfPresetsShown } from "./presets";
import { DtmDialogBody } from "./view/DtmDialogBody";
import { DtmDialogFooter } from "./view/DtmDialogFooter";

function dialogDefaults(host: PluginHost): DtmDialogDefaults {
  return {
    presets: csfPresetsShown(host.units.metersToDisplayLength),
    cellSize: host.units.metersToDisplayLength(DTM_DEFAULT_CELL_SIZE_M),
    unitLabel: host.units.selectedLayerLabel(),
    outputDescription: host.tools.dtmOutputDescription(),
  };
}

function activateDtm(host: PluginHost): Cleanup {
  const program: Program<DtmModel, DtmMsg> = host.program<DtmModel, DtmMsg>(
    initialDtmModel(host.layers.selected(), host.layers.selectionIncludesPreview(), host.tools.isRunning()),
    (model, msg) => updateDtm(model, msg, effects),
    (error) => ({ type: "effectFailed", error }),
  );
  const opened: OpenedDialog = { handle: null };
  const views = {
    render: () => createElement(DtmDialogBody, { program }),
    footer: () => createElement(DtmDialogFooter, { program }),
  };
  const effects = createDtmEffects(host, views, opened);

  const ribbon = host.ribbon.add({
    group: "tool",
    label: "DTM",
    icon: Mountain,
    title: dtmButtonTitle(program.getModel()),
    enabled: canOpenDialog(program.getModel()),
    testId: "dtm-button",
    onClick: () => program.dispatch({ type: "ribbonClicked", defaults: dialogDefaults(host) }),
  });

  const unsubscribeFromProgram = program.subscribe(() => {
    ribbon.setEnabled(canOpenDialog(program.getModel()));
    ribbon.setTitle(dtmButtonTitle(program.getModel()));
  });
  const stopFollowingLayers = host.layers.onChange(() =>
    program.dispatch({
      type: "selectionChanged",
      selected: host.layers.selected(),
      selectionIncludesPreview: host.layers.selectionIncludesPreview(),
      unitLabel: host.units.selectedLayerLabel(),
    }),
  );
  const stopFollowingTools = host.tools.onChange(() => program.dispatch({ type: "toolRunningChanged", toolRunning: host.tools.isRunning() }));

  return () => {
    stopFollowingTools();
    stopFollowingLayers();
    unsubscribeFromProgram();
  };
}

export const dtmPlugin: PcvPlugin = {
  id: "pcv.dtm",
  name: "DTM",
  apiVersion: PLUGIN_API_VERSION,
  activate: activateDtm,
};
