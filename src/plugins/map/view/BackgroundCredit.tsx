import type { Program } from "../../../plugin-api";
import { GSI_TILE_LIST_URL } from "../gsi-tiles";
import { isBackgroundShown, isPermissionAsked, noticeOf, type MapModel, type MapMsg } from "../model";
import { PermissionCard } from "./PermissionCard";
import { useMapModel } from "./useMapModel";

const BAR_CLASS = "flex items-center gap-3 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-slate-800 shadow";

export function BackgroundCredit({ program }: { program: Program<MapModel, MapMsg> }) {
  const model = useMapModel(program);
  const shown = isBackgroundShown(model);
  const notice = noticeOf(model);
  return (
    <div className="flex flex-col items-end gap-2">
      {notice !== null && (
        <div className={BAR_CLASS} role="status" title={model.requestError ?? undefined} data-testid="map-notice">
          <span>{notice}</span>
          {shown && (
            <button type="button" className="min-h-11 underline md:min-h-0" onClick={() => program.dispatch({ type: "retryClicked" })}>
              再試行
            </button>
          )}
        </div>
      )}
      {isPermissionAsked(model) && <PermissionCard program={program} />}
      {shown && (
        <div className={BAR_CLASS} data-testid="map-credit">
          <span>
            出典:{" "}
            <a href={GSI_TILE_LIST_URL} target="_blank" rel="noreferrer" className="underline">
              地理院タイル
            </a>
          </span>
        </div>
      )}
    </div>
  );
}
