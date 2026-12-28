import { isEnabled, type PluginHostCore } from "../../core/plugin-host";
import { usePluginHostState } from "./usePluginHost";

export function PluginFixedLayers({ host }: { host: PluginHostCore }) {
  const { fixedLayers } = usePluginHostState(host);
  if (fixedLayers.length === 0) return null;
  return (
    <ul aria-label="背景" className="flex flex-col gap-1 border-t border-black/10 pt-1 dark:border-white/15">
      {fixedLayers.map((entry) => {
        const { name, visible, disabledReason } = entry.item;
        const enabled = isEnabled(entry.item);
        return (
          <li key={entry.key} data-testid="fixed-layer-row" className="flex min-h-11 items-center gap-2 border-l-[3px] border-l-transparent px-2 py-1.5 text-xs">
            <input
              type="checkbox"
              aria-label={`${name}を表示`}
              title={enabled ? "表示・非表示" : disabledReason}
              checked={visible}
              disabled={!enabled}
              onChange={(e) => host.changeFixedLayerVisible(entry, e.target.checked)}
              className="h-5 w-5 shrink-0 accent-primary"
            />
            <span className={`min-w-0 flex-1 ${visible ? "" : "opacity-50"}`}>
              {name}
              {!enabled && disabledReason && <span className="block text-[10px]">{disabledReason}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
