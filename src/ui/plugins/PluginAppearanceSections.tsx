import type { PluginHostCore } from "../../core/plugin-host";
import { PluginErrorBoundary } from "./PluginErrorBoundary";
import { RenderedByPlugin } from "./RenderedByPlugin";
import { usePluginHostState } from "./usePluginHost";

export function PluginAppearanceSections({ host }: { host: PluginHostCore }) {
  const { appearanceSections } = usePluginHostState(host);
  return (
    <>
      {appearanceSections.map((entry) => (
        <PluginErrorBoundary key={entry.key} pluginId={entry.pluginId} onError={host.report}>
          <RenderedByPlugin render={entry.item.render} />
        </PluginErrorBoundary>
      ))}
    </>
  );
}
