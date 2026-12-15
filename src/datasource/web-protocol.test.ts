import { describe, expect, it } from "vitest";
import {
  buildConvertCancelRequest,
  buildConvertMultiStartRequest,
  buildConvertStartRequest,
  buildExtractStartRequest,
  buildDtmStartRequest,
  buildFilterStartRequest,
  buildThinStartRequest,
  buildRasterPreviewCloseRequest,
  buildRasterPreviewOpenRequest,
  buildRasterPreviewRenderRequest,
  buildRasterStartRequest,
  buildToolMergeStartRequest,
  buildOpenFileRequest,
  buildOpenUrlRequest,
  buildPointFileConvertStartRequest,
  buildReadNodeRequest,
  classifyOpenPath,
  DEFAULT_MAX_POINTS_PER_NODE,
  makeFileKey,
} from "./web-protocol";

describe("classifyOpenPath", () => {
  it("makeFileKeyが作るキーをfile種別として分類する", () => {
    const key = makeFileKey(3);
    expect(key).toBe("file:3");
    expect(classifyOpenPath(key)).toEqual({ kind: "file", fileKey: "file:3" });
  });

  it("http(s)のURLをurl種別として分類する", () => {
    expect(classifyOpenPath("https://example.com/a.copc.laz")).toEqual({
      kind: "url",
      url: "https://example.com/a.copc.laz",
    });
    expect(classifyOpenPath("http://example.com/a.copc.laz")).toEqual({
      kind: "url",
      url: "http://example.com/a.copc.laz",
    });
  });
});

describe("makeFileKey", () => {
  it("連番ごとに異なるキーを作る(登録したFileの取り違えを防ぐ)", () => {
    expect(makeFileKey(0)).toBe("file:0");
    expect(makeFileKey(1)).toBe("file:1");
    expect(makeFileKey(0)).not.toBe(makeFileKey(1));
  });
});

describe("buildOpenFileRequest / buildOpenUrlRequest / buildReadNodeRequest", () => {
  it("openリクエスト(file)を組み立てる", () => {
    const file = new File([new Uint8Array([1, 2, 3])], "test.copc.laz");
    const req = buildOpenFileRequest(7, 3, file);
    expect(req).toEqual({ type: "open", id: 7, cloudId: 3, source: { kind: "file", file } });
  });

  it("openリクエスト(url)を組み立てる", () => {
    const req = buildOpenUrlRequest(8, 4, "https://example.com/x.copc.laz");
    expect(req).toEqual({
      type: "open",
      id: 8,
      cloudId: 4,
      source: { kind: "url", url: "https://example.com/x.copc.laz" },
    });
  });

  it("readNodeリクエストを組み立てる(世代番号込み。ファイル切り替え時の不具合の修正)", () => {
    const req = buildReadNodeRequest(9, "2-1-0-1", 3);
    expect(req).toEqual({ type: "readNode", id: 9, key: "2-1-0-1", generation: 3 });
  });
});

describe("buildConvertStartRequest / buildConvertCancelRequest", () => {
  it("既定のmaxPointsPerNodeでconvertStartリクエストを組み立てる", () => {
    const file = new File([new Uint8Array([1, 2, 3])], "raw.laz");
    const req = buildConvertStartRequest(10, file, false);
    expect(req).toEqual({
      type: "convertStart",
      id: 10,
      file,
      maxPointsPerNode: DEFAULT_MAX_POINTS_PER_NODE,
      isMobile: false,
      previewPointCap: null,
    });
  });

  it("carries the preview point cap the worker builds the preview with", () => {
    const file = new File([new Uint8Array([1])], "raw.las");
    expect(buildConvertStartRequest(14, file, false, DEFAULT_MAX_POINTS_PER_NODE, 840_000).previewPointCap).toBe(840_000);
  });

  it("maxPointsPerNodeを明示的に指定できる", () => {
    const file = new File([new Uint8Array([1])], "raw.las");
    const req = buildConvertStartRequest(11, file, false, 5_000);
    expect(req.maxPointsPerNode).toBe(5_000);
  });

  it("isMobileをそのまま伝える(M4-11: モバイルでは展開用Workerの数を抑える)", () => {
    const file = new File([new Uint8Array([1])], "raw.las");
    const req = buildConvertStartRequest(13, file, true);
    expect(req.isMobile).toBe(true);
  });

  it("convertCancelリクエストを組み立てる", () => {
    const req = buildConvertCancelRequest(12);
    expect(req).toEqual({ type: "convertCancel", id: 12 });
  });
});

describe("buildConvertMultiStartRequest", () => {
  it("複数のFileをまとめたconvertMultiStartリクエストを組み立てる", () => {
    const files = [
      new File([new Uint8Array([1])], "a.las"),
      new File([new Uint8Array([2])], "b.laz"),
    ];
    const req = buildConvertMultiStartRequest(30, files, false);
    expect(req).toEqual({
      type: "convertMultiStart",
      id: 30,
      files,
      maxPointsPerNode: DEFAULT_MAX_POINTS_PER_NODE,
      isMobile: false,
    });
  });

  it("isMobile・maxPointsPerNodeを明示的に指定できる", () => {
    const files = [new File([new Uint8Array([1])], "a.las")];
    const req = buildConvertMultiStartRequest(31, files, true, 5_000);
    expect(req.isMobile).toBe(true);
    expect(req.maxPointsPerNode).toBe(5_000);
  });
});

