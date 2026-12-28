import type { DialogHandle, Dispatch, PluginHost, ViewNode } from "../../plugin-api";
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

export function createMapEffects(host: PluginHost, mayRequest: () => boolean, renderPermission: () => ViewNode): MapEffects {
  let background: Background | null = null;
  let dialog: DialogHandle | null = null;

  function startBackground(dispatch: Dispatch<MapMsg>): void {
    stopBackground();
    const loading = createTileLoading({
      map: host.map,
      fetchTile: fetchStandardMap,
      mayRequest,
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
    background = { loading, timer };
    follow();
  }

  function stopBackground(): void {
    if (!background) return;
    clearInterval(background.timer);
    background.loading.stopped = true;
    background = null;
    host.map.clearTiles();
  }

  return {
    openMap: () => host.map.open(),
    closeMap: () => host.map.close(),
    startBackground,
    stopBackground,
    clearTiles: () => {
      if (background) hideTiles(background.loading);
    },
    retry: () => {
      if (background) retryNow(background.loading);
    },
    askPermission: (dispatch) => {
      dialog = host.dialogs.open({
        title: "背景に地理院地図を表示しますか？",
        width: "normal",
        render: renderPermission,
        onClose: () => dispatch({ type: "permissionDialogClosed" }),
      });
    },
    closePermissionDialog: () => {
      dialog?.close();
      dialog = null;
    },
    savePermission: (chosen) => () => host.settings.write(PERMISSION_SETTING, chosen),
    saveVisible: (visible) => () => host.settings.write(VISIBLE_SETTING, String(visible)),
  };
}
