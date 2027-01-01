import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SectionInfo, ViewerLayer } from "../state/layers";
import type { SectionGroundLine } from "../datasource/api/section-line";
import type { ExtractFilter, ToolResult } from "../datasource/api/tools";
import type { ViewerStatus } from "../state/viewer-status";
import type { ToolProgressState } from "./point-cloud-tools";
import { sectionLineRequestFor, UNKNOWN_UNIT_CSF_WARNING } from "./csf-params";
import { fakeDataSource } from "./fake-data-source";
import { ANOTHER_TOOL_IS_RUNNING_MESSAGE, cancelTool, computeSectionLine, extractFromLayer, hideSourceLayers, mergeSelectedLayers, type PointCloudToolsContext } from "./point-cloud-tools";

const tools = {
  extractToCopc: vi.fn(),
  computeSectionLine: vi.fn(),
  mergeCopcs: vi.fn(),
  cancel: vi.fn(),
};

beforeEach(() => vi.clearAllMocks());

const FILTER: ExtractFilter = { kind: "screenPolygon", viewProj: [], polygonNdc: [] };

const SECTION: SectionInfo = {
  a: [0, 0, 0],
  b: [10, 0, 0],
  up: [0, 0, 1],
  thickness: 1,
  sourceLayerId: "a",
  linePreset: "standard",
};

function pointCloudLayer(id: string, name: string, cloudId = 0): ViewerLayer {
  return { id, name, cloudId, sourcePath: `${id}.copc.laz`, visible: true, info: { crs: { horizontalUnitToMeter: 1, verticalUnitToMeter: 1 } } } as unknown as ViewerLayer;
}

interface Harness {
  ctx: PointCloudToolsContext;
  statuses: ViewerStatus[];
  errors: Array<[string, string | undefined]>;
  progresses: Array<ToolProgressState | null>;
  opened: Array<[string, string]>;
  focused: string[];
  hidden: string[];
  sectionLines: Array<[string, SectionGroundLine]>;
  setTempDir: (dir: string | null) => void;
}

function makeHarness(layers: ViewerLayer[], selectedLayerId: string | null, extraSelectedIds: string[] = []): Harness {
  const statuses: ViewerStatus[] = [];
  const errors: Array<[string, string | undefined]> = [];
  const progresses: Array<ToolProgressState | null> = [];
  const opened: Array<[string, string]> = [];
  const focused: string[] = [];
  const hidden: string[] = [];
  const sectionLines: Array<[string, SectionGroundLine]> = [];
  const source = fakeDataSource(tools);
  let tempDir: string | null = null;
  const ctx: PointCloudToolsContext = {
    getSource: () => source,
    getLayersState: () => ({ layers, selectedLayerId }),
    getViewUp: () => [0, 0, 1],
    getExtraSelectedIds: () => extraSelectedIds,
    getTempDir: () => tempDir,
    isMobile: false,
    addOpenedLayer: async (path, name) => {
      opened.push([path, name]);
      return { layerId: "new-layer" };
    },
    setSectionLine: (id, line) => sectionLines.push([id, line]),
    setLayerDtm: () => {},
    setLayerColorMode: () => {},
    focusLayer: (id) => focused.push(id),
    setLayerVisible: (id, visible) => {
      if (!visible) hidden.push(id);
    },
    setStatus: (s) => statuses.push(s),
    setToolProgress: (p) => progresses.push(p),
    reportError: (message, src) => errors.push([message, src]),
    toolLock: { running: false },
  };
  return { ctx, statuses, errors, progresses, opened, focused, hidden, sectionLines, setTempDir: (dir) => void (tempDir = dir) };
}

function result(warnings: string[] = []): ToolResult {
  return { outputPath: "out.copc.laz", warnings } as ToolResult;
}

