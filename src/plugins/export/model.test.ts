import { describe, expect, it, vi } from "vitest";
import type { SelectedLayer } from "../../plugin-api";
import { exportDisabledTitle } from "./labels";
import { exportableLayer, initialExportModel, updateExport, type ExportEffects } from "./model";

const cloud: SelectedLayer = { id: "layer-1", name: "site.laz", kind: "pointCloud" };
const exported = vi.fn();
const effects: ExportEffects = { exportPointCloud: exported };

describe("the export button", () => {
  it.each([
    ["no layer", true, null],
    ["a measurement", true, { ...cloud, kind: "measurement" as const }],
    ["a layer still being converted", true, { ...cloud, kind: "preview" as const }],
    ["a point cloud on a platform that cannot export", false, cloud],
  ])("cannot be used with %s, and a click does nothing", (_name, supported, selected) => {
    const model = initialExportModel(supported, selected);

    expect(exportableLayer(model)).toBeNull();
    expect(updateExport(model, { type: "ribbonClicked" }, effects)).toEqual([model, []]);
    expect(exported).not.toHaveBeenCalled();
  });

  it("asks for the export of the layer selected last", () => {
    const [model] = updateExport(initialExportModel(true, null), { type: "selectionChanged", selected: cloud }, effects);

    const [, asked] = updateExport(model, { type: "ribbonClicked" }, effects);

    expect(asked).toHaveLength(1);
    expect(exported).toHaveBeenCalledWith("layer-1");
  });

  it("gives the reason that fits the platform when it is disabled", () => {
    expect(exportDisabledTitle(false)).toBe("Android 版は、点群の書き出しに対応していません");
    expect(exportDisabledTitle(true)).toContain("点群のレイヤーを選ぶと書き出せます");
    expect(exportDisabledTitle(true)).toContain("計測のレイヤー");
    expect(exportDisabledTitle(true)).toContain("変換が終わっていないレイヤー");
  });
});
