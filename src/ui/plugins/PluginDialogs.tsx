import type { PluginHostCore } from "../../core/plugin-host";
import type { DialogSpec, DialogWidth } from "../../plugin-api";
import { Dialog } from "../dialogs/Dialog";
import { DIALOG_TERTIARY_BUTTON_CLASS } from "../dialogs/dialog-styles";
import { PluginErrorBoundary } from "./PluginErrorBoundary";
import { RenderedByPlugin } from "./RenderedByPlugin";
import { usePluginHostState } from "./usePluginHost";

const DIALOG_WIDTH_CLASS: Record<DialogWidth, string> = {
  normal: "max-w-lg",
  narrow: "max-w-xs",
};

function footerOf({ footer, closeButtonLabel }: DialogSpec, close: () => void) {
  if (footer === undefined && closeButtonLabel === undefined) return undefined;
  return (
    <>
      {footer && <RenderedByPlugin render={footer} />}
      {closeButtonLabel !== undefined && (
        <button type="button" onClick={close} className={DIALOG_TERTIARY_BUTTON_CLASS}>
          {closeButtonLabel}
        </button>
      )}
    </>
  );
}

export function PluginDialogs({ host }: { host: PluginHostCore }) {
  const { dialogs } = usePluginHostState(host);
  return (
    <>
      {dialogs.map((entry) => {
        const close = () => host.closeDialog(entry.key);
        return (
          <PluginErrorBoundary
            key={entry.key}
            pluginId={entry.pluginId}
            onError={(pluginId, error) => {
              host.report(pluginId, error);
              close();
            }}
          >
            <Dialog
              open
              title={entry.item.title}
              placement={entry.item.placement}
              widthClass={DIALOG_WIDTH_CLASS[entry.item.width ?? "normal"]}
              onClose={close}
              footer={footerOf(entry.item, close)}
            >
              <RenderedByPlugin render={entry.item.render} />
            </Dialog>
          </PluginErrorBoundary>
        );
      })}
    </>
  );
}
