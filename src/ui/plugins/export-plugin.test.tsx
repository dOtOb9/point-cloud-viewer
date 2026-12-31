// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakePluginLayers } from "../../app/fake-plugin-layers";
import { createViewContext } from "../../app/view";
import { exportPlugin } from "../../plugins/export";
import { builtinPlugins } from "../../plugins/builtin";
import { makeMeasureLayer, type ViewerLayer } from "../../state/layers";
import { PluginRibbonItems } from "./PluginRibbonItems";
import { usePluginHost } from "./usePluginHost";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const measure = makeMeasureLayer("layer-2", "距離 1", { kind: "distance", points: [[0, 0, 0]], up: [0, 0, 1] }, null);
const cloud: ViewerLayer = { ...measure, id: "layer-1", name: "site.laz", measurement: undefined };
const preview: ViewerLayer = { ...cloud, id: "preview-1", provisional: true };
const EXPORT_ONLY = [exportPlugin];

function shownRibbon(exportSupported = true) {
  const exportPointCloud = vi.fn();
  const layers = fakePluginLayers({ exportSupported, exportPointCloud });
  const view = createViewContext();
  function Ribbon() {
    const host = usePluginHost(EXPORT_ONLY, { reportError: () => {}, view, layers });
    return <PluginRibbonItems host={host} group="file" />;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<Ribbon />));
  const select = (selectedLayerId: string | null) =>
    act(() => layers.state.set({ layers: [cloud, measure, preview], selectedLayerId }));
  const button = () => document.querySelector<HTMLButtonElement>('[data-testid="export-button"]')!;
  return { exportPointCloud, select, button };
}

describe("the export button on the ribbon", () => {
  it("is one of the built-in plugins", () => {
    expect(builtinPlugins).toContain(exportPlugin);
  });

  it("follows the selected layer and asks for the export of it", () => {
    const { exportPointCloud, select, button } = shownRibbon();
    expect(button().disabled).toBe(true);
    expect(button().title).toContain("点群のレイヤーを選ぶと書き出せます");

    select("layer-1");
    expect(button().disabled).toBe(false);
    expect(button().title).toBe("選んだ点群を COPC（.copc.laz）で保存する");
    act(() => button().click());
    expect(exportPointCloud).toHaveBeenCalledWith("layer-1");

    for (const refused of ["layer-2", "preview-1", null]) {
      select("layer-1");
      select(refused);
      expect(button().disabled).toBe(true);
    }
  });

  it("stays disabled and says why where exporting is not supported", () => {
    const { select, button } = shownRibbon(false);

    select("layer-1");

    expect(button().disabled).toBe(true);
    expect(button().title).toBe("Android 版は、点群の書き出しに対応していません");
  });
});
