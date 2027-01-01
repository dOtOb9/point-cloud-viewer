// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { fakeViewRenderer } from "../../app/fake-view-renderer";
import { attachViewRenderer, createViewContext, isMapMode, setViewProjection } from "../../app/view";
import { mapPlugin } from "../../plugins/map";
import { PluginCornerItems } from "./PluginCornerItems";
import { PluginBackgrounds } from "./PluginBackgrounds";
import { usePluginHost } from "./usePluginHost";
import { fakePluginLayers } from "../../app/fake-plugin-layers";
import { fakePluginTools, fakePluginUnits } from "../../app/fake-plugin-tools";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLUGINS = [mapPlugin];

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function shownMap({ hasPointCloud, layerPanelOpen = false }: { hasPointCloud: boolean; layerPanelOpen?: boolean }) {
  const view = createViewContext();
  const renderer = fakeViewRenderer();
  attachViewRenderer(view, renderer);
  view.pointCloud.set(hasPointCloud);
  const container = document.createElement("div");
  function Shell() {
    const host = usePluginHost(PLUGINS, { reportError: () => {}, view, layers: fakePluginLayers(), tools: fakePluginTools(), units: fakePluginUnits() });
    return (
      <>
        <PluginCornerItems host={host} layerPanelOpen={layerPanelOpen} sectionPanelOpen={false} />
        <PluginBackgrounds host={host} />
      </>
    );
  }
  root = createRoot(container);
  act(() => root!.render(<Shell />));
  const button = container.querySelector("[data-testid=map-mode-button]") as HTMLButtonElement;
  return { view, renderer, container, button, press: () => act(() => button.click()) };
}

describe("the map plugin's button", () => {
  it("always shows a drawing of the view it switches to", () => {
    const { button, press } = shownMap({ hasPointCloud: true });
    const drawing = () => button.querySelector("[data-testid]")?.getAttribute("data-testid");
    expect([drawing(), button.title]).toEqual(["sketch-2d", "2D"]);
    press();
    expect([drawing(), button.title]).toEqual(["sketch-3d", "3D"]);
    press();
    expect([drawing(), button.title]).toEqual(["sketch-2d", "2D"]);
  });

  it("is named after the view it switches to", () => {
    const { button } = shownMap({ hasPointCloud: true });
    expect(button.textContent).toBe("2D");
    expect(button.getAttribute("aria-label")).toBe("2D");
  });

  it("cannot be pressed without a point cloud, and says why", () => {
    const { button } = shownMap({ hasPointCloud: false });
    expect(button.disabled).toBe(true);
    expect(button.title).toContain("点群を開くと");
  });

  it("can go back to 3D after the last layer was removed on the map", () => {
    const { view, button, press } = shownMap({ hasPointCloud: true });
    press();
    act(() => view.pointCloud.set(false));
    expect(button.disabled).toBe(false);
    press();
    expect(isMapMode(view.map.get())).toBe(false);
  });

  it("shows the map drawing again when another command left the map", () => {
    const { view, button, press } = shownMap({ hasPointCloud: true });
    press();
    act(() => setViewProjection(view, "perspective"));
    expect(button.title).toBe("2D");
  });

  it("gives way to the open layer panel on a narrow screen", () => {
    const { button } = shownMap({ hasPointCloud: true, layerPanelOpen: true });
    expect(button.closest(".max-md\\:hidden")).not.toBeNull();
  });
});

describe("the map's button in the layer panel", () => {
  it("offers only a switch, and says why it cannot be used when the points have no coordinate system", async () => {
    const { view, renderer, container } = shownMap({ hasPointCloud: false });
    renderer.shownMapAreas.mockReturnValue([{ minX: 0, minY: 0, maxX: 1, maxY: 1, unitsPerPixel: 1 }]);
    await act(async () => view.pointCloud.set(true));
    const button = container.querySelector("[data-testid=background-button]") as HTMLButtonElement;
    expect([button.getAttribute("role"), button.getAttribute("aria-checked"), button.disabled]).toEqual(["switch", "false", true]);
    expect(button.textContent).toContain("座標系が分からない");
  });
});
