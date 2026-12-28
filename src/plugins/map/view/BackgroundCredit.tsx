import type { Program } from "../../../plugin-api";
import { GSI_TILE_LIST_URL } from "../gsi-tiles";
import { noticeOf, type MapModel, type MapMsg } from "../model";
import { useMapModel } from "./useMapModel";

const BAR_CLASS = "flex items-center gap-3 rounded-lg bg-white/90 px-3 text-xs md:py-1.5 text-slate-800 shadow";
const BAR_BUTTON_CLASS = "min-h-11 underline md:min-h-0";

export function BackgroundCredit({ program }: { program: Program<MapModel, MapMsg> }) {
  const model = useMapModel(program);
  if (!model.open || model.coverage === "unknown") return null;
  const notice = noticeOf(model);
  const shown = model.coverage === "ok" && model.permission === "allowed";
  return (
    <div className="flex flex-col items-end gap-2">
      {notice !== null && (
        <div className={`${BAR_CLASS} py-1.5`} role="status" title={model.requestError ?? undefined} data-testid="map-notice">
          <span>{notice}</span>
          {shown && (
            <button type="button" className={BAR_BUTTON_CLASS} onClick={() => program.dispatch({ type: "retryClicked" })}>
              再試行
            </button>
          )}
        </div>
      )}
      {model.coverage === "ok" && (
        <div className={BAR_CLASS} data-testid="map-credit">
          {shown ? (
            <>
              <span>
                出典:{" "}
                <a href={GSI_TILE_LIST_URL} target="_blank" rel="noreferrer" className="underline">
                  地理院タイル
                </a>
              </span>
              <button type="button" className={BAR_BUTTON_CLASS} onClick={() => program.dispatch({ type: "hideBackgroundClicked" })}>
                地図を消す
              </button>
            </>
          ) : (
            <button type="button" className={BAR_BUTTON_CLASS} onClick={() => program.dispatch({ type: "showBackgroundClicked" })}>
              地理院地図を表示
            </button>
          )}
        </div>
      )}
    </div>
  );
}
