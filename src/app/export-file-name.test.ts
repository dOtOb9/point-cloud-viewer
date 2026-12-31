import { describe, expect, it } from "vitest";
import { pointCloudFileName } from "./export-file-name";

describe("pointCloudFileName", () => {
  it.each([
    ["測量.laz", "測量.copc.laz"],
    ["測量.copc.laz", "測量.copc.laz"],
    ["測量.LAZ", "測量.copc.laz"],
    ["カット - site.las", "カット - site.copc.laz"],
    ["a.copc.laz.las", "a.copc.laz"],
    ["scan.e57", "scan.copc.laz"],
    ["scan.pcd", "scan.copc.laz"],
    ["scan.ply", "scan.copc.laz"],
    ["v1.2 の現場", "v1.2 の現場.copc.laz"],
    ["合成 (2)", "合成 (2).copc.laz"],
  ])("gathers the point cloud extensions at the end of %s into one .copc.laz", (layerName, fileName) => {
    expect(pointCloudFileName(layerName)).toBe(fileName);
  });

  it("replaces every character Windows refuses in a file name", () => {
    expect(pointCloudFileName('a<b>c:d"e/f\\g|h?i*j\u0001k\tl')).toBe("a_b_c_d_e_f_g_h_i_j_k_l.copc.laz");
  });

  it.each([
    ["CON", "_CON.copc.laz"],
    ["nul.laz", "_nul.copc.laz"],
    ["Com1", "_Com1.copc.laz"],
    ["LPT9.copc.laz", "_LPT9.copc.laz"],
    ["aux .txt", "_aux .txt.copc.laz"],
    ["COM¹", "_COM¹.copc.laz"],
  ])("does not give the reserved name %s to a file", (layerName, fileName) => {
    expect(pointCloudFileName(layerName)).toBe(fileName);
  });

  it.each(["CONSOLE", "com10", "my con"])("leaves %s as it is, which only looks like a reserved name", (layerName) => {
    expect(pointCloudFileName(layerName)).toBe(`${layerName}.copc.laz`);
  });

  it.each(["", "   ", ".laz", ".copc.laz", "...", " . "])("falls back to a fixed name when %j leaves nothing", (layerName) => {
    expect(pointCloudFileName(layerName)).toBe("点群.copc.laz");
  });

  it("drops the dots and spaces Windows would drop from the end of the name", () => {
    expect(pointCloudFileName("現場. . .laz")).toBe("現場.copc.laz");
  });

  it("keeps a long name short enough to save", () => {
    expect(pointCloudFileName("あ".repeat(400))).toBe(`${"あ".repeat(200)}.copc.laz`);
  });

  it("does not cut a surrogate pair in half", () => {
    expect(pointCloudFileName(`${"a".repeat(199)}😀tail`)).toBe(`${"a".repeat(199)}.copc.laz`);
  });
});
