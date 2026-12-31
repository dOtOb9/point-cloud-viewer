import { setLayerClassVisible, type LayerContext } from "../../app/layer-operations";
import { hasClass, NO_CLASSES } from "../../renderer/class-set";
import { classificationToColor, type RGB } from "../../renderer/colormap";
import { className } from "../../state/class-names";
import type { ViewerLayer } from "../../state/layers";

function cssColor([r, g, b]: RGB): string {
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
}

interface Props {
  layers: LayerContext;
  layer: ViewerLayer;
  codes: readonly number[];
  id: string;
}

export function LayerClassList({ layers, layer, codes, id }: Props) {
  return (
    <ul id={id} aria-label={`${layer.name}の分類`} className={`ml-6 flex flex-col ${layer.visible ? "" : "opacity-50"}`}>
      {codes.map((code) => (
        <li key={code} data-testid="layer-class-row">
          <label className="flex min-h-11 cursor-pointer select-none items-center gap-2 rounded px-2 text-xs">
            <input
              type="checkbox"
              checked={!hasClass(layer.hiddenClasses ?? NO_CLASSES, code)}
              onChange={(e) => setLayerClassVisible(layers, layer.id, code, e.target.checked)}
              className="h-5 w-5 shrink-0 accent-primary"
            />
            <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: cssColor(classificationToColor(code)) }} />
            <span className="w-7 shrink-0 text-right tabular-nums opacity-70">{code}</span>
            <span className="min-w-0 flex-1 truncate">{className(code)}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
