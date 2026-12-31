import { useEffect, useRef, useState } from "react";
import { focusLayer, selectLayer, selectLayerRange, setLayerVisible, toggleLayerSelection, type LayerContext } from "../../app/layer-operations";
import { removeLayerOrPreview, type PreviewProgram } from "../../app/preview-layer-effects";
import { useLayerSelection } from "../../state/useLayerSelection";
import { isFileOpenBusy, type ViewerStatus } from "../../state/viewer-status";
import { isProvisionalLayer } from "../../state/layers";
import { LayerContextMenu, type MenuState } from "./LayerContextMenu";

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_TOLERANCE = 8;

interface Props {
  layers: LayerContext;
  preview: PreviewProgram;
  status: ViewerStatus;
}

export function LayerList({ layers, preview, status }: Props) {
  const selection = useLayerSelection(layers);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const pressRef = useRef<{ timer: number; x: number; y: number } | null>(null);

  const cancelPress = () => {
    if (pressRef.current) {
      window.clearTimeout(pressRef.current.timer);
      pressRef.current = null;
    }
  };
  useEffect(() => cancelPress, []);

  const loading = isFileOpenBusy(status);

  if (selection.layers.length === 0 && !loading) {
    return <p className="px-2 py-1.5 text-xs opacity-60">開いているファイルはありません</p>;
  }

  return (
    <>
      <ul className="flex flex-col gap-1">
        {selection.layers.map((layer) => {
          const selected = layer.id === selection.selectedLayerId;
          const alsoSelected = !selected && selection.selectedLayerIds.includes(layer.id);
          return (
            <li
              key={layer.id}
              aria-selected={selected || alsoSelected}
              data-testid="layer-row"
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey) toggleLayerSelection(layers, layer.id);
                else if (e.shiftKey) selectLayerRange(layers, layer.id);
                else selectLayer(layers, layer.id);
              }}
              onDoubleClick={() => focusLayer(layers, layer.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                cancelPress();
                setMenu({ layerId: layer.id, x: e.clientX, y: e.clientY });
              }}
              onPointerDown={(e) => {
                if (e.pointerType === "mouse") return;
                cancelPress();
                const x = e.clientX;
                const y = e.clientY;
                pressRef.current = {
                  x,
                  y,
                  timer: window.setTimeout(() => {
                    pressRef.current = null;
                    setMenu({ layerId: layer.id, x, y });
                  }, LONG_PRESS_MS),
                };
              }}
              onPointerMove={(e) => {
                const press = pressRef.current;
                if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > LONG_PRESS_MOVE_TOLERANCE) cancelPress();
              }}
              onPointerUp={cancelPress}
              onPointerCancel={cancelPress}
              className={`flex min-h-11 cursor-pointer select-none items-center gap-2 rounded border-l-[3px] px-2 py-1.5 text-xs ${
                selected
                  ? "border-l-primary bg-black/5 dark:bg-white/10"
                  : alsoSelected
                    ? "border-l-primary/40 bg-black/[0.03] dark:bg-white/5"
                    : "border-l-transparent"
              }`}
            >
              <input
                type="checkbox"
                aria-label={`${layer.name}を表示`}
                title="表示・非表示"
                checked={layer.visible}
                onChange={(e) => setLayerVisible(layers, layer.id, e.target.checked)}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                className="h-5 w-5 shrink-0 accent-primary"
              />
              <span className={`min-w-0 flex-1 truncate ${layer.visible ? "" : "opacity-50"}`} title={layer.name}>
                {layer.name}
              </span>
              {isProvisionalLayer(layer) && (
                <span
                  data-testid="layer-preview-badge"
                  title="変換中の下見（点の一部）。変換が終わると置き換わる"
                  className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] text-on-secondary"
                >
                  下見
                </span>
              )}
            </li>
          );
        })}
        {loading && (
          <li className="flex min-h-11 items-center gap-2 rounded border-l-[3px] border-l-transparent px-2 py-1.5 text-xs opacity-70">
            <span className="min-w-0 flex-1 truncate">読み込み中…</span>
          </li>
        )}
      </ul>
      {menu && (
        <LayerContextMenu
          menu={menu}
          toggleSelectionLabel={selection.selectedLayerIds.includes(menu.layerId) ? "選択から外す" : "一緒に選ぶ"}
          onToggleSelection={() => {
            toggleLayerSelection(layers, menu.layerId);
            setMenu(null);
          }}
          onClose={() => setMenu(null)}
          onFocus={() => {
            focusLayer(layers, menu.layerId);
            setMenu(null);
          }}
          onDelete={() => {
            removeLayerOrPreview(preview, layers, menu.layerId);
            setMenu(null);
          }}
        />
      )}
    </>
  );
}