describe("buildPointFileConvertStartRequest", () => {
  it("pointFileConvertStartリクエストを組み立てる", () => {
    const file = new File([new Uint8Array([1, 2, 3])], "cloud.pcd");
    const req = buildPointFileConvertStartRequest(20, [file], ["pcd"], false);
    expect(req).toEqual({
      type: "pointFileConvertStart",
      id: 20,
      files: [file],
      formats: ["pcd"],
      maxPointsPerNode: DEFAULT_MAX_POINTS_PER_NODE,
      isMobile: false,
    });
  });

  it("passes the formats through (PLY and E57 use the same request)", () => {
    const file = new File([new Uint8Array([1])], "scan.e57");
    expect(buildPointFileConvertStartRequest(22, [file], ["e57"], false).formats).toEqual(["e57"]);
    expect(buildPointFileConvertStartRequest(23, [file], ["ply"], false).formats).toEqual(["ply"]);
  });

  it("carries several files with one format each (M4-17 merge, LAS/LAZ included)", () => {
    const files = [new File([new Uint8Array([1])], "a.las"), new File([new Uint8Array([1])], "b.ply")];
    const req = buildPointFileConvertStartRequest(24, files, ["lasLaz", "ply"], false);
    expect(req.files).toEqual(files);
    expect(req.formats).toEqual(["lasLaz", "ply"]);
  });

  it("isMobileとmaxPointsPerNodeを明示的に指定できる", () => {
    const file = new File([new Uint8Array([1])], "cloud.pcd");
    const req = buildPointFileConvertStartRequest(21, [file], ["pcd"], true, 5_000);
    expect(req.isMobile).toBe(true);
    expect(req.maxPointsPerNode).toBe(5_000);
  });
});

describe("点群ツールのリクエスト(L2-C)", () => {
  it("extractStartに条件とラベルを載せる", () => {
    const file = new File([new Uint8Array([1])], "a.copc.laz");
    const filter = {
      kind: "orientedBox" as const,
      center: [1, 2, 3] as [number, number, number],
      axes: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ] as [[number, number, number], [number, number, number], [number, number, number]],
      halfExtents: [1, 1, 1] as [number, number, number],
    };
    expect(buildExtractStartRequest(5, file, filter, "抽出: a")).toEqual({
      type: "extractStart",
      id: 5,
      file,
      filter,
      label: "抽出: a",
    });
  });

  it("thinStart / filterStartに指定とラベルを載せる (G3)", () => {
    const file = new File([new Uint8Array([1])], "a.copc.laz");
    const thin = { kind: "grid", size: 1, keep: "lowest" } as const;
    expect(buildThinStartRequest(6, file, thin, "間引き: a")).toEqual({
      type: "thinStart",
      id: 6,
      file,
      request: thin,
      label: "間引き: a",
    });
    const filter = { kind: "sor", k: 8, nSigma: 2, searchRadius: 5 } as const;
    expect(buildFilterStartRequest(7, file, filter, "フィルタ: a")).toEqual({
      type: "filterStart",
      id: 7,
      file,
      request: filter,
      label: "フィルタ: a",
    });
  });

  it("rasterStartにファイルと設定を載せる (G1)", () => {
    const file = new File([new Uint8Array([1])], "a.copc.laz");
    const options = { cellSize: 2, value: "zMean", groundOnly: true, tiff: "colored", range: [1, 9] } as const;
    expect(buildRasterStartRequest(4, file, { ...options, range: [1, 9] })).toEqual({
      type: "rasterStart",
      id: 4,
      file,
      options,
    });
  });

  it("ラスタ化のプレビューの要求にファイル・設定・セッションを載せる (G1)", () => {
    const file = new File([new Uint8Array([1])], "a.copc.laz");
    const request = { cellSize: 2, value: "count", groundOnly: false } as const;
    expect(buildRasterPreviewOpenRequest(5, file)).toEqual({ type: "rasterPreviewOpen", id: 5, file });
    expect(buildRasterPreviewRenderRequest(6, 5, request)).toEqual({ type: "rasterPreviewRender", id: 6, sessionId: 5, options: request });
    expect(buildRasterPreviewCloseRequest(7, 5)).toEqual({ type: "rasterPreviewClose", id: 7, sessionId: 5 });
  });

  it("DTM の要求にファイル・設定・名前を載せる (G1-T15)", () => {
    const file = new File([new Uint8Array([1])], "a.copc.laz");
    const request = {
      csf: { clothResolution: 0.5, rigidness: 3, timeStep: 0.65, classThresholdUpper: 0.1, classThresholdLower: 1, iterations: 500, slopeSmooth: true, hdiff: 0.3, convergenceThreshold: 0.005 },
      cellSize: 0.5,
      output: { geotiff: true, landxml: true, tiff: "colored", unit: "meter" },
      displayUnit: { symbol: "m", fileUnitsPerDisplayUnit: 1 },
    } as const;
    expect(buildDtmStartRequest(9, file, request, "DTM: a.copc.laz")).toEqual({ type: "dtmStart", id: 9, file, request, label: "DTM: a.copc.laz" });
  });

  it("toolMergeStartに複数ファイルを載せる", () => {
    const a = new File([new Uint8Array([1])], "a.copc.laz");
    const b = new File([new Uint8Array([2])], "b.copc.laz");
    expect(buildToolMergeStartRequest(6, [a, b], false, "合成")).toEqual({
      type: "toolMergeStart",
      id: 6,
      files: [a, b],
      isMobile: false,
      label: "合成",
    });
  });
});
