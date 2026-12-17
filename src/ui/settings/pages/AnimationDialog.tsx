import { setAnimationEnabled, type DisplayContext } from "../../../app/display-settings";
import { useStore } from "../../../state/useStore";
import { SettingsPageDialog, type PageProps } from "../SettingsPageDialog";

export function AnimationDialog({ display, ...page }: PageProps & { display: DisplayContext }) {
  const settings = useStore(display.settings);
  return (
    <SettingsPageDialog {...page} title="アニメーション">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          data-testid="animation-toggle"
          checked={settings.animationEnabled}
          onChange={(e) => setAnimationEnabled(display, e.target.checked)}
        />
        アニメーションを使う
      </label>
      <p className="text-xs opacity-60">画面の動きをまとめて切り替える。OSで「動きを減らす」が有効なときは常に止まる。</p>
    </SettingsPageDialog>
  );
}
