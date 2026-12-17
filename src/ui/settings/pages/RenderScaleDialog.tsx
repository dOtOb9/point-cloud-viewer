import { setRenderScale, type DisplayContext } from "../../../app/display-settings";
import { useStore } from "../../../state/useStore";
import { SettingsPageDialog, type PageProps } from "../SettingsPageDialog";

const RENDER_SCALE_CHOICES = [0.25, 0.5, 0.75, 1.0] as const;

export function RenderScaleDialog({ display, ...page }: PageProps & { display: DisplayContext }) {
  const settings = useStore(display.settings);
  return (
    <SettingsPageDialog {...page} title="描画の解像度">
      <div className="flex gap-2">
        {RENDER_SCALE_CHOICES.map((scale) => (
          <button
            key={scale}
            type="button"
            onClick={() => setRenderScale(display, scale)}
            className={`rounded px-3 py-1.5 text-sm ${
              settings.renderScale === scale ? "bg-primary text-on-primary" : "border border-slate-300 dark:border-slate-600"
            }`}
          >
            {scale}
          </button>
        ))}
      </div>
      <p className="text-xs opacity-60">画面サイズに対する描画の細かさ。小さいほど軽く、大きいほど鮮明。</p>
    </SettingsPageDialog>
  );
}
