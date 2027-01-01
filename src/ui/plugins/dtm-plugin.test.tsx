// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { fakeDataSource } from "../../app/fake-data-source";
import { fakeCloudLayer, layersWithFakeRenderer } from "../../app/fake-layers";
import { pluginLayersOf } from "../../app/plugin-layers";
import { pluginToolsOf, pluginUnitsOf } from "../../app/plugin-tools";
import type { PointCloudToolsContext, ToolProgressState } from "../../app/point-cloud-tools";
import { createStore } from "../../app/store";
import { createViewContext } from "../../app/view";
import type { DtmRequest } from "../../datasource/api/dtm";
import type { CrsInfo } from "../../datasource/api/DataSource";
import type { PluginHostCore } from "../../core/plugin-host";
import { builtinPlugins } from "../../plugins/builtin";
import { dtmPlugin } from "../../plugins/dtm";
import { initialDtmModel } from "../../plugins/dtm/model";
import { DtmDialogBody } from "../../plugins/dtm/view/DtmDialogBody";
import { PREVIEW_BLOCKS_TOOL_TITLE } from "../toolbar/toolbar-state";
import type { DtmOutputSetting } from "../../state/dtm-setting";
import type { DisplayUnit } from "../../state/units";
import { getDisplayUnit, setDisplayUnit } from "../../state/useDisplayUnit";
import { getDtmOutput, setDtmOutput } from "../../state/useDtmOutput";
import { PluginDialogs } from "./PluginDialogs";
import { PluginRibbonItems } from "./PluginRibbonItems";
import { usePluginHost } from "./usePluginHost";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const DTM_ONLY = [dtmPlugin];

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const METRE_FILE: CrsInfo = { name: "m", kind: "other", horizontalUnitToMeter: 1, verticalUnitToMeter: 1 };
const FOOT_FILE: CrsInfo = { name: "ft", kind: "other", horizontalUnitToMeter: 0.3048, verticalUnitToMeter: 0.3048 };
const SURVEY_FOOT_FILE: CrsInfo = { name: "ftUS", kind: "other", horizontalUnitToMeter: 1200 / 3937, verticalUnitToMeter: 1200 / 3937 };
const UNKNOWN_FILE: CrsInfo = { name: "", kind: "none" };

interface SubscriptionWatchers {
  onLayersSubscribe?(change: 1 | -1): void;
  onToolsSubscribe?(change: 1 | -1): void;
}

function counted(subscribe: (listener: () => void) => () => void, count: (change: 1 | -1) => void) {
  return (listener: () => void) => {
    count(1);
    const stop = subscribe(listener);
    return () => {
      count(-1);
      stop();
    };
  };
}

function openDtmDialog(crs: CrsInfo, display: DisplayUnit, output: DtmOutputSetting) {
  const shown = shownDtm(crs, {}, display, output);
  click(shown.button());
  return shown;
}

function shownDtm(
  crs: CrsInfo,
  { onLayersSubscribe = () => {}, onToolsSubscribe = () => {} }: SubscriptionWatchers = {},
  display: DisplayUnit = "meter",
  output: DtmOutputSetting = { format: "geotiff", tiff: "colored" },
) {
  setDisplayUnit(display);
  setDtmOutput(output);
  const requests: DtmRequest[] = [];
  const errors: string[] = [];
  const cloud = fakeCloudLayer("layer-1", { name: "site.laz", sourcePath: "C:/site.copc.laz", info: { crs, pointCount: 10, min: [0, 0, 0], max: [1, 1, 1] } });
  const preview = fakeCloudLayer("preview-1", { provisional: true });
  const { layers } = layersWithFakeRenderer(cloud, preview);
  layers.state.set({ layers: [cloud, preview], selectedLayerId: cloud.id });
  const source = fakeDataSource({
    dtmCopc: async (_path, request) => {
      requests.push(request);
      throw new Error("stop after the request");
    },
  });
  const progress = createStore<ToolProgressState | null>(null);
  const toolContext = {
    getSource: () => source,
    getLayersState: layers.state.get,
    getTempDir: () => null,
    isMobile: false,
    getViewUp: () => [0, 0, 1],
    getExtraSelectedIds: () => [],
    setStatus: () => {},
    setToolProgress: progress.set,
    reportError: (message: string) => errors.push(message),
    toolLock: { running: false },
  } as unknown as PointCloudToolsContext;
  const view = createViewContext();
  const toolsPort = pluginToolsOf(toolContext, progress, { getDisplayUnit, getDtmOutput });
  const layersPort = pluginLayersOf(toolContext, layers.state, layers.extraSelectedIds);
  let shownHost: PluginHostCore | null = null;
  const deps = {
    reportError: (message: string) => errors.push(message),
    view,
    layers: { ...layersPort, extraSelectedIds: { get: layersPort.extraSelectedIds.get, subscribe: counted(layersPort.extraSelectedIds.subscribe, onLayersSubscribe) } },
    tools: { ...toolsPort, onRunningChange: counted(toolsPort.onRunningChange, onToolsSubscribe) },
    units: pluginUnitsOf(layers.state, getDisplayUnit),
  };
  function Shell() {
    const host = usePluginHost(DTM_ONLY, deps);
    shownHost = host;
    return (
      <>
        <PluginRibbonItems host={host} group="tool" />
        <PluginDialogs host={host} />
      </>
    );
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<Shell />));
  return { requests, errors, layers, progress, cloud, preview, host: () => shownHost!, button: () => byTestId<HTMLButtonElement>("dtm-button") };
}

