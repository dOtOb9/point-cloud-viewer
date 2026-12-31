import { afterEach, describe, expect, it, vi } from "vitest";
import { TauriSource } from "../tauri/tauri";
import { createWebFiles } from "../web/web-files";
import type { Processing } from "../web/web-processing";
import { webToolsOf } from "../web/web-tools";

const invoke = vi.fn<(command: string, args?: unknown) => Promise<unknown>>();
const save = vi.fn<(options: unknown) => Promise<string | null>>();
const startDownload = vi.fn<(url: string, fileName: string) => void>();

vi.mock("@tauri-apps/api/core", () => ({ invoke: (command: string, args?: unknown) => invoke(command, args), convertFileSrc: () => "" }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: (options: unknown) => save(options) }));
vi.mock("../web/download", () => ({ startDownload: (url: string, fileName: string) => startDownload(url, fileName) }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  invoke.mockReset();
  save.mockReset();
  startDownload.mockReset();
});

const cloud = { path: "key-1", cloudId: 4, fileName: "site.copc.laz" };

describe("the desktop export", () => {
  it("asks for the place with the suggested name and gives the backend the number of the open cloud, not a path", async () => {
    save.mockResolvedValue("D:/out.copc.laz");
    invoke.mockResolvedValue(undefined);
    const { tools } = new TauriSource();

    const destination = await tools.choosePointCloudDestination("site.copc.laz");
    await tools.exportPointCloud(cloud, destination!, {});

    expect(save).toHaveBeenCalledWith({ defaultPath: "site.copc.laz", filters: [{ name: "COPC", extensions: ["laz"] }] });
    expect(invoke.mock.calls).toEqual([["export_point_cloud", { generation: 4, destination: "D:/out.copc.laz" }]]);
  });

  it("gives the Windows dialog an extension without a dot, so that .copc.laz is not added to the name again", async () => {
    save.mockResolvedValue(null);

    await new TauriSource().tools.choosePointCloudDestination("site.copc.laz");

    const { filters } = save.mock.calls[0]?.[0] as { filters: { extensions: string[] }[] };
    expect(filters.flatMap((filter) => filter.extensions).filter((extension) => extension.includes("."))).toEqual([]);
  });

  it("passes the document chosen on Android to the backend as it is", async () => {
    save.mockResolvedValue("content://documents/document/37");
    invoke.mockResolvedValue(undefined);
    const { tools } = new TauriSource();

    const destination = await tools.choosePointCloudDestination("site.copc.laz");
    await tools.exportPointCloud(cloud, destination!, {});

    expect(invoke).toHaveBeenCalledWith("export_point_cloud", { generation: 4, destination: "content://documents/document/37" });
  });

  it("refuses to write without a chosen file", async () => {
    await expect(new TauriSource().tools.exportPointCloud(cloud, { kind: "download" }, {})).rejects.toThrow("保存先が選ばれていません");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("gives no destination when the dialog is closed", async () => {
    save.mockResolvedValue(null);

    expect(await new TauriSource().tools.choosePointCloudDestination("site.copc.laz")).toBeNull();
  });
});

describe("the web export", () => {
  function webToolsFor(file: File) {
    const webFiles = createWebFiles();
    const path = webFiles.register(file);
    return { tools: webToolsOf({} as Processing, webFiles), cloud: { ...cloud, path } };
  }

  it("downloads the open File itself and revokes its URL afterwards", async () => {
    vi.useFakeTimers();
    const file = new File(["points"], "opened.laz");
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:made");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const readAll = vi.spyOn(file, "arrayBuffer");
    const { tools, cloud } = webToolsFor(file);

    await tools.exportPointCloud(cloud, (await tools.choosePointCloudDestination("site.copc.laz"))!, {});

    expect(create).toHaveBeenCalledWith(file);
    expect(startDownload).toHaveBeenCalledWith("blob:made", "site.copc.laz");
    expect(readAll).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith("blob:made");
  });

  it("reports a File that can no longer be read and downloads nothing", async () => {
    const file = new File(["points"], "opened.laz");
    vi.spyOn(file, "slice").mockReturnValue({ arrayBuffer: () => Promise.reject(new Error("NotReadableError")) } as Blob);
    const { tools, cloud } = webToolsFor(file);

    await expect(tools.exportPointCloud(cloud, { kind: "download" }, {})).rejects.toThrow("書き出す点群を読めませんでした: NotReadableError");
    expect(startDownload).not.toHaveBeenCalled();
  });
});