describe("extractFromLayer", () => {
  it("adds the result as a new layer and sets the status ready", async () => {
    tools.extractToCopc.mockResolvedValueOnce(result());
    const h = makeHarness([pointCloudLayer("a", "地形")], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(h.opened).toEqual([["out.copc.laz", "カット - 地形"]]);
    expect(h.hidden).toEqual(["a"]);
    expect(h.statuses).toEqual([{ kind: "ready" }]);
    expect(h.errors).toEqual([]);
    expect(h.progresses[0]).toEqual({ title: "カット（地形）", pointsRead: 0, totalPoints: 0 });
    expect(h.progresses[h.progresses.length - 1]).toBeNull();
    expect(h.ctx.toolLock.running).toBe(false);
  });

  it("hands the temp folder to the data source and shows the tool's progress as it comes", async () => {
    tools.extractToCopc.mockImplementationOnce(async (_path, _filter, options) => {
      options.onProgress({ pointsRead: 3, totalPoints: 10 });
      return result();
    });
    const h = makeHarness([pointCloudLayer("a", "地形")], "a");
    h.setTempDir("D:/scratch");
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(tools.extractToCopc).toHaveBeenCalledWith("a.copc.laz", FILTER, expect.objectContaining({ tempDir: "D:/scratch" }));
    expect(h.progresses).toEqual([
      { title: "カット（地形）", pointsRead: 0, totalPoints: 0 },
      { title: "カット（地形）", pointsRead: 3, totalPoints: 10 },
      null,
    ]);
  });

  it("sends warnings to the error log but still opens the layer", async () => {
    tools.extractToCopc.mockResolvedValueOnce(result(["注意です"]));
    const h = makeHarness([pointCloudLayer("a", "地形")], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(h.errors).toEqual([["注意です", "tool"]]);
    expect(h.opened).toHaveLength(1);
  });

  it("sends the failure message as it is to the error log and adds no layer", async () => {
    tools.extractToCopc.mockRejectedValueOnce(new Error("読み込みに失敗"));
    const h = makeHarness([pointCloudLayer("a", "地形")], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "断面");
    expect(h.errors).toEqual([["読み込みに失敗", "tool"]]);
    expect(h.hidden).toEqual([]);
    expect(h.opened).toEqual([]);
    expect(h.statuses).toEqual([]);
    expect(h.progresses[h.progresses.length - 1]).toBeNull();
    expect(h.ctx.toolLock.running).toBe(false);
  });

  it("reports a cancellation with the tool title", async () => {
    tools.extractToCopc.mockRejectedValueOnce(new Error("変換をキャンセルしました"));
    const h = makeHarness([pointCloudLayer("a", "地形")], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(h.errors).toEqual([["カット（地形）をキャンセルしました", "tool"]]);
    expect(h.hidden).toEqual([]);
  });

  it("refuses to start while another tool runs, without touching the running one", async () => {
    const h = makeHarness([pointCloudLayer("a", "地形")], "a");
    h.ctx.toolLock.running = true;
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(h.errors).toEqual([["別の点群ツールを実行中です。終わってからやり直してください", "tool"]]);
    expect(tools.extractToCopc).not.toHaveBeenCalled();
    expect(h.ctx.toolLock.running).toBe(true);
    expect(h.progresses).toEqual([]);
  });

  it("refuses a layer that is not a point cloud", async () => {
    const h = makeHarness([], null);
    await extractFromLayer(h.ctx, "missing", FILTER, "カット");
    expect(h.errors).toEqual([["点群のレイヤーを選んでください", "tool"]]);
  });

  it("does not compute a section line when the tool fails", async () => {
    const section = SECTION;
    tools.extractToCopc.mockRejectedValueOnce(new Error("失敗"));
    const h = makeHarness([pointCloudLayer("a", "地形")], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "断面", [0, 1, 0], section);
    expect(tools.computeSectionLine).not.toHaveBeenCalled();
  });
});

describe("the section line after a cross section", () => {
  const LINE: SectionGroundLine = { points: new Float32Array([0, 1, 5, 2]), groundPoints: 10, cells: 100 };

  it("computes the line from the source layer and stores it on the new layer", async () => {
    tools.extractToCopc.mockResolvedValue(result());
    tools.computeSectionLine.mockResolvedValueOnce(LINE);
    const h = makeHarness([pointCloudLayer("a", "地形", 7)], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "断面", [0, 1, 0], SECTION);
    expect(tools.computeSectionLine).toHaveBeenCalledWith(
      7,
      { a: [0, 0, 0], b: [10, 0, 0], up: [0, 0, 1] },
      sectionLineRequestFor("standard", { horizontalToMeter: 1, verticalToMeter: 1 }).request,
      expect.anything(),
    );
    expect(h.sectionLines).toEqual([["new-layer", LINE]]);
    expect(h.errors).toEqual([]);
    expect(h.ctx.toolLock.running).toBe(false);
    expect(h.progresses[h.progresses.length - 1]).toBeNull();
  });

  it("sends the owner's metre values converted to the source layer's unit, and warns for an unknown unit", async () => {
    tools.extractToCopc.mockResolvedValue(result());
    tools.computeSectionLine.mockResolvedValue(LINE);
    const feet = pointCloudLayer("a", "地形", 7);
    (feet as unknown as { info: unknown }).info = { crs: { horizontalUnitToMeter: 0.3048, verticalUnitToMeter: 0.3048 } };
    const h = makeHarness([feet], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "断面", [0, 1, 0], SECTION);
    const sent = tools.computeSectionLine.mock.calls[0][2];
    expect(sent.csf.clothResolution).toBeCloseTo(0.5 / 0.3048, 9);
    expect(sent.csf.classThresholdLower).toBeCloseTo(1 / 0.3048, 9);
    expect(h.errors).toEqual([]);

    tools.computeSectionLine.mockClear();
    const unknown = pointCloudLayer("a", "地形", 7);
    (unknown as unknown as { info: unknown }).info = { crs: { horizontalUnitToMeter: null, verticalUnitToMeter: null } };
    const h2 = makeHarness([unknown], "a");
    await extractFromLayer(h2.ctx, "a", FILTER, "断面", [0, 1, 0], SECTION);
    expect(tools.computeSectionLine.mock.calls[0][2].csf.clothResolution).toBe(0.5);
    expect(h2.errors).toEqual([[UNKNOWN_UNIT_CSF_WARNING, "tool"]]);
  });

  it("shows the progress as a percentage in the tool progress state", async () => {
    tools.extractToCopc.mockResolvedValue(result());
    tools.computeSectionLine.mockImplementationOnce(async (_id, _line, _request, options) => {
      options.onProgress({ pointsRead: 250, totalPoints: 1000 });
      return LINE;
    });
    const h = makeHarness([pointCloudLayer("a", "地形", 7)], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "断面", [0, 1, 0], SECTION);
    expect(h.progresses).toContainEqual({
      title: "断面線の計算（地形）",
      pointsRead: 250,
      totalPoints: 1000,
      showAsPercent: true,
    });
  });

  it("reports a failure to the error log and keeps the panel without a line", async () => {
    tools.extractToCopc.mockResolvedValue(result());
    tools.computeSectionLine.mockRejectedValueOnce(new Error("断面線の範囲に点がありません"));
    const h = makeHarness([pointCloudLayer("a", "地形", 7)], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "断面", [0, 1, 0], SECTION);
    expect(h.errors).toEqual([["断面線の範囲に点がありません", "tool"]]);
    expect(h.sectionLines).toEqual([]);
    expect(h.ctx.toolLock.running).toBe(false);
  });

  it("reports a cancel with the tool title", async () => {
    tools.extractToCopc.mockResolvedValue(result());
    tools.computeSectionLine.mockRejectedValueOnce(new Error("キャンセルされた"));
    const h = makeHarness([pointCloudLayer("a", "地形", 7)], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "断面", [0, 1, 0], SECTION);
    expect(h.errors).toEqual([["断面線の計算（地形）をキャンセルしました", "tool"]]);
    expect(h.sectionLines).toEqual([]);
  });

  it("is refused with the same words while another tool runs", async () => {
    const h = makeHarness([pointCloudLayer("a", "地形", 7)], "a");
    h.ctx.toolLock.running = true;
    await computeSectionLine(h.ctx, "new-layer", SECTION);
    expect(h.errors).toEqual([["別の点群ツールを実行中です。終わってからやり直してください", "tool"]]);
    expect(tools.computeSectionLine).not.toHaveBeenCalled();
  });

  it("is not computed for a cut", async () => {
    tools.extractToCopc.mockResolvedValue(result());
    const h = makeHarness([pointCloudLayer("a", "地形")], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(tools.computeSectionLine).not.toHaveBeenCalled();
  });
});

describe("mergeSelectedLayers", () => {
  it("merges two selected layers into one new layer", async () => {
    tools.mergeCopcs.mockResolvedValueOnce(result());
    const h = makeHarness([pointCloudLayer("a", "A"), pointCloudLayer("b", "B")], "b", ["a", "b"]);
    await mergeSelectedLayers(h.ctx);
    expect(tools.mergeCopcs).toHaveBeenLastCalledWith(["a.copc.laz", "b.copc.laz"], expect.anything());
    expect(h.opened).toEqual([["out.copc.laz", "合成 (2)"]]);
    expect(h.hidden).toEqual(["a", "b"]);
    expect(h.statuses).toEqual([{ kind: "ready" }]);
  });

  it("hands both platform-only values (isMobile and the temp folder) to the merge of the data source", async () => {
    tools.mergeCopcs.mockResolvedValueOnce(result());
    const h = makeHarness([pointCloudLayer("a", "A"), pointCloudLayer("b", "B")], "b", ["a", "b"]);
    h.ctx.isMobile = true;
    h.setTempDir("D:/scratch");
    await mergeSelectedLayers(h.ctx);
    expect(tools.mergeCopcs).toHaveBeenLastCalledWith(
      ["a.copc.laz", "b.copc.laz"],
      expect.objectContaining({ isMobile: true, tempDir: "D:/scratch" }),
    );
  });

  it("asks for two or more layers", async () => {
    const h = makeHarness([pointCloudLayer("a", "A")], "a");
    await mergeSelectedLayers(h.ctx);
    expect(h.errors).toHaveLength(1);
    expect(h.opened).toEqual([]);
  });
});


describe("hideSourceLayers", () => {
  it("hides exactly the given layers", () => {
    const h = makeHarness([], null);
    hideSourceLayers(h.ctx, ["x", "y"]);
    expect(h.hidden).toEqual(["x", "y"]);
  });
});

describe("cancelTool", () => {
  it("asks the data source's tools to cancel", () => {
    const h = makeHarness([], null);
    cancelTool(h.ctx);
    expect(tools.cancel).toHaveBeenCalledTimes(1);
  });

  it("does nothing before a data source exists", () => {
    const h = makeHarness([], null);
    cancelTool({ ...h.ctx, getSource: () => null });
    expect(tools.cancel).not.toHaveBeenCalled();
  });
});

describe("tools on a layer with hidden classes", () => {
  const hiding = (id: string, name: string): ViewerLayer => ({ ...pointCloudLayer(id, name), hiddenClasses: (1n << 2n) | (1n << 6n) });
  const told = (name: string) => `「${name}」で隠している分類（2 地表、6 建物）の点も、ツールの対象に含まれます`;
  const notesOf = (h: ReturnType<typeof makeHarness>) => h.progresses.map((p) => p?.notes);

  it("notes in the progress that the hidden points are included, without reporting an error", async () => {
    tools.extractToCopc.mockImplementationOnce(async (_path, _filter, options) => {
      options.onProgress?.({ pointsRead: 5, totalPoints: 10 });
      return result();
    });
    const h = makeHarness([hiding("a", "地形")], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(notesOf(h)).toEqual([[told("地形")], [told("地形")], undefined]);
    expect(h.errors).toEqual([]);
  });

  it("names only the found classes when only one class is shown", async () => {
    tools.extractToCopc.mockResolvedValueOnce(result());
    const onlyGround = { ...pointCloudLayer("a", "地形"), foundClasses: (1n << 2n) | (1n << 6n), hiddenClasses: ~(1n << 2n) & ((1n << 256n) - 1n) };
    const h = makeHarness([onlyGround], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(notesOf(h)[0]).toEqual(["「地形」で隠している分類（6 建物）の点も、ツールの対象に含まれます"]);
  });

  it("notes each merged layer that hides classes, and not the others", async () => {
    tools.mergeCopcs.mockResolvedValueOnce(result());
    const h = makeHarness([hiding("a", "地形"), pointCloudLayer("b", "建物")], "a", ["a", "b"]);
    await mergeSelectedLayers(h.ctx);
    expect(notesOf(h)[0]).toEqual([told("地形")]);
  });

  it("notes it while the section line is computed from the source layer", async () => {
    tools.computeSectionLine.mockImplementationOnce(async (_id, _line, _request, options) => {
      options.onProgress?.({ pointsRead: 1, totalPoints: 2 });
      return { vertices: [] } as unknown as Awaited<ReturnType<typeof tools.computeSectionLine>>;
    });
    const h = makeHarness([hiding("a", "地形")], "a");
    await computeSectionLine(h.ctx, "b", { ...SECTION, sourceLayerId: "a" });
    expect(notesOf(h)).toEqual([[told("地形")], [told("地形")], undefined]);
  });

  it("adds no notes when every hidden class is shown again, and reports only that another tool is running", async () => {
    tools.extractToCopc.mockResolvedValueOnce(result());
    const h = makeHarness([{ ...pointCloudLayer("a", "地形"), hiddenClasses: 0n }], "a");
    await extractFromLayer(h.ctx, "a", FILTER, "カット");
    expect(h.progresses[0]).not.toHaveProperty("notes");

    const busy = makeHarness([hiding("a", "地形")], "a");
    busy.ctx.toolLock.running = true;
    await extractFromLayer(busy.ctx, "a", FILTER, "カット");
    expect(busy.errors).toEqual([[ANOTHER_TOOL_IS_RUNNING_MESSAGE, "tool"]]);
    expect(h.errors).toEqual([]);
  });
});
