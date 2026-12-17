import { setEdlEnabled, type DisplayContext } from "../../../app/display-settings";
import { useStore } from "../../../state/useStore";
import { OptionRow } from "../../dialogs/OptionRow";
import { SettingsPageDialog, type PageProps } from "../SettingsPageDialog";

export function EdlDialog({ display, ...page }: PageProps & { display: DisplayContext }) {
  const settings = useStore(display.settings);
  return (
    <SettingsPageDialog {...page} title="陰影（EDL）">
      <p className="text-xs opacity-70">EDL は、奥行きの差を陰影にして点群の凹凸を強調する処理。画面全体にかかる。</p>
      <OptionRow>
        <input type="checkbox" name="edl-enabled" checked={settings.edlEnabled} onChange={(e) => setEdlEnabled(display, e.target.checked)} className="h-5 w-5 accent-primary" />
        EDLを使う
      </OptionRow>
    </SettingsPageDialog>
  );
}
