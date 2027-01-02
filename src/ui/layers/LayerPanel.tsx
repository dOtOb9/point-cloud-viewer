import type { CSSProperties } from "react";
import type { DisplayContext } from "../../app/display-settings";
import type { LayerContext } from "../../app/layer-operations";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import type { PreviewProgram } from "../../app/preview-layer-effects";
import { useLayerSelection } from "../../state/useLayerSelection";
import type { ViewerStatus } from "../../state/viewer-status";
import { useNarrowViewport } from "../../state/useNarrowViewport";
import { glassSurfaceClass } from "../common/glass";
import type { PluginHostCore } from "../../core/plugin-host";
import { PluginBackgrounds } from "../plugins/PluginBackgrounds";
import { LayerActions } from "./LayerActions";
import { LayerInfoSection } from "./LayerInfoSection";
import { LayerList } from "./LayerList";
import { LayerStatsDetails } from "./LayerStatsDetails";
import { useTransitionMount } from "../common/useTransitionMount";

const PANEL_EXIT_MS = 220;

interface Props {
  layers: LayerContext;
  preview: PreviewProgram;
  status: ViewerStatus;
  display: DisplayContext;
  toolContext: PointCloudToolsContext;
  isBrowser: boolean;
  open: boolean;
  onToggleOpen: () => void;
  glassEnabled: boolean;
  pluginHost: PluginHostCore;
}

export function LayerPanel({ layers, preview, status, display, toolContext, isBrowser, open, onToggleOpen, glassEnabled, pluginHost }: Props) {
  const narrow = useNarrowViewport();
  const { selectedLayer, layers: openLayers } = useLayerSelection(layers);
  const tree = (
    <div className="flex flex-col gap-1">
      <h3 className="border-l-[3px] border-tertiary pl-2 text-xs font-semibold uppercase tracking-wide opacity-70">レイヤー</h3>
      <LayerList layers={layers} preview={preview} status={status} />
    </div>
  );

  const { mounted, shown } = useTransitionMount(open, PANEL_EXIT_MS);
  const slide: CSSProperties = {
    transitionProperty: "transform, opacity",
    transitionDuration: "var(--motion-panel)",
    transitionTimingFunction: shown ? "var(--motion-ease-out)" : "var(--motion-ease-in)",
  };
  const panelBody = (
    <section
      style={{ ...slide, transform: shown ? "translateX(0)" : "translateX(-110%)", opacity: shown ? 1 : 0 }}
      className={`pointer-events-auto flex w-72 max-w-[38vw] flex-col gap-4 overflow-y-auto rounded-2xl p-4 text-sm shadow-lg ${glassSurfaceClass(glassEnabled)} ${narrow ? "!w-full !max-w-none !rounded-none !pb-20" : ""}`}
    >
      {tree}
      <div className="flex flex-col gap-1">
        <h3 className="border-l-[3px] border-tertiary pl-2 text-xs font-semibold uppercase tracking-wide opacity-70">レイヤー情報</h3>
        <LayerInfoSection layers={layers} status={status} toolContext={toolContext} isBrowser={isBrowser} />
      </div>
      <LayerActions layers={layers} preview={preview} pluginHost={pluginHost} />
      {openLayers.length > 0 && (
        <div className="flex flex-col gap-2 empty:hidden">
          <h3 className="border-l-[3px] border-tertiary pl-2 text-xs font-semibold uppercase tracking-wide opacity-70">背景</h3>
          <PluginBackgrounds host={pluginHost} />
        </div>
      )}
      <LayerStatsDetails display={display} nodeCount={selectedLayer?.nodeCount ?? 0} />
    </section>
  );

  if (narrow) {
    return (
      <>
        {mounted && (
          <button
            type="button"
            aria-label="レイヤーパネルを閉じる"
            data-closes-covering-panel={open || undefined}
            onClick={onToggleOpen}
            style={{ ...slide, transitionProperty: "opacity", opacity: shown ? 1 : 0 }}
            className={`fixed inset-0 z-10 bg-black/30 ${shown ? "" : "pointer-events-none"}`}
          />
        )}
        <div className="pointer-events-none fixed bottom-11 left-0 top-[4.5rem] z-10 flex max-w-[88vw] items-stretch">
          {mounted && panelBody}
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label={open ? "レイヤーパネルを畳む" : "レイヤーパネルを開く"}
          title={open ? "レイヤーパネルを畳む" : "レイヤーパネルを開く"}
          className={`pointer-events-auto fixed bottom-16 left-3 z-10 flex h-11 w-11 items-center justify-center rounded-full text-xs shadow-lg ${glassSurfaceClass(glassEnabled)}`}
        >
          {open ? "◀" : "▶"}
        </button>
      </>
    );
  }

  return (
    <div className="pointer-events-none absolute bottom-[10.75rem] left-3 top-28 z-10">
      {mounted && <div className="absolute left-0 top-0 flex max-h-full">{panelBody}</div>}

      <button
        type="button"
        onClick={onToggleOpen}
        aria-label={open ? "レイヤーパネルを畳む" : "レイヤーパネルを開く"}
        title={open ? "レイヤーパネルを畳む" : "レイヤーパネルを開く"}
        style={{ ...slide, transitionProperty: "transform", transform: shown ? "translateX(18.5rem)" : "translateX(0)" }}
        className={`pointer-events-auto absolute left-0 top-0 rounded-full px-2 py-2 text-xs shadow-lg ${glassSurfaceClass(glassEnabled)}`}
      >
        {open ? "◀" : "▶"}
      </button>
    </div>
  );
}
