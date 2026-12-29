import type { Dispatch, PluginHost } from "../../plugin-api";
import { fetchStandardMap } from "./gsi-tiles";
import type { MapEffects, MapMsg } from "./model";
import { createTileLoading, followView, hideTiles, retryNow, type TileLoading } from "./tile-loading";

const FOLLOW_VIEW_INTERVAL_MS = 200;

export const PERMISSION_SETTING = "gsi-permission";
export const VISIBLE_SETTING = "gsi-visible";

interface Background {
  readonly loading: TileLoading;
  readonly timer: ReturnType<typeof setInterval>;
}

export interface RunningBackground {
  current: Background | null;
}

function startBackground(
  host: PluginHost,
  isRequestAllowed: () => boolean,
  dispatch: Dispatch<MapMsg>,
): Background {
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
  follow();

  return { loading, timer };
}

function stopBackground(host: PluginHost, background: Background): void {
  clearInterval(background.timer);
  background.loading.stopped = true;
  host.map.clearTiles();
}

export function createMapEffects(
  host: PluginHost, 
  running: RunningBackground, 
  isRequestAllowed: () => boolean
): MapEffects {
  function stopRunning(): void {
    if (!running.current) return;
    stopBackground(host, running.current);
    running.current = null;
  }

  return {
    openMap: () => host.map.open(),
    closeMap: () => host.map.close(),
    startBackground: (dispatch) => {
      stopRunning();
      running.current = startBackground(host, isRequestAllowed, dispatch);
    },
    stopBackground: stopRunning,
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
