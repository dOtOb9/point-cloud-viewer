import { describe, expect, it, vi } from "vitest";
import { createViewContext, type ViewContext } from "../app/view";
import type { Cleanup, PcvPlugin, PluginHost } from "../plugin-api";
import { createPluginHost } from "./plugin-host";
import { fakePluginLayers, selectFakeCloud } from "../app/fake-plugin-layers";
import { fakePluginTools, fakePluginUnits } from "../app/fake-plugin-tools";

function fakePlugin(id: string, activate: (host: PluginHost) => Cleanup | void): PcvPlugin {
  return { id, name: id, apiVersion: 1, activate: (host) => activate(host) ?? (() => {}) };
}

interface SubscribingPart {
  subscribe(host: PluginHost, listener: () => void): void;
  change(view: ViewContext, tools: ReturnType<typeof fakePluginTools>): void;
}

const SUBSCRIBING_PARTS: Record<string, SubscribingPart> = {
  map: {
    subscribe: (host, listener) => host.map.onChange(listener),
    change: (view) => view.map.set({ ...view.map.get() }),
  },
  layers: {
    subscribe: (host, listener) => void host.layers.onChange(listener),
    change: (view) => view.pointCloud.set(!view.pointCloud.get()),
  },
  tools: {
    subscribe: (host, listener) => void host.tools.onChange(listener),
    change: (_view, tools) => tools.running.set(!tools.running.get()),
  },
  view: {
    subscribe: (host, listener) => void host.view.onChange(listener),
    change: (view) => view.state.set({ ...view.state.get(), preset: view.state.get().preset === "top" ? "front" : "top" }),
  },
};

function partsWithOnChange(): string[] {
  let given: PluginHost | null = null;
  createPluginHost({ reportError: () => {}, view: createViewContext(), layers: fakePluginLayers(), tools: fakePluginTools(), units: fakePluginUnits() }).activateAll([fakePlugin("probe", (h) => void (given = h))]);
  return Object.entries(given!)
    .filter(([, part]) => typeof part === "object" && part !== null && typeof (part as { onChange?: unknown }).onChange === "function")
    .map(([name]) => name);
}

describe("the settings of a plugin", () => {
  it("are kept apart by plugin, and are read back after a restart", () => {
    const stored = new Map<string, string>();
    const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) };
    const read: (string | null)[] = [];
    createPluginHost({ reportError: () => {}, view: createViewContext(), layers: fakePluginLayers(), tools: fakePluginTools(), units: fakePluginUnits(), storage }).activateAll([fakePlugin("a", (h) => h.settings.write("answer", "yes"))]);
    createPluginHost({ reportError: () => {}, view: createViewContext(), layers: fakePluginLayers(), tools: fakePluginTools(), units: fakePluginUnits(), storage }).activateAll([
      fakePlugin("a", (h) => void read.push(h.settings.read("answer"))),
      fakePlugin("b", (h) => void read.push(h.settings.read("answer"))),
    ]);
    expect(read).toEqual(["yes", null]);
  });
});

describe("every subscription a plugin makes through the host ends with the plugin", () => {
  it("covers every part of the host that has onChange (a new one must be added here)", () => {
    expect(partsWithOnChange().sort()).toEqual(Object.keys(SUBSCRIBING_PARTS).sort());
  });

  it.each(Object.entries(SUBSCRIBING_PARTS))("%s: a listener of an active plugin hears the change", (_name, part) => {
    const view = createViewContext();
    const tools = fakePluginTools();
    const host = createPluginHost({ reportError: () => {}, view, layers: fakePluginLayers(), tools, units: fakePluginUnits() });
    const listener = vi.fn();
    host.activateAll([fakePlugin("a", (h) => part.subscribe(h, listener))]);
    part.change(view, tools);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it.each(Object.entries(SUBSCRIBING_PARTS))("%s: nothing is heard after activate threw", (_name, part) => {
    const view = createViewContext();
    const tools = fakePluginTools();
    const host = createPluginHost({ reportError: () => {}, view, layers: fakePluginLayers(), tools, units: fakePluginUnits() });
    const listener = vi.fn();
    host.activateAll([
      fakePlugin("broken", (h) => {
        part.subscribe(h, listener);
        throw new Error("activate failed");
      }),
    ]);
    part.change(view, tools);
    expect(listener).not.toHaveBeenCalled();
  });

  it.each(Object.entries(SUBSCRIBING_PARTS))("%s: nothing is heard after deactivating a plugin whose cleanup does nothing", (_name, part) => {
    const view = createViewContext();
    const tools = fakePluginTools();
    const host = createPluginHost({ reportError: () => {}, view, layers: fakePluginLayers(), tools, units: fakePluginUnits() });
    const listener = vi.fn();
    host.activateAll([fakePlugin("a", (h) => part.subscribe(h, listener))]);
    host.deactivate("a");
    part.change(view, tools);
    expect(listener).not.toHaveBeenCalled();
  });

  it.each(Object.entries(SUBSCRIBING_PARTS))("%s: nothing is heard after deactivateAll", (_name, part) => {
    const view = createViewContext();
    const tools = fakePluginTools();
    const host = createPluginHost({ reportError: () => {}, view, layers: fakePluginLayers(), tools, units: fakePluginUnits() });
    const listener = vi.fn();
    host.activateAll([fakePlugin("a", (h) => part.subscribe(h, listener))]);
    host.deactivateAll();
    part.change(view, tools);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("the layers part of the host follows the selection too", () => {
  function activated() {
    const layers = fakePluginLayers();
    const view = createViewContext();
    const host = createPluginHost({ reportError: () => {}, view, layers, tools: fakePluginTools(), units: fakePluginUnits() });
    const listener = vi.fn();
    host.activateAll([fakePlugin("probe", (h) => void h.layers.onChange(listener))]);
    return { layers, view, host, listener };
  }

  it("tells the plugin when the selected layer changes and when the point clouds appear", () => {
    const { layers, view, listener } = activated();

    selectFakeCloud(layers);
    expect(listener).toHaveBeenCalledTimes(1);
    view.pointCloud.set(true);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("stops telling a plugin that was deactivated", () => {
    const { layers, view, host, listener } = activated();

    host.deactivate("probe");
    selectFakeCloud(layers);
    view.pointCloud.set(true);

    expect(listener).not.toHaveBeenCalled();
  });

  it("answers about the selection and passes the export on", () => {
    const exportPointCloud = vi.fn();
    const layers = fakePluginLayers({ exportPointCloud });
    selectFakeCloud(layers);
    let given: PluginHost | null = null;
    createPluginHost({ reportError: () => {}, view: createViewContext(), layers, tools: fakePluginTools(), units: fakePluginUnits() }).activateAll([fakePlugin("probe", (h) => void (given = h))]);

    expect(given!.layers.selected()).toEqual({ id: "layer-1", name: "site.laz", kind: "pointCloud" });
    given!.layers.exportPointCloud("layer-1");
    expect(exportPointCloud).toHaveBeenCalledWith("layer-1");
  });
});
