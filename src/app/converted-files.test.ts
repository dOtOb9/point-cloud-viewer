import { describe, expect, it, vi } from "vitest";
import type { ConvertedFile } from "../datasource/api/converted-files";
import {
  createConvertedFilesContext,
  refreshConvertedFiles,
  removableFiles,
  removeConvertedFilesAndRefresh,
  totalSizeBytes,
} from "./converted-files";

const A: ConvertedFile = { id: "1/a.copc.laz", name: "a.copc.laz", sizeBytes: 10, inUse: false };
const OPEN: ConvertedFile = { id: "2/b.copc.laz", name: "b.copc.laz", sizeBytes: 5, inUse: true };

function contextWith(initial: ConvertedFile[]) {
  let files = initial;
  const remove = vi.fn(async (ids: string[]) => {
    files = files.filter((file) => !ids.includes(file.id));
  });
  const list = vi.fn(async () => files);
  const reportError = vi.fn();
  return { ctx: createConvertedFilesContext({ list, remove, reportError }), remove, list, reportError };
}

describe("converted files", () => {
  it("lists the files again after removing one", async () => {
    const { ctx, remove } = contextWith([A, OPEN]);
    await refreshConvertedFiles(ctx);
    expect(ctx.state.get()).toEqual({ files: [A, OPEN], error: null });

    await removeConvertedFilesAndRefresh(ctx, [A]);

    expect(remove).toHaveBeenCalledWith([A.id]);
    expect(ctx.state.get()).toEqual({ files: [OPEN], error: null });
  });

  it("shows why a removal was refused next to the current list until the next refresh", async () => {
    const { ctx, remove, reportError } = contextWith([A]);
    remove.mockRejectedValueOnce("別の変換またはツールの処理が進行中です");

    await removeConvertedFilesAndRefresh(ctx, [A]);

    expect(ctx.state.get()).toEqual({ files: [A], error: "別の変換またはツールの処理が進行中です" });
    expect(reportError).toHaveBeenCalledWith("別の変換またはツールの処理が進行中です", "storage");

    await refreshConvertedFiles(ctx);

    expect(ctx.state.get()).toEqual({ files: [A], error: null });
  });

  it("clears the refusal when the next removal succeeds", async () => {
    const { ctx, remove } = contextWith([A]);
    remove.mockRejectedValueOnce("busy");
    await removeConvertedFilesAndRefresh(ctx, [A]);

    await removeConvertedFilesAndRefresh(ctx, [A]);

    expect(ctx.state.get()).toEqual({ files: [], error: null });
  });

  it("reports a failure to list and keeps the previous list", async () => {
    const { ctx, list, reportError } = contextWith([A]);
    await refreshConvertedFiles(ctx);
    list.mockRejectedValueOnce(new Error("cannot read"));

    await refreshConvertedFiles(ctx);

    expect(ctx.state.get()).toEqual({ files: [A], error: "cannot read" });
    expect(reportError).toHaveBeenCalledWith("cannot read", "storage");
  });

  it("leaves the files of open layers out of what can be removed", () => {
    expect(removableFiles([A, OPEN])).toEqual([A]);
    expect(totalSizeBytes([A, OPEN])).toBe(15);
  });
});
