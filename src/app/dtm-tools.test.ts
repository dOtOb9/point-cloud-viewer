import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DtmInfo, DtmRequest, DtmResult } from "../datasource/api/dtm";
import type { ColorMode } from "../renderer/colormap";
import type { ViewerLayer } from "../state/layers";
import { fakeDataSource } from "./fake-data-source";
import { makeDtm, saveDtmFile, type PointCloudToolsContext } from "./point-cloud-tools";
import { CSF_PRESETS_METRES } from "./csf-params";

const tools = {
  dtmCopc: vi.fn(),
  saveDtmFile: vi.fn(async () => {}),
};

beforeEach(() => vi.clearAllMocks());

const REQUEST: DtmRequest = {
  csf: CSF_PRESETS_METRES.standard,
  cellSize: 0.5,
  output: { geotiff: true, landxml: false, tiff: "colored", unit: "meter" },
  displayUnit: { symbol: "m", fileUnitsPerDisplayUnit: 1 },
};

const INFO: DtmInfo = {
  cellSize: 0.5,
  width: 100,
  height: 80,
  tinPoints: 5000,
  tinTriangles: 9900,
  groundPoints: 20000,
  geotiff: { fileName: "地形-dtm.tif", path: "C:/tmp/pcv-tools/x.tif", downloadUrl: null },
  landxml: null,
};

const OK: DtmResult = { outputPath: "out.copc.laz", pointCount: 30000, warnings: [], dtm: INFO };

function pointCloudLayer(id: string, name: string): ViewerLayer {
  return { id, name, cloudId: 0, sourcePath: `${id}.copc.laz`, visible: true, info: {} } as unknown as ViewerLayer;
}

function measureLayer(id: string): ViewerLayer {
  return { id, name: "計測", visible: true, kind: "measure" } as unknown as ViewerLayer;
}

function makeHarness(layers: ViewerLayer[]) {
  const errors: Array<[string, string | undefined]> = [];
  const opened: Array<[string, string]> = [];
  const hidden: string[] = [];
  const progresses: unknown[] = [];
  const dtmSet: Array<[string, DtmInfo]> = [];
  const colorModes: Array<[string, ColorMode]> = [];
  const ctx: PointCloudToolsContext = {
    getSource: () => fakeDataSource(tools),
    getLayersState: () => ({ layers, selectedLayerId: layers[0]?.id ?? null }),
    getViewUp: () => [0, 0, 1],
    getExtraSelectedIds: () => [],
    getTempDir: () => null,
    isMobile: false,
    addOpenedLayer: async (path, name) => {
      opened.push([path, name]);
      return { layerId: "new-layer" };
    },
    setSectionLine: () => {},
    setLayerDtm: (id, dtm) => dtmSet.push([id, dtm]),
    setLayerColorMode: (id, mode) => colorModes.push([id, mode]),
    focusLayer: () => {},
    setLayerVisible: (id, visible) => {
      if (!visible) hidden.push(id);
    },
    setStatus: () => {},
    setToolProgress: (p) => progresses.push(p),
    reportError: (message, src) => errors.push([message, src]),
    toolLock: { running: false },
  };
  return { ctx, errors, opened, hidden, progresses, dtmSet, colorModes };
}

describe("makeDtm", () => {
  it("opens 地表 - name, hides the source, keeps the DTM on the new layer and colours it by class", async () => {
    tools.dtmCopc.mockResolvedValueOnce(OK);
    const h = makeHarness([pointCloudLayer("a", "地形")]);
    await makeDtm(h.ctx, "a", REQUEST);
    expect(tools.dtmCopc).toHaveBeenCalledWith("a.copc.laz", REQUEST, expect.anything());
    expect(h.opened).toEqual([["out.copc.laz", "地表 - 地形"]]);
    expect(h.hidden).toEqual(["a"]);
    expect(h.dtmSet).toEqual([["new-layer", INFO]]);
    expect(h.colorModes).toEqual([["new-layer", "classification"]]);
    expect(h.errors).toEqual([]);
    expect(h.progresses[0]).toEqual({ title: "DTM（地形）", pointsRead: 0, totalPoints: 0, showAsPercent: true });
    expect(h.ctx.toolLock.running).toBe(false);
  });

  it("shows the progress as a percentage", async () => {
    tools.dtmCopc.mockImplementationOnce(async (_path, _request, options) => {
      options.onProgress({ pointsRead: 400, totalPoints: 1000 });
      return OK;
    });
    const h = makeHarness([pointCloudLayer("a", "地形")]);
    await makeDtm(h.ctx, "a", REQUEST);
    expect(h.progresses).toEqual([
      { title: "DTM（地形）", pointsRead: 0, totalPoints: 0, showAsPercent: true },
      { title: "DTM（地形）", pointsRead: 400, totalPoints: 1000, showAsPercent: true },
      null,
    ]);
  });

  it("a failure goes to the error log and the source stays visible", async () => {
    tools.dtmCopc.mockRejectedValueOnce(new Error("布の粒子が 50.0 百万個必要で、上限を超えます"));
    const h = makeHarness([pointCloudLayer("a", "地形")]);
    await makeDtm(h.ctx, "a", REQUEST);
    expect(h.errors).toEqual([["布の粒子が 50.0 百万個必要で、上限を超えます", "tool"]]);
    expect(h.opened).toEqual([]);
    expect(h.hidden).toEqual([]);
    expect(h.dtmSet).toEqual([]);
    expect(h.colorModes).toEqual([]);
    expect(h.ctx.toolLock.running).toBe(false);
  });

  it("a cancel is reported with the tool title and the source stays visible", async () => {
    tools.dtmCopc.mockRejectedValueOnce(new Error("キャンセルされた"));
    const h = makeHarness([pointCloudLayer("a", "地形")]);
    await makeDtm(h.ctx, "a", REQUEST);
    expect(h.errors).toEqual([["DTM（地形）をキャンセルしました", "tool"]]);
    expect(h.hidden).toEqual([]);
    expect(h.opened).toEqual([]);
    expect(h.dtmSet).toEqual([]);
  });

  it("refuses a layer that is not a point cloud, or does not exist", async () => {
    const h = makeHarness([measureLayer("m")]);
    await makeDtm(h.ctx, "m", REQUEST);
    await makeDtm(h.ctx, "missing", REQUEST);
    expect(h.errors).toEqual([
      ["点群のレイヤーを選んでください", "tool"],
      ["点群のレイヤーを選んでください", "tool"],
    ]);
    expect(tools.dtmCopc).not.toHaveBeenCalled();
  });
});

describe("saveDtmFile", () => {
  const file = INFO.geotiff as NonNullable<DtmInfo["geotiff"]>;

  it("hands the file and its kind to the data source", async () => {
    const h = makeHarness([]);
    await saveDtmFile(h.ctx, file, "geotiff");
    await saveDtmFile(h.ctx, { fileName: "a-dtm.xml", path: "C:/tmp/pcv-tools/y.xml", downloadUrl: null }, "landxml");
    expect(tools.saveDtmFile.mock.calls).toEqual([
      [file, "geotiff"],
      [{ fileName: "a-dtm.xml", path: "C:/tmp/pcv-tools/y.xml", downloadUrl: null }, "landxml"],
    ]);
    expect(h.errors).toEqual([]);
  });

  it("a failed copy goes to the error log", async () => {
    tools.saveDtmFile.mockRejectedValueOnce(new Error("ファイルを保存できませんでした"));
    const h = makeHarness([]);
    await saveDtmFile(h.ctx, file, "geotiff");
    expect(h.errors).toEqual([["ファイルを保存できませんでした", "tool"]]);
  });
});
