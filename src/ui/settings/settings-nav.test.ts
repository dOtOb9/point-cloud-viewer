import { describe, expect, it } from "vitest";
import { settingsNavReducer, visibleSettingsPages } from "./settings-nav";

describe("settingsNavReducer", () => {
  it("一覧から専用ダイアログへ切り替わり、戻るで一覧に戻る", () => {
    expect(settingsNavReducer("list", { type: "open", page: "background" })).toBe("background");
    expect(settingsNavReducer("background", { type: "back" })).toBe("list");
  });
  it("resetは常に一覧", () => {
    expect(settingsNavReducer("pointBudget", { type: "reset" })).toBe("list");
  });
});

describe("visibleSettingsPages", () => {
  it("DTM の出力の項目が出る (G1-T15)", () => {
    for (const isBrowser of [false, true]) {
      expect(visibleSettingsPages({ isBrowser, supportsCustomTempDir: true })).toContain("dtmOutput");
    }
  });
  it("単位の項目が出て、アニメーションの項目は出ない", () => {
    const p = visibleSettingsPages({ isBrowser: false, supportsCustomTempDir: true });
    expect(p).toContain("unit");
    expect(p).not.toContain("animation" as never);
  });
  it("診断は出さず、読み込み優先と陰影(EDL)を出す", () => {
    const p = visibleSettingsPages({ isBrowser: false, supportsCustomTempDir: true });
    expect(p).not.toContain("diagnostics" as never);
    expect(p).toContain("loadPriority");
    expect(p).toContain("edl");
  });
  it("デスクトップ: 一時フォルダと保存領域が出る", () => {
    const p = visibleSettingsPages({ isBrowser: false, supportsCustomTempDir: true });
    expect(p).toContain("tempDir");
    expect(p).toContain("storage");
  });
  it("Android: 保存領域が出て、一時フォルダは出ない", () => {
    const p = visibleSettingsPages({ isBrowser: false, supportsCustomTempDir: false });
    expect(p).not.toContain("tempDir");
    expect(p).toContain("storage");
  });
  it("Web: 保存領域が出て、一時フォルダは出ない", () => {
    const p = visibleSettingsPages({ isBrowser: true, supportsCustomTempDir: true });
    expect(p).toContain("storage");
    expect(p).not.toContain("tempDir");
  });
});
