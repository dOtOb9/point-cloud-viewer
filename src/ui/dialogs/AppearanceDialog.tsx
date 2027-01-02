import type { ReactNode } from "react";
import type { PointShape } from "../../renderer/device-profile";
import { isMeasureLayer } from "../../state/layers";
import { setLayerPointShape, setLayerPointSize, type LayerContext } from "../../app/layer-operations";
import { useLayerSelection } from "../../state/useLayerSelection";
import { DEFAULT_POINT_SIZE_PX, MAX_POINT_SIZE_PX, MIN_POINT_SIZE_PX } from "../../renderer/layer-focus";
import { CloseButton } from "./CloseButton";
import { Dialog } from "./Dialog";
import { OptionRow } from "./OptionRow";

interface DialogProps {
  layers: LayerContext;
  open: boolean;
  onClose: () => void;
  children?: ReactNode;
}

const POINT_SHAPE_LABELS: Record<PointShape, string> = {
  round: "丸",
  square: "四角",
};

export function AppearanceDialog({ layers, open, onClose, children }: DialogProps) {
  const selectedLayer = useLayerSelection(layers).selectedLayer;
  const layer = selectedLayer !== null && !isMeasureLayer(selectedLayer) ? selectedLayer : null;
  return (
    <Dialog open={open} title="見た目" onClose={onClose} accent="primary" footer={<CloseButton onClose={onClose} />}>
      {children}
      {layer ? (
        <p className="text-xs opacity-70">
          対象のレイヤー: <span className="font-semibold">{layer.name}</span>
          （レイヤー欄で選んだレイヤーの点だけが変わる）
        </p>
      ) : (
        <p className="text-xs opacity-70">点の形と大きさは、点群のレイヤーを選ぶと変えられます。</p>
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-xs opacity-70">点の形</legend>
        {(Object.keys(POINT_SHAPE_LABELS) as PointShape[]).map((shape) => (
          <OptionRow key={shape} disabled={layer === null}>
            <input
              type="radio"
              name="point-shape"
              value={shape}
              checked={layer?.pointShape === shape}
              disabled={layer === null}
              onChange={() => layer && setLayerPointShape(layers, layer.id, shape)}
              className="h-5 w-5 accent-primary"
            />
            {POINT_SHAPE_LABELS[shape]}
          </OptionRow>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1 text-sm">
        <span className="flex justify-between">
          <span>点の大きさ</span>
          <span className="font-mono">{layer ? `${layer.pointSize}px` : "-"}</span>
        </span>
        <input
          type="range"
          name="point-size"
          min={MIN_POINT_SIZE_PX}
          max={MAX_POINT_SIZE_PX}
          step={1}
          value={layer?.pointSize ?? DEFAULT_POINT_SIZE_PX}
          disabled={layer === null}
          onChange={(e) => layer && setLayerPointSize(layers, layer.id, Number(e.target.value))}
          className="h-8 w-full accent-primary"
        />
        <span className="text-xs opacity-70">直径{MIN_POINT_SIZE_PX}〜{MAX_POINT_SIZE_PX}px、既定{DEFAULT_POINT_SIZE_PX}px。</span>
      </label>
    </Dialog>
  );
}
