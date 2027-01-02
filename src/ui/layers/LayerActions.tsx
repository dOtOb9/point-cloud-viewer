import { Crosshair, Eye, Palette, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { portalOutsideLayerPanel } from "../common/portal-target";
import { isMeasureLayer } from "../../state/layers";
import { focusLayer, type LayerContext } from "../../app/layer-operations";
import { removeLayerOrPreview, type PreviewProgram } from "../../app/preview-layer-effects";
import { useLayerSelection } from "../../state/useLayerSelection";
import { shouldDeleteLayerOnKey } from "./layer-delete-key";
import { ToolbarButton } from "../toolbar/ToolbarButton";
import { AppearanceDialog } from "../dialogs/AppearanceDialog";
import type { PluginHostCore } from "../../core/plugin-host";
import { hasPointCloudLayer } from "../../app/view";
import { PluginAppearanceSections } from "../plugins/PluginAppearanceSections";
import { ColorModeDialog } from "../dialogs/ColorModeDialog";

export function LayerActions({ layers, preview, pluginHost }: { layers: LayerContext; preview: PreviewProgram; pluginHost: PluginHostCore }) {
  const [dialog, setDialog] = useState<"color" | "appearance" | null>(null);
  const { selectedLayer: layer, layers: openLayers } = useLayerSelection(layers);
  const hasLayer = layer !== null;
  const pointCloudSelected = layer !== null && !isMeasureLayer(layer);
  const pointCloudExists = hasPointCloudLayer(openLayers);
  const selectedId = layer?.id ?? null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (selectedId === null) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!shouldDeleteLayerOnKey({ key: e.key, target, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey }, true)) return;
      e.preventDefault();
      removeLayerOrPreview(preview, layers, selectedId);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedId, preview, layers]);

  const close = () => setDialog(null);
  return (
    <>
      <div className="flex flex-nowrap items-center gap-1 pl-[11px]" data-testid="layer-actions">
        <ToolbarButton icon={Palette} label="着色" title="選んだレイヤーの色の付け方" disabled={!pointCloudSelected} onClick={() => setDialog("color")} />
        <ToolbarButton icon={Eye} label="見た目" title="見た目と視点（F: 全体 / 1: 上 / 2: 正面 / 3: 右 / 4: 等角 / 5: 透視・平行の切り替え / 6: 背面 / 7: 左）" disabled={!pointCloudExists} testId="appearance-button" onClick={() => setDialog("appearance")} />
        <ToolbarButton
          icon={Crosshair}
          label="移動"
          title="選んだレイヤーへカメラを移す"
          disabled={!hasLayer}
          onClick={() => selectedId !== null && focusLayer(layers, selectedId)}
        />
        <ToolbarButton
          icon={Trash2}
          label="削除"
          title="選んだレイヤーを削除（Delete キー）"
          disabled={!hasLayer}
          onClick={() => selectedId !== null && removeLayerOrPreview(preview, layers, selectedId)}
        />
      </div>
      {createPortal(
        <>
          <ColorModeDialog layers={layers} open={dialog === "color"} onClose={close} />
          <AppearanceDialog layers={layers} open={dialog === "appearance"} onClose={close}>
            <PluginAppearanceSections host={pluginHost} />
          </AppearanceDialog>
        </>,
        portalOutsideLayerPanel(),
      )}
    </>
  );
}
