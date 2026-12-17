import type { DisplayContext } from "../../app/display-settings";
import type { LayerContext } from "../../app/layer-operations";
import type { ToolProgressState } from "../../app/point-cloud-tools";
import type { ErrorLog } from "../../state/useErrorLog";
import type { FileOpen } from "../../state/useFileOpen";
import { useLayerSelection } from "../../state/useLayerSelection";
import type { ViewerStatus } from "../../state/viewer-status";
import { useStore } from "../../state/useStore";
import { formatCrsShort } from "../common/crs-format";
import { glassSurfaceClass } from "../common/glass";
import type { PluginHostCore } from "../../core/plugin-host";
import { PluginStatusItems } from "../plugins/PluginStatusItems";

export function StatusBar({
  status,
  fileOpen: { conversionProgress },
  layers,
  display,
  toolProgress: tool,
  errorHistory,
  glassEnabled,
  onOpenErrorLog,
  onOpenConversion,
  toolDialogCollapsed,
  onOpenToolProgress,
  pluginHost,
}: {
  status: ViewerStatus;
  fileOpen: FileOpen;
  layers: LayerContext;
  display: DisplayContext;
  toolProgress: ToolProgressState | null;
  errorHistory: ErrorLog["errorHistory"];
  glassEnabled: boolean;
  onOpenErrorLog: () => void;
  onOpenConversion: () => void;
  toolDialogCollapsed: boolean;
  onOpenToolProgress: () => void;
  pluginHost: PluginHostCore;
}) {
  const { selectedLayer } = useLayerSelection(layers);
  const stats = useStore(display.stats);
  const { pointBudget } = useStore(display.settings);

  let loadProgressLabel: string;
  if (status.kind === "converting" && conversionProgress?.phase === "reading") {
    const pct = (conversionProgress.pointsRead / Math.max(1, conversionProgress.totalPoints)) * 100;
    loadProgressLabel = `変換中 ${pct.toFixed(0)}%`;
  } else if (status.kind === "converting") {
    loadProgressLabel = "変換中…";
  } else if (stats && (stats.loadingNodes > 0 || stats.queuedNodes > 0)) {
    loadProgressLabel = `読込中 ${stats.loadingNodes} / 待機 ${stats.queuedNodes}`;
  } else {
    loadProgressLabel = "待機なし";
  }

  const toolLabel =
    tool && tool.totalPoints > 0 ? `ツール実行中 ${Math.min(100, (tool.pointsRead / tool.totalPoints) * 100).toFixed(0)}%` : "ツール実行中…";

  return (
    <div
      className={`pointer-events-auto absolute inset-x-0 bottom-0 z-20 flex min-h-11 items-center gap-3 overflow-hidden px-3 py-1.5 text-xs shadow-lg md:gap-4 ${glassSurfaceClass(glassEnabled)}`}
    >
      <span className="whitespace-nowrap">
        <span className="hidden md:inline">表示点数: </span>
        <span className="md:hidden">点 </span>
        {stats ? stats.drawnPoints.toLocaleString() : "―"} / <span className="hidden md:inline">予算: </span>
        {pointBudget.toLocaleString()}
      </span>
      {stats?.idleBoosting ? (
        <span className="whitespace-nowrap" data-testid="idle-boost">
          最大まで読み込み中
        </span>
      ) : null}
      <span className="whitespace-nowrap">fps:{stats ? stats.fps.toFixed(0) : "―"}</span>
      <PluginStatusItems host={pluginHost} />
      <span className="hidden whitespace-nowrap md:inline">CRS: {selectedLayer ? formatCrsShort(selectedLayer.info.crs) : "―"}</span>
      {status.kind === "converting" ? (
        <button type="button" onClick={onOpenConversion} className="min-h-8 min-w-0 truncate rounded bg-secondary px-2 text-on-secondary">
          {loadProgressLabel}
        </button>
      ) : (
        <span className="min-w-0 truncate">{loadProgressLabel}</span>
      )}
      {tool && toolDialogCollapsed ? (
        <button type="button" onClick={onOpenToolProgress} className="min-h-8 min-w-0 truncate rounded bg-secondary px-2 text-on-secondary" data-testid="tool-progress-chip">
          {toolLabel}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onOpenErrorLog}
        key={errorHistory.length}
        className={`ml-auto min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded px-2 py-0.5 ${errorHistory.length > 0 ? "pcv-pulse-once bg-error text-on-error" : "hover:bg-black/5 dark:hover:bg-white/10"}`}
      >
        ログ{errorHistory.length > 0 ? `（${errorHistory.length}）` : ""}
      </button>
    </div>
  );
}
