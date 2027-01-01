import type { DialogHandle, DialogSpec, PluginHost } from "../../plugin-api";
import type { DtmEffects } from "./model";

export interface OpenedDialog {
  handle: DialogHandle | null;
}

export function createDtmEffects(host: PluginHost, views: Pick<DialogSpec, "render" | "footer">, opened: OpenedDialog): DtmEffects {
  return {
    openDialog: (dispatch) => {
      opened.handle = host.dialogs.open({ title: "DTM", ...views, onClose: () => dispatch({ type: "dialogClosed" }) });
    },
    closeDialog: () => opened.handle?.close(),
    makeDtm: (layerId, values) => () => {
      opened.handle?.close();
      host.tools.start({ kind: "dtm", layerId, ...values });
    },
  };
}
