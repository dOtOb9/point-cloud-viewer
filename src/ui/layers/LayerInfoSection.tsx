import { copyConversionBreakdown, type LayerContext } from "../../app/layer-operations";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import { useLayerSelection } from "../../state/useLayerSelection";
import { anyHidesFoundClasses } from "../../state/layers";
import type { ViewerStatus } from "../../state/viewer-status";
import { MEASURE_KIND_NAME, measurementLabelLines } from "../../state/measure";
import { coordinateUnitLabel, formatCoordinate, lengthUnitsFor } from "../../state/units";
import { useDisplayUnit } from "../../state/useDisplayUnit";
import { formatCrsLong } from "../common/crs-format";
import { ConversionBreakdownPanel } from "./ConversionBreakdownPanel";
import { DtmInfoSection } from "./DtmInfoSection";

interface Props {
  layers: LayerContext;
  status: ViewerStatus;
  toolContext: PointCloudToolsContext;
  isBrowser: boolean;
}

export function LayerInfoSection({ layers, status, toolContext, isBrowser }: Props) {
  const { selectedLayer: layer, layers: openLayers, selectedLayerIds } = useLayerSelection(layers);
  const errorMessage = status.kind === "error" ? status.message : null;
  const breakdownText = layer?.conversionBreakdownText;
  const cloudInfo = layer?.info ?? null;
  const [displayUnit] = useDisplayUnit();
  const units = lengthUnitsFor(cloudInfo?.crs, displayUnit);
  return (
    <div className="flex flex-col gap-3 pl-[11px]">
      {anyHidesFoundClasses(openLayers, selectedLayerIds) && (
        <p className="text-xs" data-testid="hidden-classes-note">
          ツールと書き出しは、隠した分類の点も対象にします
        </p>
      )}
      {layer?.measurement ? (
        <div className="flex flex-col gap-0.5 text-xs" data-testid="measure-layer-info">
          <p>
            <span className="opacity-60">名前: </span>
            {layer.name}
          </p>
          <p>
            <span className="opacity-60">種類: </span>
            計測（{MEASURE_KIND_NAME[layer.measurement.kind]}）
          </p>
          {measurementLabelLines(layer.measurement, units).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-0.5 text-xs">
          <p>
            <span className="opacity-60">ファイル名: </span>
            {layer?.name ?? "（未選択）"}
          </p>
          {layer?.provisional && (
            <p className="text-secondary" data-testid="layer-preview-note">
              変換中の下見（点の一部）です。変換が終わると置き換わります
            </p>
          )}
          <p>
            <span className="opacity-60">点数: </span>
            <span data-testid="layer-point-count">{cloudInfo ? cloudInfo.pointCount.toLocaleString() : "―"}</span>
          </p>
          <p>
            <span className="opacity-60">CRS: </span>
            {cloudInfo ? formatCrsLong(cloudInfo.crs) : "―"}
          </p>
          <p>
            <span className="opacity-60">バウンディングボックス: </span>
            {cloudInfo ? (
              <span className="font-mono">
                min={formatCoordinate(cloudInfo.min, units)} / max={formatCoordinate(cloudInfo.max, units)} {coordinateUnitLabel(units)}
              </span>
            ) : (
              "―"
            )}
          </p>
        </div>
      )}

      {errorMessage && (
        <p data-testid="viewer-error" className="text-xs text-error">
          {errorMessage}
        </p>
      )}


      {isBrowser && layer?.download && (
        <div className="flex items-center justify-between gap-2 rounded border border-black/10 p-2 text-xs dark:border-white/10">
          <span className="opacity-70">変換したCOPCを保存できます</span>
          <a
            href={layer.download.url}
            download={layer.download.fileName}
            data-testid="download-link"
            className="rounded bg-primary px-2 py-1 text-xs text-on-primary hover:opacity-90"
          >
            ダウンロード
          </a>
        </div>
      )}

      {layer?.dtm && <DtmInfoSection toolContext={toolContext} crs={layer.info.crs} dtm={layer.dtm} />}

      {breakdownText && <ConversionBreakdownPanel text={breakdownText} onCopy={() => copyConversionBreakdown(breakdownText)} />}
    </div>
  );
}
