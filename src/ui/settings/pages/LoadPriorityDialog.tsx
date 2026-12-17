import { setCenterPriorityStrength, setMinCenterPriorityWeight, type DisplayContext } from "../../../app/display-settings";
import { useStore } from "../../../state/useStore";
import { SettingsPageDialog, type PageProps } from "../SettingsPageDialog";

export function LoadPriorityDialog({ display, ...page }: PageProps & { display: DisplayContext }) {
  const settings = useStore(display.settings);
  return (
    <SettingsPageDialog {...page} title="読み込み優先">
      <p className="text-xs opacity-70">画面の中央に近いデータを先に読み込む設定。変更はすぐ反映される。</p>
      <label className="flex flex-col gap-1 text-sm">
        <span className="flex justify-between">
          <span>中央優先の強さ</span>
          <span className="font-mono">{settings.centerPriorityStrength}</span>
        </span>
        <input
          type="range"
          min={0}
          max={16}
          step={0.5}
          value={settings.centerPriorityStrength}
          onChange={(e) => setCenterPriorityStrength(display, Number(e.target.value))}
          className="h-8 w-full accent-primary"
        />
        <span className="text-xs opacity-70">0〜16、既定4。大きいほど画面の端を後回しにする。0で無効。</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="flex justify-between">
          <span>重みの下限</span>
          <span className="font-mono">{settings.minCenterPriorityWeight.toFixed(2)}</span>
        </span>
        <input
          type="range"
          min={0}
          max={0.5}
          step={0.01}
          value={settings.minCenterPriorityWeight}
          onChange={(e) => setMinCenterPriorityWeight(display, Number(e.target.value))}
          className="h-8 w-full accent-primary"
        />
        <span className="text-xs opacity-70">0〜0.5、既定0.2。画面の端でも読み込まれなくならないよう、重みの最小値を決める。</span>
      </label>
    </SettingsPageDialog>
  );
}
