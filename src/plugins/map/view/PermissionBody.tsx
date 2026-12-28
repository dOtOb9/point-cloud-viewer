import type { Program } from "../../../plugin-api";
import type { MapModel, MapMsg } from "../model";

export function PermissionBody({ program }: { program: Program<MapModel, MapMsg> }) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <p>国土地理院のサーバーから地図を読み込みます。見ている場所が国土地理院に伝わります。点群は送りません。</p>
      <p>表示しなくても、地図モードと計測は使えます。あとからレイヤー欄の「地理院地図」で変えられます。</p>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => program.dispatch({ type: "permissionAnswered", allowed: false })}
          className="min-h-11 rounded px-4 hover:bg-black/5 dark:hover:bg-white/10"
          data-testid="map-permission-deny"
        >
          表示しない
        </button>
        <button
          type="button"
          onClick={() => program.dispatch({ type: "permissionAnswered", allowed: true })}
          className="min-h-11 rounded bg-primary px-4 text-on-primary"
          data-testid="map-permission-allow"
        >
          表示する
        </button>
      </div>
    </div>
  );
}
