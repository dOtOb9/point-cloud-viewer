import type { BackgroundMode } from "../../../renderer/sky";
import { setBackgroundMode, setGridEnabled, type DisplayContext } from "../../../app/display-settings";
import { useStore } from "../../../state/useStore";
import { OptionRow } from "../../dialogs/OptionRow";
import { SettingsPageDialog, type PageProps } from "../SettingsPageDialog";

const BACKGROUND_MODE_LABELS: Record<BackgroundMode, string> = {
  "solid-dark": "単色(暗)",
  "solid-light": "単色(明)",
  sky: "空",
};

export function BackgroundDialog({ display, ...page }: PageProps & { display: DisplayContext }) {
  const settings = useStore(display.settings);
  return (
    <SettingsPageDialog {...page} title="背景とグリッド">
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-xs opacity-70">背景</legend>
        {(Object.keys(BACKGROUND_MODE_LABELS) as BackgroundMode[]).map((mode) => (
          <OptionRow key={mode}>
            <input
              type="radio"
              name="background-mode"
              value={mode}
              checked={settings.backgroundMode === mode}
              onChange={() => setBackgroundMode(display, mode)}
              className="h-5 w-5 accent-primary"
            />
            {BACKGROUND_MODE_LABELS[mode]}
          </OptionRow>
        ))}
      </fieldset>
      <OptionRow>
        <input
          type="checkbox"
          name="grid-enabled"
          checked={settings.gridEnabled}
          onChange={(e) => setGridEnabled(display, e.target.checked)}
          className="h-5 w-5 accent-primary"
        />
        グリッドを表示する
      </OptionRow>
    </SettingsPageDialog>
  );
}
