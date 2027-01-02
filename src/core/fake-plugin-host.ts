import { fakePluginLayers } from "../app/fake-plugin-layers";
import { fakePluginTools, fakePluginUnits } from "../app/fake-plugin-tools";
import { createViewContext } from "../app/view";
import { createPluginHost, type PluginHostCore } from "./plugin-host";

export function fakePluginHost(): PluginHostCore {
  return createPluginHost({ reportError: () => {}, view: createViewContext(), layers: fakePluginLayers(), tools: fakePluginTools(), units: fakePluginUnits() });
}
