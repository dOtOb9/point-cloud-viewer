import { describe, expect, it, vi } from "vitest";
import type { SelectedLayer } from "../../plugin-api";
import { NOTHING_TO_EXPORT_TITLE } from "./labels";
import { exportableLayer, initialExportModel, updateExport, type ExportEffects } from "./model";

const cloud: SelectedLayer = { id: "layer-1", name: "site.laz", kind: "pointCloud" };
const exported = vi.fn();
const effects: ExportEffects = { exportPointCloud: exported };

describe("the export button", () => {
  it.each([
    ["no layer", null],
    ["a measurement", { ...cloud, kind: "measurement" as const }],
    ["a layer still being converted", { ...cloud, kind: "preview" as const }],
  ])("cannot be used with %s, and a click does nothing", (_name, selected) => {
    const model = initialExportModel(selected);

    expect(exportableLayer(model)).toBeNull();
    expect(updateExport(model, { type: "ribbonClicked" }, effects)).toEqual([model, []]);
    expect(exported).not.toHaveBeenCalled();
  });

  it("asks for the export of the layer selected last", () => {
    const [model] = updateExport(initialExportModel(null), { type: "selectionChanged", selected: cloud }, effects);

    const [, asked] = updateExport(model, { type: "ribbonClicked" }, effects);

    expect(asked).toHaveLength(1);
    expect(exported).toHaveBeenCalledWith("layer-1");
  });

  it("says which layers cannot be exported", () => {
    expect(NOTHING_TO_EXPORT_TITLE).toContain("点群のレイヤーを選ぶと書き出せます");
    expect(NOTHING_TO_EXPORT_TITLE).toContain("計測のレイヤー");
    expect(NOTHING_TO_EXPORT_TITLE).toContain("変換が終わっていないレイヤー");
  });
});
