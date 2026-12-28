import type { PluginHostCore } from "../../core/plugin-host";
import type { CornerPlace } from "../../plugin-api";
import { PluginErrorBoundary } from "./PluginErrorBoundary";
import { RenderedByPlugin } from "./RenderedByPlugin";
import { usePluginHostState } from "./usePluginHost";

const PLACE_CLASS: Record<CornerPlace, string> = {
  bottomLeft: "bottom-[7.25rem] left-3 z-[4] items-start md:bottom-[4.5rem] md:z-10",
  bottomRight: "right-3 top-[5.5rem] z-[4] items-end md:bottom-[4.5rem] md:top-auto md:z-10",
};

const PLACES: readonly CornerPlace[] = ["bottomLeft", "bottomRight"];

export function PluginCornerItems({ host, layerPanelOpen }: { host: PluginHostCore; layerPanelOpen: boolean }) {
  const { corners } = usePluginHostState(host);
  return (
    <>
      {PLACES.map((place) => (
        <div key={place} className={`pointer-events-none absolute flex flex-col gap-2 ${PLACE_CLASS[place]} ${layerPanelOpen ? "max-md:hidden" : ""}`}>
          {corners
            .filter((entry) => entry.item.place === place)
            .map((entry) => (
              <PluginErrorBoundary key={entry.key} pluginId={entry.pluginId} onError={host.report}>
                <div className="pointer-events-auto empty:hidden">
                  <RenderedByPlugin render={entry.item.render} />
                </div>
              </PluginErrorBoundary>
            ))}
        </div>
      ))}
    </>
  );
}
