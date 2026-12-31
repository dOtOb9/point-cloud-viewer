import { csfPresetInDisplay } from "./dtm";
import type { PluginTools, PluginUnits } from "./plugin-tools";
import { createStore, type Store } from "./store";

export function fakePluginTools(): PluginTools & { running: Store<boolean> } {
  const running = createStore(false);
  return {
    running,
    isRunning: running.get,
    onRunningChange: running.subscribe,
    csfPresets: () => ({ standard: csfPresetInDisplay("standard", "meter"), steep: csfPresetInDisplay("steep", "meter") }),
    dtmOutputDescription: () => "GeoTIFF（色付き）",
    makeDtm: () => {
      throw new Error("makeDtm was not expected in this test");
    },
  };
}

export function fakePluginUnits(): PluginUnits {
  return { fromMeters: (meters) => meters, selectedLayerLabel: () => "m" };
}
