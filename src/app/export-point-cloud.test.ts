import { describe, expect, it, vi } from "vitest";
import type { PointCloudToolBackend } from "../datasource/api/DataSource";
import { fakeDataSource } from "./fake-data-source";
import { exportPointCloudLayer } from "./export-point-cloud";
import type { PointCloudToolsContext, ToolProgressState } from "./point-cloud-tools";
import { makeMeasureLayer, type ViewerLayer } from "../state/layers";
import type { Measurement } from "../state/measure";

const measurement: Measurement = { kind: "distance", points: [[0, 0, 0]], up: [0, 0, 1] };

function layer(overrides: Partial<ViewerLayer> = {}): ViewerLayer {
  return {
    ...makeMeasureLayer("layer-1", "カット - site.laz", measurement, null),
    measurement: undefined,
    cloudId: 7,
    sourcePath: "C:/work/cut.copc.laz",
    ...overrides,
  };
}

function setup(tools: Partial<PointCloudToolBackend>, layers: ViewerLayer[] = [layer()]) {
  const reported: string[] = [];
  const progress: (ToolProgressState | null)[] = [];
  const source = fakeDataSource(tools);
  const ctx = {
    getSource: () => source,
    getLayersState: () => ({ layers, selectedLayerId: layers[0]?.id ?? null }),
    getTempDir: () => null,
    isMobile: false,
    setToolProgress: (next: ToolProgressState | null) => progress.push(next),
    reportError: (message: string) => reported.push(message),
    toolLock: { running: false },
  } as unknown as PointCloudToolsContext;
  return { ctx, reported, progress };
}

const toFile = () => Promise.resolve({ kind: "file" as const, path: "D:/out.copc.laz" });

