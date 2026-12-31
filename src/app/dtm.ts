import type { DtmOutputOptions, DtmRequest, LandXmlUnit } from "../datasource/api/dtm";
import type { SectionLinePreset } from "../datasource/api/section-line";
import type { DtmValues } from "../plugin-api";
import { findLayer } from "../state/layers";
import { displayLengthToFile } from "../state/tool-math";
import { INTERNATIONAL_FOOT_IN_METERS, lengthUnitsFor, metersToDisplay, type DisplayUnit, type LengthUnits } from "../state/units";
import type { DtmOutputSetting } from "../state/dtm-setting";
import { CSF_PRESETS_METRES, csfParamsInFileUnits, type CsfParamsInMetres } from "./csf-params";
import { makeDtm, type PointCloudToolsContext } from "./point-cloud-tools";

export function csfPresetInDisplay(preset: SectionLinePreset, display: DisplayUnit): CsfParamsInMetres {
  const m = CSF_PRESETS_METRES[preset];
  return {
    ...m,
    clothResolution: metersToDisplay(m.clothResolution, display),
    classThresholdUpper: metersToDisplay(m.classThresholdUpper, display),
    classThresholdLower: metersToDisplay(m.classThresholdLower, display),
    hdiff: metersToDisplay(m.hdiff, display),
    convergenceThreshold: metersToDisplay(m.convergenceThreshold, display),
  };
}

function csfDisplayToMetres(values: CsfParamsInMetres, display: DisplayUnit): CsfParamsInMetres {
  const toM = (v: number) => (display === "foot" ? v * INTERNATIONAL_FOOT_IN_METERS : v);
  return {
    ...values,
    clothResolution: toM(values.clothResolution),
    classThresholdUpper: toM(values.classThresholdUpper),
    classThresholdLower: toM(values.classThresholdLower),
    hdiff: toM(values.hdiff),
    convergenceThreshold: toM(values.convergenceThreshold),
  };
}

const UNIT_FACTOR_TOLERANCE = 1e-8;

export function landXmlUnitFor(horizontalToMeter: number | null): LandXmlUnit {
  if (horizontalToMeter === null) return "unknown";
  const near = (target: number) =>
    Math.abs(horizontalToMeter - target) < UNIT_FACTOR_TOLERANCE;
  if (near(1)) return "meter";
  if (near(INTERNATIONAL_FOOT_IN_METERS)) return "foot";
  if (near(1200 / 3937)) return "usSurveyFoot";
  return "unknown";
}

export function dtmOutputOptionsFor(setting: DtmOutputSetting, units: LengthUnits): DtmOutputOptions {
  return {
    geotiff: setting.format !== "landxml",
    landxml: setting.format !== "geotiff",
    tiff: setting.tiff,
    unit: landXmlUnitFor(units.horizontalToMeter),
  };
}

export function dtmRequestFor(
  values: DtmValues,
  units: LengthUnits,
  output: DtmOutputSetting,
): { request: DtmRequest; warning: string | null } {
  const metres = csfDisplayToMetres(values.csf, units.display);
  const { params, warning } = csfParamsInFileUnits(metres, units);
  return {
    request: {
      csf: params,
      cellSize: displayLengthToFile(values.cellSize, units.horizontalToMeter, units.display),
      output: dtmOutputOptionsFor(output, units),
      displayUnit: {
        symbol: units.display === "foot" ? "ft" : "m",
        fileUnitsPerDisplayUnit: units.horizontalToMeter === null ? null : displayLengthToFile(1, units.horizontalToMeter, units.display),
      },
    },
    warning,
  };
}

export function requestDtm(
  ctx: PointCloudToolsContext,
  layerId: string,
  values: DtmValues,
  display: DisplayUnit,
  output: DtmOutputSetting,
): void {
  const layer = findLayer(ctx.getLayersState().layers, layerId);
  const { request, warning } = dtmRequestFor(values, lengthUnitsFor(layer?.info.crs, display), output);
  if (warning) ctx.reportError(warning, "tool");
  void makeDtm(ctx, layerId, request);
}
