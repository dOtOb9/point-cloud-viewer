import { isEnabled, type PluginHostCore, type Registered } from "../../core/plugin-host";
import type { Background } from "../../plugin-api";
import { PluginErrorBoundary } from "./PluginErrorBoundary";
import { RenderedByPlugin } from "./RenderedByPlugin";
import { usePluginHostState } from "./usePluginHost";

function SwitchMark({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${on ? "bg-primary" : "bg-slate-400"}`}>
      <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : ""}`} />
    </span>
  );
}

function BackgroundButton({ entry, onVisibleChange }: { entry: Registered<Background>; onVisibleChange: (visible: boolean) => void }) {
  const { name, visible, note, picture } = entry.item;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={visible}
      aria-label={`${name}を表示`}
      disabled={!isEnabled(entry.item)}
      onClick={() => onVisibleChange(!visible)}
      data-testid="background-button"
      className="block w-full overflow-hidden rounded-xl border border-black/15 bg-white text-left text-xs text-slate-800 shadow enabled:cursor-pointer disabled:cursor-not-allowed"
    >
      <span className={`block h-12 overflow-hidden transition ${visible ? "" : "opacity-40 grayscale"}`}>
        <RenderedByPlugin render={picture} />
      </span>
      <span className="flex min-h-11 items-center gap-2 px-3 py-1.5">
        <span className="min-w-0 flex-1">
          <span className="font-semibold">{name}</span>
          {note && <span className="block text-[11px] text-slate-600">{note}</span>}
        </span>
        <SwitchMark on={visible} />
      </span>
    </button>
  );
}

export function PluginBackgrounds({ host }: { host: PluginHostCore }) {
  const { backgrounds } = usePluginHostState(host);
  return (
    <>
      {backgrounds.map((entry) => (
        <PluginErrorBoundary key={entry.key} pluginId={entry.pluginId} onError={host.report}>
          <BackgroundButton entry={entry} onVisibleChange={(visible) => host.changeBackgroundVisible(entry, visible)} />
        </PluginErrorBoundary>
      ))}
    </>
  );
}
