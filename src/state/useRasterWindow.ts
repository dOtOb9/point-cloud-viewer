import { useState } from "react";
import type { RasterContext } from "../app/raster-window";
import type { PointCloudToolsContext } from "../app/point-cloud-tools";
import { createStore } from "../app/store";
import { CLOSED_RASTER_WINDOW, type RasterWindowState } from "./raster-window";
import { getDisplayUnit } from "./useDisplayUnit";
import { useStore } from "./useStore";

export interface RasterWindow {
  state: RasterWindowState;
  context: RasterContext;
}

export function useRasterWindow(tools: PointCloudToolsContext): RasterWindow {
  const [store] = useState(() => createStore<RasterWindowState>(CLOSED_RASTER_WINDOW));
  const [context] = useState<RasterContext>(() => ({ tools, getState: store.get, setState: store.set, getDisplayUnit }));
  const state = useStore(store);
  return { state, context };
}
