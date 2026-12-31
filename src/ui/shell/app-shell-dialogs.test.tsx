// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addLayerToState, type ViewerLayer } from "../../state/layers";
import type { CopcViewerState } from "../../state/viewer-types";
import { AppShell } from "./AppShell";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const shown = vi.hoisted(() => ({ overrides: {} as Partial<CopcViewerState>, toolProgress: null as CopcViewerState["tools"]["toolProgress"], viewer: null as CopcViewerState | null }));

vi.mock("../../state/useWebGpuSupport", () => ({ useWebGpuSupport: () => ({ status: "checking" }) }));
vi.mock("../../state/useRendererLifecycle", () => ({ useRendererLifecycle: () => {} }));
vi.mock("../../state/useCopcViewer", async (importActual) => {
  const actual = await importActual<typeof import("../../state/useCopcViewer")>();
  return {
    useCopcViewer: () => {
      const [canvasRef, viewer] = actual.useCopcViewer();
      shown.viewer = viewer;
      return [canvasRef, { ...viewer, ...shown.overrides, tools: { ...viewer.tools, toolProgress: shown.toolProgress } }];
    },
  };
});

const pointCloud: ViewerLayer = {
  id: "layer-1",
  name: "town.copc.laz",
  info: { pointCount: 10, min: [0, 0, 0], max: [1, 1, 1], scale: [1, 1, 1], offset: [0, 0, 0], hasColor: false, crs: { name: "", kind: "none" } },
  nodeCount: 1,
  visible: true,
  colorMode: "rgb",
  pointShape: "round",
  pointSize: 1,
  cloudId: 1,
  sourcePath: "town.copc.laz",
  conversionBreakdownText: null,
  download: null,
};

let root: Root;
let container: HTMLElement;

function render(overrides: Partial<CopcViewerState> = {}, toolProgress: typeof shown.toolProgress = null): void {
  shown.overrides = overrides;
  shown.toolProgress = toolProgress;
  act(() => root.render(<AppShell />));
}

function openDialogTitles(): string[] {
  return Array.from(document.querySelectorAll('[role="dialog"] h2'), (title) => title.textContent ?? "");
}

async function click(button: Element | null | undefined): Promise<void> {
  if (!(button instanceof HTMLElement)) throw new Error("the button is not on the screen");
  await act(async () => button.click());
}

function buttonNamed(name: string): Element | undefined {
  return Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.trim() === name && !button.disabled);
}

async function pressEscapeInDialog(): Promise<void> {
  await act(async () => {
    document.querySelector('[role="dialog"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await act(() => vi.advanceTimersByTimeAsync(1000));
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  render();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

it("opens the settings from the toolbar and closes them", async () => {
  expect(openDialogTitles()).toEqual([]);

  await click(buttonNamed("設定"));
  expect(openDialogTitles()).toEqual(["設定"]);

  await pressEscapeInDialog();
  expect(openDialogTitles()).toEqual([]);
});

it("keeps the order of the buttons on the ribbon", () => {
  const labels = Array.from(document.querySelectorAll('[data-testid="ribbon"] button'), (button) => button.textContent);

  expect(labels).toEqual(["開く", "書き出す", "視点", "距離", "高さ", "面積", "カット", "断面", "合成", "ラスタ化", "間引き", "フィルタ", "DTM", "設定"]);
});

it.each([
  ["thin-button", "間引き"],
  ["filter-button", "フィルタ（外れ値の除去）"],
  ["dtm-button", "DTM"],
])("opens the form of %s for the selected point cloud and closes it", async (testId, title) => {
  act(() => shown.viewer?.layers.state.set(addLayerToState({ layers: [], selectedLayerId: null }, pointCloud)));

  await click(document.querySelector(`[data-testid="${testId}"]`));
  expect(openDialogTitles()).toEqual([title]);

  await pressEscapeInDialog();
  expect(openDialogTitles()).toEqual([]);
});

it("asks for a raster of the selected point cloud", async () => {
  act(() => shown.viewer?.layers.state.set(addLayerToState({ layers: [], selectedLayerId: null }, pointCloud)));

  await click(document.querySelector('[data-testid="raster-button"]'));

  expect(shown.viewer?.errors.errorHistory.map((entry) => entry.message)).toEqual(["点群のレイヤーを選んでください"]);
});

it("closes the conversion dialog and opens it again from the status bar", async () => {
  render({ status: { kind: "converting" } });
  expect(openDialogTitles()).toEqual(["変換中"]);

  await pressEscapeInDialog();
  expect(openDialogTitles()).toEqual([]);

  await click(buttonNamed("変換中…"));
  expect(openDialogTitles()).toEqual(["変換中"]);
});

it("does not show the conversion dialog when the conversion failed", async () => {
  render({ status: { kind: "converting" } });
  render({ status: { kind: "error", message: "broken" } });
  await act(() => vi.advanceTimersByTimeAsync(1000));

  expect(openDialogTitles()).not.toContain("変換が完了しました");
});

it("collapses the tool progress into the status bar and opens it again", async () => {
  render({}, { title: "間引き", pointsRead: 0, totalPoints: 0 });
  expect(openDialogTitles()).toEqual(["点群ツールを実行中"]);

  await pressEscapeInDialog();
  expect(openDialogTitles()).toEqual([]);

  await click(document.querySelector('[data-testid="tool-progress-chip"]'));
  expect(openDialogTitles()).toEqual(["点群ツールを実行中"]);
});
