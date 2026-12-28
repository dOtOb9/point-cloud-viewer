import { useSyncExternalStore } from "react";
import type { Program } from "../../../plugin-api";
import type { MapModel, MapMsg } from "../model";

export function useMapModel(program: Program<MapModel, MapMsg>): MapModel {
  return useSyncExternalStore(program.subscribe, program.getModel);
}
