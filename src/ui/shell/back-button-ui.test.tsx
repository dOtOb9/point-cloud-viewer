// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCanvasTools, listenToCanvas, toggleMeasure } from "../../app/canvas-tools";
import { fakeCloudLayer, layersWithFakeRenderer } from "../../app/fake-layers";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import { useBackButton } from "../../state/useBackButton";
import type { ViewerStatus } from "../../state/viewer-status";
import { ExitDialog } from "../dialogs/ExitDialog";
import { LayerContextMenu } from "../layers/LayerContextMenu";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const android = vi.hoisted(() => ({ pressBack: () => {}, exitApp: vi.fn(async () => {}) }));
vi.mock("../../datasource/tauri/tauri", () => ({
  onAndroidBackButton: async (onPress: () => void) => {
    android.pressBack = onPress;
    return () => {};
  },
  exitApp: android.exitApp,
}));

let unmount = () => {};

async function mount(node: React.ReactNode): Promise<void> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
}

function newCanvasTools() {
  return createCanvasTools({
    getCanvas: () => null,
    getViewSnapshot: () => null,
    pickPoint: async () => null,
    addMeasurement: () => {},
    selectLayer: () => {},
    setDoubleTapFlyAllowed: () => {},
    getToolContext: () => ({ reportError: () => {} }) as unknown as PointCloudToolsContext,
  });
}

const canvasTools = newCanvasTools();
let status: ViewerStatus;
const getStatus = () => status;

function BackButtonAndDialog({ layers }: { layers: ReturnType<typeof layersWithFakeRenderer>["layers"] }) {
  const { askingToExit, exit } = useBackButton({ canvasTools, layers, getStatus });
  return <ExitDialog asking={askingToExit} onExit={exit} />;
}

const exitButton = () => document.querySelector<HTMLButtonElement>('[data-testid="exit-confirm"]');

beforeEach(() => {
  vi.clearAllMocks();
  status = { kind: "idle" };
});
afterEach(() => unmount());

describe("the back button and the exit dialog", () => {
  it("exits at once when nothing is open", async () => {
    await mount(<BackButtonAndDialog layers={layersWithFakeRenderer().layers} />);
    act(() => android.pressBack());
    expect(android.exitApp).toHaveBeenCalledTimes(1);
  });

  it("asks first when a layer is open, and exits only from the confirming button", async () => {
    await mount(<BackButtonAndDialog layers={layersWithFakeRenderer(fakeCloudLayer("layer-1")).layers} />);
    act(() => android.pressBack());
    expect(android.exitApp).not.toHaveBeenCalled();
    act(() => exitButton()?.click());
    expect(android.exitApp).toHaveBeenCalledTimes(1);
  });

  it("asks first while the first file is converting", async () => {
    await mount(<BackButtonAndDialog layers={layersWithFakeRenderer().layers} />);
    status = { kind: "converting" };
    act(() => android.pressBack());
    expect(android.exitApp).not.toHaveBeenCalled();
    expect(exitButton()).not.toBeNull();
  });
});

describe("Escape on the layer menu", () => {
  it("closes the menu and keeps the measuring tool", async () => {
    const stopListening = listenToCanvas(canvasTools, document.createElement("canvas"));
    const onClose = vi.fn();
    await mount(<LayerContextMenu menu={{ layerId: "layer-1", x: 0, y: 0 }} toggleSelectionLabel="一緒に選ぶ" onToggleSelection={() => {}} onFocus={() => {}} onDelete={() => {}} onClose={onClose} />);
    toggleMeasure(canvasTools, "distance");
    document.querySelector('[role="menu"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(canvasTools.measure.getModel().mode).toBe("distance");
    stopListening();
  });
});
