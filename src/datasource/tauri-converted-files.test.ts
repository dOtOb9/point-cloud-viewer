import { beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ invoke: vi.fn(), convertFileSrc: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

import { listConvertedFiles, removeConvertedFiles } from "./tauri";

beforeEach(() => core.invoke.mockReset());

describe("converted files on the desktop", () => {
  it("reads the list that the backend answers", async () => {
    core.invoke.mockResolvedValue([{ id: "1/a.copc.laz", name: "a.copc.laz", size_bytes: 7, in_use: true }]);

    expect(await listConvertedFiles()).toEqual([{ id: "1/a.copc.laz", name: "a.copc.laz", sizeBytes: 7, inUse: true }]);
    expect(core.invoke).toHaveBeenCalledWith("list_converted_files");
  });

  it("sends the ids to remove", async () => {
    await removeConvertedFiles(["1/a.copc.laz"]);

    expect(core.invoke).toHaveBeenCalledWith("remove_converted_files", { ids: ["1/a.copc.laz"] });
  });
});
