import { setLayerClassVisible, showOnlyLayerClass, type LayerContext } from "../../app/layer-operations";
import { hasClass, NO_CLASSES } from "../../renderer/class-set";
import { classificationToColor, type RGB } from "../../renderer/colormap";
import { className } from "../../state/class-names";
import type { ViewerLayer } from "../../state/layers";

function cssColor([r, g, b]: RGB): string {
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
}

export function HiddenClassesNote() {
  return (
    <p className="px-1 py-1 text-xs leading-4" data-testid="hidden-classes-note">
      ツールと書き出しは、隠した分類の点も対象にします
    </p>
  );
}

interface Props {
  layers: LayerContext;
  layer: ViewerLayer;
  codes: readonly number[];
  id: string;
}

export function LayerClassList({ layers, layer, codes, id }: Props) {
  const hidden = layer.hiddenClasses ?? NO_CLASSES;
  return (
    <ul id={id} aria-label={`${layer.name}の分類`} className={`ml-7 mr-2 flex flex-col ${layer.visible ? "" : "opacity-50"}`}>
      <li>
        <HiddenClassesNote />
      </li>
      {codes.map((code) => (
        <li key={code} data-testid="layer-class-row" className="flex items-center gap-1">
          <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer select-none items-center gap-1.5 rounded px-1 text-xs">
            <input
              type="checkbox"
              checked={!hasClass(hidden, code)}
              onChange={(e) => setLayerClassVisible(layers, layer.id, code, e.target.checked)}
              className="h-5 w-5 shrink-0 accent-primary"
            />
            <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: cssColor(classificationToColor(code)) }} />
            <span className="w-6 shrink-0 text-right tabular-nums opacity-70">{code}</span>
            <span className="min-w-0 flex-1 truncate">{className(code)}</span>
          </label>
          <button
            type="button"
            data-testid="layer-class-only"
            aria-label={`${code} ${className(code)} これだけ表示`}
            title="これだけ表示"
            onClick={() => showOnlyLayerClass(layers, layer.id, code)}
            className="min-h-11 min-w-11 shrink-0 cursor-pointer rounded px-1 text-[11px] underline opacity-80"
          >
            これだけ
          </button>
        </li>
      ))}
    </ul>
  );
}
