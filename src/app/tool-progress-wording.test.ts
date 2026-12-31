import { describe, expect, it } from "vitest";
import { toolProgressWording } from "./tool-progress-wording";

const half = { title: "t", pointsRead: 512, totalPoints: 1024 };

describe("toolProgressWording", () => {
  it("shows an export as a percentage, without a point count or a note about cancelling", () => {
    expect(toolProgressWording({ ...half, isExport: true })).toEqual({
      heading: "点群を書き出しています",
      statusLabel: "書き出し中 50%",
      detail: "書き出し中: 50.0%",
      footnote: null,
    });
  });

  it("has no percentage before the size is known", () => {
    const wording = toolProgressWording({ title: "t", pointsRead: 0, totalPoints: 0, isExport: true });
    expect(wording.detail).toBeNull();
    expect(wording.statusLabel).toBe("書き出し中…");
  });

  it("keeps the point counts and the note for the other tools", () => {
    const wording = toolProgressWording(half);
    expect(wording.heading).toBe("点群ツールを実行中");
    expect(wording.statusLabel).toBe("ツール実行中 50%");
    expect(wording.detail).toBe("読み込み中: 512 / 1,024 点（50.0%）");
    expect(wording.footnote).toContain("キャンセルは読み込みの合間に効きます");
  });

  it("shows a computation as a percentage", () => {
    expect(toolProgressWording({ ...half, showAsPercent: true }).detail).toBe("計算中: 50.0%");
  });
});
