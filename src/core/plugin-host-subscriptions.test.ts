import { describe, expect, it, vi } from "vitest";
import type { Cleanup, PcvPlugin, PluginHost } from "../plugin-api";
import { createViewContext } from "../app/view";
import { createPluginHost } from "./plugin-host";
import { fakePluginLayers } from "../app/fake-plugin-layers";
import { fakePluginTools, fakePluginUnits } from "../app/fake-plugin-tools";

function fakePlugin(id: string, activate: (host: PluginHost) => Cleanup | void): PcvPlugin {
  return { id, name: id, apiVersion: 1, activate: (host) => activate(host) ?? (() => {}) };
}

describe("plugin host: subscriptions to layers and view end with the plugin", () => {
  it("drops the subscriptions of a plugin whose activate throws, like its registrations", () => {
    const reported: string[] = [];
    const view = createViewContext();
    const host = createPluginHost({ reportError: (message) => reported.push(message), view, layers: fakePluginLayers(), tools: fakePluginTools(), units: fakePluginUnits() });
    const viewListener = vi.fn();
    const layersListener = vi.fn();
    host.activateAll([
      fakePlugin("broken", (h) => {
        h.view.onChange(viewListener);
        h.layers.onChange(layersListener);
        throw new Error("activate failed");
      }),
    ]);
    view.pointCloud.set(true);
    view.state.set({ ...view.state.get(), preset: "top" });
    expect(layersListener).not.toHaveBeenCalled();
    expect(viewListener).not.toHaveBeenCalled();
  });

  it("drops the subscriptions of a deactivated plugin whose cleanup does nothing", () => {
    const view = createViewContext();
    const host = createPluginHost({ reportError: () => {}, view, layers: fakePluginLayers(), tools: fakePluginTools(), units: fakePluginUnits() });
    const viewListener = vi.fn();
    host.activateAll([fakePlugin("a", (h) => void h.view.onChange(viewListener))]);
    host.deactivate("a");
    view.state.set({ ...view.state.get(), preset: "top" });
    expect(viewListener).not.toHaveBeenCalled();
  });
});
