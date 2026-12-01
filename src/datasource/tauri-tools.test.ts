import { beforeEach, describe, expect, it, vi } from "vitest";
import { TauriSource } from "./tauri";

const core = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>(async () => undefined),
  convertFileSrc: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => core);

const dialog = vi.hoisted(() => ({
  open: vi.fn(),
  save: vi.fn<(options: { defaultPath: string; filters: { name: string; extensions: string[] }[] }) => Promise<string | null>>(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);

beforeEach(() => vi.clearAllMocks());

function invokedCommands(): string[] {
  return core.invoke.mock.calls.map((call) => call[0]);
}

describe("TauriSource.tools.cancel", () => {
  it("reaches the cancel command shared with conversion", async () => {
    new TauriSource().tools.cancel();
    await Promise.resolve();
    expect(invokedCommands()).toEqual(["cancel_las_conversion"]);
  });

  it("logs a failed cancel instead of throwing", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    core.invoke.mockRejectedValueOnce(new Error("no backend"));
    expect(() => new TauriSource().tools.cancel()).not.toThrow();
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith("cancelLasConversion failed", expect.any(Error)));
    logged.mockRestore();
  });
});

describe("TauriSource.tools.saveDtmFile", () => {
  const geotiff = { fileName: "地形-dtm.tif", path: "C:/tmp/pcv-tools/x.tif", downloadUrl: null };

  it("copies the file where the user chose", async () => {
    dialog.save.mockResolvedValueOnce("D:/out/dtm.tif");
    await new TauriSource().tools.saveDtmFile(geotiff, "geotiff");
    expect(dialog.save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: "地形-dtm.tif" }));
    expect(dialog.save.mock.calls[0][0].filters[0].name).toBe("GeoTIFF");
    expect(core.invoke).toHaveBeenCalledWith("save_tool_file", { source: "C:/tmp/pcv-tools/x.tif", destination: "D:/out/dtm.tif" });
  });

  it("uses the LandXML dialog for LandXML", async () => {
    dialog.save.mockResolvedValueOnce("D:/out/dtm.xml");
    await new TauriSource().tools.saveDtmFile({ fileName: "a-dtm.xml", path: "C:/tmp/pcv-tools/y.xml", downloadUrl: null }, "landxml");
    expect(dialog.save.mock.calls[0][0]).toMatchObject({ defaultPath: "a-dtm.xml" });
    expect(dialog.save.mock.calls[0][0].filters[0].name).toBe("LandXML");
    expect(core.invoke).toHaveBeenCalledWith("save_tool_file", { source: "C:/tmp/pcv-tools/y.xml", destination: "D:/out/dtm.xml" });
  });

  it("copies nothing when the dialog is closed", async () => {
    dialog.save.mockResolvedValueOnce(null);
    await new TauriSource().tools.saveDtmFile(geotiff, "geotiff");
    expect(core.invoke).not.toHaveBeenCalled();
  });

  it("asks nothing for a file that has no path on this computer", async () => {
    await new TauriSource().tools.saveDtmFile({ fileName: "a.tif", path: null, downloadUrl: "blob:x" }, "geotiff");
    expect(dialog.save).not.toHaveBeenCalled();
    expect(core.invoke).not.toHaveBeenCalled();
  });
});
