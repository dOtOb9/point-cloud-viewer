import type { Dispatch, PluginHost } from "../../plugin-api";
import { fetchStandardMap } from "./gsi-tiles";
import type { MapEffects, MapMsg } from "./model";
import { createTileLoading, followView, hideTiles, retryNow, type TileLoading } from "./tile-loading";

const FOLLOW_VIEW_INTERVAL_MS = 200;

export const PERMISSION_SETTING = "gsi-permission";
export const VISIBLE_SETTING = "gsi-visible";

interface Background {
  loading: TileLoading;
  timer: ReturnType<typeof setInterval>;
}

export interface RunningBackground {
  current: Background | null;
}

function startBackground(
  host: PluginHost,
  running: RunningBackground,
  isRequestAllowed: () => boolean,
  dispatch: Dispatch<MapMsg>,
): void {
  stopBackground(host, running);
  const loading = createTileLoading({
    map: host.map,
    fetchTile: fetchStandardMap,
    isRequestAllowed,
    now: () => performance.now(),
    onCoverage: (coverage) => dispatch({ type: "coverageChanged", coverage }),
    onRequestEnd: (error) => dispatch({ type: "requestEnded", error }),
  });

  let failureReported = false;
  
  const follow = () => {
    followView(loading).catch((error: unknown) => {
      if (!failureReported) host.errors.report("地図", error);
      failureReported = true;
    });
  };
  
  const timer = setInterval(follow, FOLLOW_VIEW_INTERVAL_MS);
  running.current = { loading, timer };
  
  follow();
}

function stopBackground(host: PluginHost, running: RunningBackground): void {
  if (!running.current) return;
  clearInterval(running.current.timer);
  running.current.loading.stopped = true;
  running.current = null;
  host.map.clearTiles();
}

export function createMapEffects(
  host: PluginHost, 
  running: RunningBackground, 
  isRequestAllowed: () => boolean
): MapEffects {
  return {
    openMap: () => host.map.open(),
    closeMap: () => host.map.close(),
    startBackground: (dispatch) => startBackground(host, running, isRequestAllowed, dispatch),
    stopBackground: () => stopBackground(host, running),
    clearTiles: () => {
      if (running.current) hideTiles(running.current.loading);
    },
    retry: () => {
      if (running.current) retryNow(running.current.loading);
    },
    savePermission: (chosen) => () => host.settings.write(PERMISSION_SETTING, chosen),
    saveVisible: (visible) => () => host.settings.write(VISIBLE_SETTING, String(visible)),
  };
}
