import type { PluginTools, PluginUnits } from "./plugin-tools";
import { createStore, type Store } from "./store";

export function fakePluginTools(): PluginTools & { running: Store<boolean> } {
  const running = createStore(false);
  return {
    running,
    isRunning: running.get,
    onRunningChange: running.subscribe,
    start: () => {
      throw new Error("start was not expected in this test");
    },
    dtmOutputDescription: () => "GeoTIFF（色付き）",
  };
}

export function fakePluginUnits(): PluginUnits {
  return { metersToDisplayLength: (meters) => meters, selectedLayerLabel: () => "m" };
}
