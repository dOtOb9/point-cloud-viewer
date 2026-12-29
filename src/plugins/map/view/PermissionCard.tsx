import type { Program } from "../../../plugin-api";
import type { MapModel, MapMsg } from "../model";

export function PermissionCard({ program }: { program: Program<MapModel, MapMsg> }) {
  return (
    <section aria-label="地理院地図の確認" className="w-72 max-w-[80vw] rounded-xl bg-white/95 p-3 text-xs text-slate-800 shadow-lg" data-testid="map-permission">
      <p className="text-sm font-semibold">背景に地理院地図を表示しますか？</p>
      <p className="mt-1">国土地理院のサーバーから地図を読み込みます。見ている場所が国土地理院に伝わります。点群は送りません。</p>
      <div className="mt-2 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => program.dispatch({ type: "permissionAnswered", allowed: false })}
          className="min-h-11 rounded px-3 hover:bg-black/5"
          data-testid="map-permission-deny"
        >
          表示しない
        </button>
        <button
          type="button"
          onClick={() => program.dispatch({ type: "permissionAnswered", allowed: true })}
          className="min-h-11 rounded bg-primary px-3 text-on-primary"
          data-testid="map-permission-allow"
        >
          表示する
        </button>
      </div>
    </section>
  );
}
