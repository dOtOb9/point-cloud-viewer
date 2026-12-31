// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeDataSource } from "../../app/fake-data-source";
import { fakeCloudLayer, layersWithFakeRenderer } from "../../app/fake-layers";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import type { DtmRequest } from "../../datasource/dtm";
import type { CrsInfo } from "../../datasource/DataSource";
import type { DtmOutputSetting } from "../../state/dtm-setting";
import type { DisplayUnit } from "../../state/units";
import { setDisplayUnit } from "../../state/useDisplayUnit";
import { setDtmOutput } from "../../state/useDtmOutput";
import { DtmDialog } from "./DtmDialog";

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

const METRE_FILE: CrsInfo = { name: "m", kind: "other", horizontalUnitToMeter: 1, verticalUnitToMeter: 1 };
const FOOT_FILE: CrsInfo = { name: "ft", kind: "other", horizontalUnitToMeter: 0.3048, verticalUnitToMeter: 0.3048 };
const SURVEY_FOOT_FILE: CrsInfo = { name: "ftUS", kind: "other", horizontalUnitToMeter: 1200 / 3937, verticalUnitToMeter: 1200 / 3937 };
const UNKNOWN_FILE: CrsInfo = { name: "", kind: "none" };

function openDtmDialog(crs: CrsInfo, display: DisplayUnit, output: DtmOutputSetting) {
  setDisplayUnit(display);
  setDtmOutput(output);
  const requests: DtmRequest[] = [];
  const errors: string[] = [];
  const cloud = fakeCloudLayer("layer-1", { name: "site.laz", sourcePath: "C:/site.copc.laz", info: { crs, pointCount: 10, min: [0, 0, 0], max: [1, 1, 1] } });
  const { layers } = layersWithFakeRenderer(cloud);
  layers.state.set({ layers: [cloud], selectedLayerId: cloud.id });
  const source = fakeDataSource({
    dtmCopc: async (_path, request) => {
      requests.push(request);
      throw new Error("stop after the request");
    },
  });
  const toolContext = {
    getSource: () => source,
    getLayersState: layers.state.get,
    getTempDir: () => null,
    isMobile: false,
    getViewUp: () => [0, 0, 1],
    getExtraSelectedIds: () => [],
    setStatus: () => {},
    setToolProgress: () => {},
    reportError: (message: string) => errors.push(message),
    toolLock: { running: false },
  } as unknown as PointCloudToolsContext;
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<DtmDialog layers={layers} toolContext={toolContext} onClose={vi.fn()} />));
  return { requests, errors };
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