describe("exportPointCloudLayer", () => {
  it("sends the open cloud of the layer to the chosen place under a name made from the layer", async () => {
    const choose = vi.fn(toFile);
    const run = vi.fn<PointCloudToolBackend["exportPointCloud"]>(async () => {});
    const { ctx, reported } = setup({ choosePointCloudDestination: choose, exportPointCloud: run });

    await exportPointCloudLayer(ctx, "layer-1");

    expect(choose).toHaveBeenCalledWith("カット - site.copc.laz");
    expect(run.mock.calls[0]?.slice(0, 2)).toEqual([
      { path: "C:/work/cut.copc.laz", cloudId: 7, fileName: "カット - site.copc.laz" },
      { kind: "file", path: "D:/out.copc.laz" },
    ]);
    expect(reported).toEqual([]);
  });

  it("shows the progress of writing a file and takes it away at the end", async () => {
    const { ctx, progress } = setup({
      choosePointCloudDestination: toFile,
      exportPointCloud: async (_cloud, _destination, options) => options.onProgress?.({ pointsRead: 5, totalPoints: 10 }),
    });

    await exportPointCloudLayer(ctx, "layer-1");

    const title = "書き出し（カット - site.laz）";
    expect(progress).toEqual([
      { title, pointsRead: 0, totalPoints: 0, isExport: true },
      { title, pointsRead: 5, totalPoints: 10, isExport: true },
      null,
    ]);
  });

  it("shows no progress dialog for a download, which the browser carries out", async () => {
    const { ctx, progress } = setup({
      choosePointCloudDestination: async () => ({ kind: "download" }),
      exportPointCloud: async () => {},
    });

    await exportPointCloudLayer(ctx, "layer-1");

    expect(progress).toEqual([null]);
  });

  it("does nothing before the viewer is ready", async () => {
    const { ctx, reported, progress } = setup({});
    ctx.getSource = () => null;

    await exportPointCloudLayer(ctx, "layer-1");

    expect(reported).toEqual([]);
    expect(progress).toEqual([]);
  });

  it("writes nothing and reports nothing when the dialog for the place is closed", async () => {
    const { ctx, reported } = setup({ choosePointCloudDestination: async () => null });

    await exportPointCloudLayer(ctx, "layer-1");

    expect(reported).toEqual([]);
    expect(ctx.toolLock.running).toBe(false);
  });

  it("refuses while another tool is running, with the words the other tools use", async () => {
    const { ctx, reported } = setup({});
    ctx.toolLock.running = true;

    await exportPointCloudLayer(ctx, "layer-1");

    expect(reported).toEqual(["別の点群ツールを実行中です。終わってからやり直してください"]);
    expect(ctx.toolLock.running).toBe(true);
  });

  it("holds the lock while the dialog and the writing go on, and releases it", async () => {
    const held: boolean[] = [];
    const made = setup({
      choosePointCloudDestination: async () => {
        held.push(made.ctx.toolLock.running);
        return toFile();
      },
      exportPointCloud: async () => {
        held.push(made.ctx.toolLock.running);
      },
    });

    await exportPointCloudLayer(made.ctx, "layer-1");

    expect(held).toEqual([true, true]);
    expect(made.ctx.toolLock.running).toBe(false);
  });

  it("reports a failure with its own text", async () => {
    const { ctx, reported } = setup({
      choosePointCloudDestination: toFile,
      exportPointCloud: () => Promise.reject("ファイルを保存できませんでした (D:/out.copc.laz): 空き容量がありません"),
    });

    await exportPointCloudLayer(ctx, "layer-1");

    expect(reported).toEqual(["ファイルを保存できませんでした (D:/out.copc.laz): 空き容量がありません"]);
    expect(ctx.toolLock.running).toBe(false);
  });

  it("says that the export was cancelled", async () => {
    const { ctx, reported } = setup({ choosePointCloudDestination: toFile, exportPointCloud: () => Promise.reject("キャンセルされた") });

    await exportPointCloudLayer(ctx, "layer-1");

    expect(reported).toEqual(["書き出し（カット - site.laz）をキャンセルしました"]);
  });

  it("does not take a failure whose path mentions cancelling for a cancel", async () => {
    const message = "ファイルを保存できませんでした (D:/キャンセル分/out.copc.laz)";
    const { ctx, reported } = setup({ choosePointCloudDestination: toFile, exportPointCloud: () => Promise.reject(new Error(message)) });

    await exportPointCloudLayer(ctx, "layer-1");

    expect(reported).toEqual([message]);
  });

  it.each([
    ["a measurement", layer({ measurement })],
    ["a layer still being converted", layer({ provisional: true })],
    ["a layer without an open file", layer({ sourcePath: undefined })],
  ])("refuses %s", async (_name, refused) => {
    const { ctx, reported } = setup({}, [refused]);

    await exportPointCloudLayer(ctx, "layer-1");

    expect(reported).toEqual(["点群のレイヤーを選んでください"]);
  });
});

describe("exportPointCloudLayer with hidden classes", () => {
  const hiding = [layer({ hiddenClasses: 1n << 6n })];

  it("notes in the progress that the hidden points are exported too, without reporting an error", async () => {
    const { ctx, reported, progress } = setup(
      { choosePointCloudDestination: toFile, exportPointCloud: async (_c, _d, options) => options.onProgress?.({ pointsRead: 5, totalPoints: 10 }) },
      hiding,
    );
    await exportPointCloudLayer(ctx, "layer-1");
    const notes = ["「カット - site.laz」で隠している分類（6 建物）の点も、ツールの対象に含まれます"];
    expect(progress.map((p) => p?.notes)).toEqual([notes, notes, undefined]);
    expect(reported).toEqual([]);
  });

  it("says nothing when the save dialog is closed", async () => {
    const { ctx, reported, progress } = setup({ choosePointCloudDestination: async () => null }, hiding);
    await exportPointCloudLayer(ctx, "layer-1");
    expect(reported).toEqual([]);
    expect(progress).toEqual([null]);
  });
});
