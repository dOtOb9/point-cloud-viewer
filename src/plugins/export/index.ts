import { Download } from "lucide-react";
import { PLUGIN_API_VERSION, type Cleanup, type PcvPlugin, type PluginHost, type Program } from "../../plugin-api";
import { createExportEffects } from "./effects";
import { EXPORT_BUTTON_TITLE, exportDisabledTitle } from "./labels";
import { exportableLayer, initialExportModel, updateExport, type ExportModel, type ExportMsg } from "./model";

function activateExport(host: PluginHost): Cleanup {
  const effects = createExportEffects(host);
  const program: Program<ExportModel, ExportMsg> = host.program<ExportModel, ExportMsg>(
    initialExportModel(host.layers.exportSupported(), host.layers.selected()),
    (model, msg) => updateExport(model, msg, effects),
    (error) => ({ type: "effectFailed", error }),
  );

  const ribbon = host.ribbon.add({
    group: "file",
    label: "書き出す",
    icon: Download,
    title: EXPORT_BUTTON_TITLE,
    disabledTitle: exportDisabledTitle(program.getModel().supported),
    enabled: exportableLayer(program.getModel()) !== null,
    testId: "export-button",
    onClick: () => program.dispatch({ type: "ribbonClicked" }),
  });

  const unsubscribeFromProgram = program.subscribe(() => ribbon.setEnabled(exportableLayer(program.getModel()) !== null));
  const stopFollowingLayers = host.layers.onChange(() => program.dispatch({ type: "selectionChanged", selected: host.layers.selected() }));

  return () => {
    stopFollowingLayers();
    unsubscribeFromProgram();
  };
}

export const exportPlugin: PcvPlugin = {
  id: "pcv.export",
  name: "書き出し",
  apiVersion: PLUGIN_API_VERSION,
  activate: activateExport,
};
