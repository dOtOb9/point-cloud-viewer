// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { fakeViewRenderer } from "../../app/fake-view-renderer";
import { attachViewRenderer, createViewContext, isMapMode } from "../../app/view";
import { MapModeButton } from "./MapModeButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function shownButton({ hasPointCloud }: { hasPointCloud: boolean }) {
  const view = createViewContext();
  const renderer = fakeViewRenderer();
  attachViewRenderer(view, renderer);
  view.pointCloud.set(hasPointCloud);
  const container = document.createElement("div");
  act(() => createRoot(container).render(<MapModeButton view={view} layerPanelOpen={false} />));
  const button = container.querySelector("button") as HTMLButtonElement;
  return { view, renderer, button, press: () => act(() => button.click()) };
}

describe("the button that switches between the map and 3D", () => {
  it("always shows a drawing of the view it switches to", () => {
    const { button, press } = shownButton({ hasPointCloud: true });
    const drawing = () => button.querySelector("svg")?.getAttribute("data-testid");
    expect([drawing(), button.title]).toEqual(["map-sketch", "地図"]);
    press();
    expect([drawing(), button.title]).toEqual(["terrain-sketch", "3D"]);
    press();
    expect([drawing(), button.title]).toEqual(["map-sketch", "地図"]);
  });

  it("has no text on it, only a name for screen readers", () => {
    const { button } = shownButton({ hasPointCloud: true });
    expect(button.textContent).toBe("");
    expect(button.getAttribute("aria-label")).toBe("地図");
  });

  it("cannot be pressed without a point cloud, and says why", () => {
    const { button } = shownButton({ hasPointCloud: false });
    expect(button.disabled).toBe(true);
    expect(button.title).toContain("点群を開くと");
  });

  it("can go back to 3D after the last layer was removed on the map", () => {
    const { view, button, press } = shownButton({ hasPointCloud: true });
    press();
    act(() => view.pointCloud.set(false));
    expect(button.disabled).toBe(false);
    press();
    expect(isMapMode(view.map.get())).toBe(false);
  });
});
