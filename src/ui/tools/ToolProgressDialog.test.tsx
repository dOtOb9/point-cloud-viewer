// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PointCloudToolsContext } from "../../app/point-cloud-tools";
import type { PointCloudTools } from "../../state/usePointCloudTools";

const cancelTool = vi.fn();
vi.mock("../../app/point-cloud-tools", () => ({ cancelTool: (...args: unknown[]) => cancelTool(...args) }));

import { ToolProgressDialog } from "./ToolProgressDialog";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const tools: PointCloudTools = {
  toolProgress: { title: "断面", pointsRead: 5, totalPoints: 10 },
  toolContext: {} as PointCloudToolsContext,
};

function mount(onCollapse: () => void, shown: PointCloudTools = tools) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<ToolProgressDialog tools={shown} open onCollapse={onCollapse} />));
  return () => {
    act(() => root.unmount());
    container.remove();
  };
}

afterEach(() => cancelTool.mockClear());

describe("ToolProgressDialog", () => {
  it("Esc collapses without cancelling the tool", () => {
    const onCollapse = vi.fn();
    const cleanup = mount(onCollapse);
    const panel = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(panel).not.toBeNull();
    act(() => {
      panel?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(cancelTool).not.toHaveBeenCalled();
    cleanup();
  });

  it("shows an export as a percentage, without point counts or a note about cancelling", () => {
    const progress = { title: "書き出し（site.laz）", pointsRead: 1, totalPoints: 4, isExport: true };
    const cleanup = mount(() => {}, { ...tools, toolProgress: progress });
    const text = document.body.textContent ?? "";
    expect(text).toContain("点群を書き出しています");
    expect(text).toContain("書き出し（site.laz）");
    expect(text).toContain("書き出し中: 25.0%");
    expect(text).not.toContain("点（");
    expect(text).not.toContain("読み込み");
    expect(text).not.toContain("キャンセルは");
    expect(document.querySelector('[data-testid="tool-cancel"]')).not.toBeNull();
    cleanup();
  });

  it("shows the notes of a tool as plain text inside the dialog", () => {
    const progress = { title: "間引き", pointsRead: 0, totalPoints: 0, notes: ["地表の点も含まれます", "建物の点も含まれます"] };
    const cleanup = mount(() => {}, { ...tools, toolProgress: progress });
    const text = document.querySelector('[role="dialog"]')?.textContent ?? "";
    expect(text).toContain("地表の点も含まれます");
    expect(text).toContain("建物の点も含まれます");
    cleanup();
  });

  it("the cancel button cancels the tool", () => {
    const onCollapse = vi.fn();
    const cleanup = mount(onCollapse);
    const button = document.querySelector<HTMLButtonElement>('[data-testid="tool-cancel"]');
    act(() => button?.click());
    expect(cancelTool).toHaveBeenCalledTimes(1);
    expect(onCollapse).not.toHaveBeenCalled();
    cleanup();
  });
});
