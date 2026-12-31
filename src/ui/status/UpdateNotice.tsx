import type { UpdateCheckState } from "../../state/useUpdateCheck";
import { glassSurfaceClass } from "../common/glass";

const SECONDARY_BUTTON = "rounded px-3 py-1.5 text-sm hover:bg-black/5 dark:hover:bg-white/10";
const PRIMARY_BUTTON = "rounded bg-primary px-3 py-1.5 text-sm text-on-primary";

function runningLabel(percent: number | null): string {
  if (percent === null) return "ダウンロードしています…";
  return percent < 100 ? `ダウンロードしています… ${percent}%` : "インストールしています…";
}

export function UpdateNotice({ update, glassEnabled }: { update: UpdateCheckState; glassEnabled: boolean }) {
  if (update.status !== "available" || !update.latest) return null;
  const { install } = update;
  const offersReleasePage = !update.canInstallInApp || install.phase === "failed";

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
      <div
        className={`pointer-events-auto flex w-full max-w-md flex-col gap-2 rounded-xl p-4 shadow-xl ${glassSurfaceClass(glassEnabled)}`}
      >
        <p className="text-sm font-semibold">新しいバージョンがあります: {update.latest.tagName}</p>
        {install.phase === "running" ? (
          <p role="status" className="text-xs opacity-70">
            {runningLabel(install.percent)}
          </p>
        ) : (
          <>
            {install.phase === "failed" && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {install.message}
              </p>
            )}
            {update.canInstallInApp && (
              <p className="text-xs opacity-70">更新するとアプリがいったん閉じます。先に作業を保存してください。</p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={update.dismiss} className={SECONDARY_BUTTON}>
                後で
              </button>
              {offersReleasePage && (
                <button
                  type="button"
                  onClick={() => {
                    update.openRelease().catch((e: unknown) => console.error("openRelease failed", e));
                  }}
                  className={update.canInstallInApp ? SECONDARY_BUTTON : PRIMARY_BUTTON}
                >
                  リリースページを開く
                </button>
              )}
              {update.canInstallInApp && (
                <button type="button" onClick={() => void update.installLatest()} className={PRIMARY_BUTTON}>
                  {install.phase === "failed" ? "もう一度試す" : "更新する"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
