import type { Program } from "../../../plugin-api";
import type { MapModel, MapMsg } from "../model";
import { useMapModel } from "./useMapModel";
import { Sketch2d, Sketch3d } from "./ViewSketch";

export function MapModeButton({ program }: { program: Program<MapModel, MapMsg> }) {
  const { open, pointCloud } = useMapModel(program);
  const usable = pointCloud || open;
  const name = open ? "3D" : "2D";
  return (
    <button
      type="button"
      onClick={() => program.dispatch({ type: "buttonClicked" })}
      disabled={!usable}
      aria-label={name}
      title={usable ? name : "点群を開くと、真上からの 2D に切り替えられます"}
      data-testid="map-mode-button"
      className="block h-14 w-14 overflow-hidden rounded-xl border-2 border-white bg-slate-700 shadow-lg transition-transform enabled:hover:scale-105 disabled:cursor-not-allowed disabled:opacity-60 disabled:grayscale md:h-[5.5rem] md:w-36"
    >
      {open ? <Sketch3d /> : <Sketch2d />}
    </button>
  );
}
