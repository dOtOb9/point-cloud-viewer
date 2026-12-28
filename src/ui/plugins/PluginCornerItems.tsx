import type { PluginHostCore } from "../../core/plugin-host";
import type { CornerPlace } from "../../plugin-api";
import { PluginErrorBoundary } from "./PluginErrorBoundary";
import { RenderedByPlugin } from "./RenderedByPlugin";
import { usePluginHostState } from "./usePluginHost";

interface OpenPanels {
  layerPanelOpen: boolean;
  sectionPanelOpen: boolean;
}

const PLACE_CLASS: Record<CornerPlace, string> = {
  bottomLeft: "bottom-[7.25rem] left-3 z-[4] items-start md:bottom-[4.5rem] md:z-10",
  bottomRight: "right-3 top-[5.5rem] z-[4] items-end md:bottom-[4.5rem] md:top-auto md:z-10",
};
const RIGHT_ABOVE_SECTION_PANEL_CLASS = "right-3 top-[5.5rem] z-[4] items-end md:top-[6.5rem] md:z-10";

function placeClass(place: CornerPlace, { layerPanelOpen, sectionPanelOpen }: OpenPanels): string {
  const position = place === "bottomRight" && sectionPanelOpen ? RIGHT_ABOVE_SECTION_PANEL_CLASS : PLACE_CLASS[place];
  return layerPanelOpen ? `${position} max-md:hidden` : position;
}

const PLACES: readonly CornerPlace[] = ["bottomLeft", "bottomRight"];

export function PluginCornerItems({ host, ...open }: { host: PluginHostCore } & OpenPanels) {
  const { corners } = usePluginHostState(host);
  return (
    <>
      {PLACES.map((place) => (
        <div key={place} className={`pointer-events-none absolute flex flex-col gap-2 ${placeClass(place, open)}`}>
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
