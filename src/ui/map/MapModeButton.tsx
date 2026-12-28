import { isMapMode, toggleMapMode, type ViewContext } from "../../app/view";
import { useNarrowViewport } from "../../state/useNarrowViewport";
import { useStore } from "../../state/useStore";
import { MapSketch } from "./MapSketch";

const NARROW_PLACE = "bottom-[7.25rem] z-[4] h-14 w-14";
const WIDE_PLACE = "bottom-[4.5rem] z-10 h-[4.5rem] w-[4.5rem]";

export function MapModeButton({ view, layerPanelOpen }: { view: ViewContext; layerPanelOpen: boolean }) {
  const narrow = useNarrowViewport();
  const map = useStore(view.map);
  const hasPointCloud = useStore(view.pointCloud);
  if (narrow && layerPanelOpen) return null;

  const mapShown = isMapMode(map);
  const usable = hasPointCloud || mapShown;
  const name = mapShown ? "3D" : "地図";
  const picture = mapShown ? map.thumbnail3d : map.thumbnailMap;
  return (
    <button
      type="button"
      onClick={() => toggleMapMode(view)}
      disabled={!usable}
      aria-label={name}
      title={usable ? name : "点群を開くと、地図を表示できます"}
      data-testid="map-mode-button"
      className={`pointer-events-auto absolute left-3 overflow-hidden rounded-xl border-2 border-white bg-slate-700 shadow-lg transition-transform enabled:hover:scale-105 disabled:cursor-not-allowed disabled:opacity-60 disabled:grayscale ${narrow ? NARROW_PLACE : WIDE_PLACE}`}
    >
      {picture !== null ? <img src={picture} alt="" draggable={false} className="h-full w-full object-cover" /> : !mapShown && <MapSketch />}
    </button>
  );
}
