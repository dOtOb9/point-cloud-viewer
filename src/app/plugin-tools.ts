import type { CsfPresetId, CsfValues, DtmValues } from "../plugin-api";
import { describeDtmOutput, type DtmOutputSetting } from "../state/dtm-setting";
import { findLayer, type LayersState } from "../state/layers";
import { lengthUnitsFor, metersToDisplay, unitSymbol, UNKNOWN_UNIT_NOTE, type DisplayUnit } from "../state/units";
import { csfPresetInDisplay, requestDtm } from "./dtm";
import type { PointCloudToolsContext, ToolProgressState } from "./point-cloud-tools";
import type { Store } from "./store";

export interface PluginTools {
  isRunning(): boolean;
  onRunningChange(listener: () => void): () => void;
  csfPresets(): Readonly<Record<CsfPresetId, CsfValues>>;
  dtmOutputDescription(): string;
  makeDtm(layerId: string, values: DtmValues): void;
}

export interface PluginUnits {
  fromMeters(meters: number): number;
  selectedLayerLabel(): string;
}

interface Settings {
  getDisplayUnit(): DisplayUnit;
  getDtmOutput(): DtmOutputSetting;
}

export function pluginToolsOf(
  tools: PointCloudToolsContext,
  progress: Pick<Store<ToolProgressState | null>, "get" | "subscribe">,
  settings: Settings,
): PluginTools {
  const isRunning = () => progress.get() !== null;
  return {
    isRunning,
    onRunningChange(listener) {
      let seen = isRunning();
      return progress.subscribe(() => {
        if (isRunning() === seen) return;
        seen = isRunning();
        listener();
      });
    },
    csfPresets: () => ({
      standard: csfPresetInDisplay("standard", settings.getDisplayUnit()),
      steep: csfPresetInDisplay("steep", settings.getDisplayUnit()),
    }),
    dtmOutputDescription: () => describeDtmOutput(settings.getDtmOutput()),
    makeDtm: (layerId, values) => requestDtm(tools, layerId, values, settings.getDisplayUnit(), settings.getDtmOutput()),
  };
}

export function pluginUnitsOf(
  layers: Pick<Store<LayersState>, "get">,
  getDisplayUnit: () => DisplayUnit,
): PluginUnits {
  return {
    fromMeters: (meters) => metersToDisplay(meters, getDisplayUnit()),
    selectedLayerLabel() {
      const { layers: list, selectedLayerId } = layers.get();
      const display = getDisplayUnit();
      const units = lengthUnitsFor(findLayer(list, selectedLayerId)?.info.crs, display);
      return units.horizontalToMeter === null ? UNKNOWN_UNIT_NOTE : unitSymbol(display);
    },
  };
}
