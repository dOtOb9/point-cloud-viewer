import { beforeEach, describe, expect, it, vi } from "vitest";
import { TauriSource } from "./tauri";
import type { RasterExportRequest } from "../api/raster";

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

beforeEach(() => {
  vi.clearAllMocks();
  core.invoke.mockImplementation(async () => undefined);
});

function invokedCommands(): string[] {
  return core.invoke.mock.calls.map((call) => call[0]);
}

describe("TauriSource.mapTilesCovering", () => {
  it("asks Rust for the tiles of the view", async () => {
    const cover = { supported: true, tiles: [] };
    core.invoke.mockResolvedValueOnce(cover);
    const view = { epsg: 6677, minX: 0, minY: 0, maxX: 1, maxY: 1, unitsPerPixel: 1 };
    expect(await new TauriSource().mapTilesCovering(view)).toEqual(cover);
    expect(core.invoke).toHaveBeenCalledWith("map_tiles_covering", { view });
  });
});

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

describe("TauriSource GeoTIFF export", () => {
  const REQUEST = { cellSize: 1, value: "zMean", groundOnly: false, tiff: "colored", range: null } as unknown as RasterExportRequest;

  function rasterizeAnswers(): void {
    core.invoke.mockImplementation(async (command) =>
      command === "rasterize_copc" ? { geotiff_path: "C:/tmp/pcv-tools/r.tif", width: 5, height: 4, warnings: [] } : undefined,
    );
  }

  it("asks where to save with the save dialog", async () => {
    dialog.save.mockResolvedValueOnce("D:/out/r.tif");
    expect(await new TauriSource().tools.chooseGeoTiffDestination("地形-raster.tif")).toEqual({ kind: "file", path: "D:/out/r.tif" });
    expect(dialog.save.mock.calls[0][0]).toMatchObject({ defaultPath: "地形-raster.tif" });
    expect(core.invoke).not.toHaveBeenCalled();
  });

  it("gives no destination when the dialog is closed", async () => {
    dialog.save.mockResolvedValueOnce(null);
    expect(await new TauriSource().tools.chooseGeoTiffDestination("地形-raster.tif")).toBeNull();
  });

  it("writes the GeoTIFF first, then copies it to the chosen file", async () => {
    rasterizeAnswers();
    const result = await new TauriSource().tools.exportRasterGeoTiff("a.copc.laz", REQUEST, { kind: "file", path: "D:/out/r.tif" }, { tempDir: "D:/scratch" });
    expect(invokedCommands()).toEqual(["rasterize_copc", "save_tool_file"]);
    expect(core.invoke.mock.calls[0][1]).toEqual({ path: "a.copc.laz", options: REQUEST, tempDir: "D:/scratch" });
    expect(core.invoke.mock.calls[1][1]).toEqual({ source: "C:/tmp/pcv-tools/r.tif", destination: "D:/out/r.tif" });
    expect(result).toEqual({ width: 5, height: 4, warnings: [], path: "C:/tmp/pcv-tools/r.tif", download: null });
  });

  it("copies nothing when writing fails", async () => {
    core.invoke.mockRejectedValueOnce(new Error("ラスタが大きすぎます"));
    await expect(
      new TauriSource().tools.exportRasterGeoTiff("a.copc.laz", REQUEST, { kind: "file", path: "D:/out/r.tif" }, {}),
    ).rejects.toThrow("ラスタが大きすぎます");
    expect(invokedCommands()).toEqual(["rasterize_copc"]);
  });
});

describe("TauriSource.tools.saveText", () => {
  const CSV_TEXT = "s,z,X,Y\r\n0.000,1.000,0.000,0.000\r\n";

  it("asks where to save and writes the text there", async () => {
    dialog.save.mockResolvedValueOnce("D:/out/x.csv");
    await new TauriSource().tools.saveText("断面_1-断面線.csv", CSV_TEXT, "csv");
    expect(dialog.save).toHaveBeenCalledWith({ defaultPath: "断面_1-断面線.csv", filters: [{ name: "CSV", extensions: ["csv"] }] });
    expect(core.invoke).toHaveBeenCalledWith("save_text_file", { destination: "D:/out/x.csv", text: CSV_TEXT });
  });

  it("offers the DXF filter for a DXF", async () => {
    dialog.save.mockResolvedValueOnce("D:/out/x.dxf");
    await new TauriSource().tools.saveText("断面_1-断面線.dxf", "0\r\nEOF\r\n", "dxf");
    expect(dialog.save).toHaveBeenCalledWith({ defaultPath: "断面_1-断面線.dxf", filters: [{ name: "DXF", extensions: ["dxf"] }] });
  });

  it("writes nothing when the dialog is closed", async () => {
    dialog.save.mockResolvedValueOnce(null);
    await new TauriSource().tools.saveText("断面_1-断面線.csv", CSV_TEXT, "csv");
    expect(core.invoke).not.toHaveBeenCalled();
  });

  it("passes a failure to write on to the caller", async () => {
    dialog.save.mockResolvedValueOnce("D:/out/x.csv");
    core.invoke.mockRejectedValueOnce(new Error("ディスクが一杯です"));
    await expect(new TauriSource().tools.saveText("断面_1-断面線.csv", CSV_TEXT, "csv")).rejects.toThrow("ディスクが一杯です");
  });
});