function byTestId<T extends HTMLElement>(testId: string): T {
  const found = document.querySelector<T>(`[data-testid="${testId}"]`);
  if (!found) throw new Error(`${testId} is not on the screen`);
  return found;
}

function type(testId: string, value: string) {
  const input = byTestId<HTMLInputElement>(testId);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function click(element: HTMLElement) {
  act(() => element.click());
}

function choosePreset(preset: "standard" | "steep" | "custom") {
  click(document.querySelector<HTMLInputElement>(`input[name="dtm-preset"][value="${preset}"]`)!);
}

function shownForm() {
  const dialog = document.querySelector('[role="dialog"]')!;
  return {
    text: dialog.textContent,
    inputs: Array.from(dialog.querySelectorAll("input"), (input) =>
      input.type === "number" ? `${input.parentElement?.textContent}=${input.value}` : `${input.value}:${input.checked}`,
    ),
    confirmDisabled: byTestId<HTMLButtonElement>("dtm-confirm").disabled,
  };
}

async function confirm() {
  await act(async () => byTestId<HTMLButtonElement>("dtm-confirm").click());
}

describe("the DTM dialog", () => {
  it.each(["meter", "foot"] as const)("shows the same form, presets and checks (%s)", (display) => {
    openDtmDialog(METRE_FILE, display, { format: "geotiff", tiff: "colored" });
    expect(shownForm()).toMatchSnapshot("opened");
    click(byTestId("dtm-details-toggle"));
    expect(shownForm()).toMatchSnapshot("details");
    choosePreset("steep");
    expect(shownForm()).toMatchSnapshot("steep");
    type("dtm-field-rigidness", "2");
    expect(shownForm()).toMatchSnapshot("edited");
    choosePreset("standard");
    expect(shownForm()).toMatchSnapshot("standard again");
    for (const [field, wrong] of [["dtm-field-iterations", "1.5"], ["dtm-field-rigidness", "0"], ["dtm-field-hdiff", "-1"], ["dtm-cell-size", ""]]) {
      const before = byTestId<HTMLInputElement>(field).value;
      type(field, wrong);
      expect(byTestId<HTMLButtonElement>("dtm-confirm").disabled, `${field}=${wrong}`).toBe(true);
      type(field, before);
      expect(byTestId<HTMLButtonElement>("dtm-confirm").disabled, `${field}=${before}`).toBe(false);
    }
  });

  it("opens the details when custom is chosen", () => {
    openDtmDialog(METRE_FILE, "meter", { format: "geotiff", tiff: "colored" });
    choosePreset("custom");
    expect(shownForm()).toMatchSnapshot();
  });

  it.each([
    ["metres over a metre file", METRE_FILE, "meter", { format: "geotiff", tiff: "colored" }],
    ["feet over a metre file", METRE_FILE, "foot", { format: "both", tiff: "values" }],
    ["metres over a foot file", FOOT_FILE, "meter", { format: "landxml", tiff: "colored" }],
    ["feet over a US survey foot file", SURVEY_FOOT_FILE, "foot", { format: "geotiff", tiff: "values" }],
    ["feet over a file of unknown unit", UNKNOWN_FILE, "foot", { format: "geotiff", tiff: "colored" }],
  ] as const)("asks for the same DTM from the defaults and from typed values: %s", async (_name, crs, display, output) => {
    const defaults = openDtmDialog(crs, display, output);
    await confirm();
    expect({ requests: defaults.requests, errors: defaults.errors }).toMatchSnapshot("defaults");
    act(() => root?.unmount());
    document.body.innerHTML = "";

    const typed = openDtmDialog(crs, display, output);
    click(byTestId("dtm-details-toggle"));
    choosePreset("steep");
    type("dtm-cell-size", "1.25");
    type("dtm-field-clothResolution", "0.75");
    type("dtm-field-classThresholdUpper", "0.2");
    await confirm();
    expect({ requests: typed.requests, errors: typed.errors }).toMatchSnapshot("typed");
  });
});

describe("the DTM button on the ribbon", () => {
  it("is one of the built-in plugins", () => {
    expect(builtinPlugins).toContain(dtmPlugin);
  });

  it("follows the selection, the preview and the running tool", () => {
    const { layers, progress, button, cloud, preview } = shownDtm(METRE_FILE);
    const shown = () => [button().disabled, button().title];

    expect(shown()).toEqual([false, "選んだ点群レイヤーの地表を判定した新しいレイヤーと、地表の標高モデル（DTM）のファイルを作る"]);
    act(() => progress.set({ title: "間引き", pointsRead: 0, totalPoints: 0 }));
    expect(shown()).toEqual([true, "選んだ点群レイヤーの地表を判定した新しいレイヤーと、地表の標高モデル（DTM）のファイルを作る"]);
    act(() => progress.set(null));
    expect(button().disabled).toBe(false);

    act(() => layers.extraSelectedIds.set([cloud.id, preview.id]));
    expect(shown()).toEqual([true, PREVIEW_BLOCKS_TOOL_TITLE]);
    act(() => layers.extraSelectedIds.set([cloud.id]));
    expect(button().disabled).toBe(false);

    act(() => {
      layers.state.set({ layers: [cloud, preview], selectedLayerId: preview.id });
      layers.extraSelectedIds.set([preview.id]);
    });
    expect(shown()).toEqual([true, PREVIEW_BLOCKS_TOOL_TITLE]);

    act(() => layers.state.set({ layers: [cloud, preview], selectedLayerId: null }));
    expect(shown()).toEqual([true, "レイヤー欄で点群のレイヤーを選ぶと、DTM を作れる"]);
  });

  it.each(["cancel", "escape"])("closes the dialog by %s and opens a fresh one again", (how) => {
    const { button } = shownDtm(METRE_FILE);
    click(button());
    type("dtm-cell-size", "9");

    if (how === "cancel") {
      click(Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "キャンセル")!);
    } else {
      act(() => void document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    }
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    click(button());
    expect(byTestId<HTMLInputElement>("dtm-cell-size").value).toBe("0.5");
  });

  it("closes the dialog when the DTM is asked for", async () => {
    const { requests, button } = shownDtm(METRE_FILE);
    click(button());

    await confirm();

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(requests).toHaveLength(1);
  });

  it("draws nothing for a dialog that has already closed", () => {
    const closed = initialDtmModel(null, false, false);
    const program = { getModel: () => closed, subscribe: () => () => {}, dispatch: () => {} };
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root!.render(<DtmDialogBody program={program} />));

    expect(container.innerHTML).toBe("");
  });

  it("takes its button, dialog and subscriptions away when the plugin stops", () => {
    const listeners = { layers: 0, tools: 0 };
    const { layers, progress, host, button } = shownDtm(METRE_FILE, {
      onLayersSubscribe: (change) => (listeners.layers += change),
      onToolsSubscribe: (change) => (listeners.tools += change),
    });
    click(button());
    expect(listeners).toEqual({ layers: 1, tools: 1 });

    act(() => host().deactivate("pcv.dtm"));

    expect(document.querySelector('[data-testid="dtm-button"]')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(listeners).toEqual({ layers: 0, tools: 0 });
    act(() => {
      progress.set({ title: "間引き", pointsRead: 0, totalPoints: 0 });
      layers.state.set({ layers: [], selectedLayerId: null });
    });
  });
});
