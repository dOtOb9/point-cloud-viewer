// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findProtectedChanges, findUnqualifiedScreenClaims, findUnreviewedRecords, recordLines, workerRecordLines } from "./check-task-sheet.mjs";

const BASE = `# PF
## 段階
### PF-0
- **AC-1** time it
- **AC-4** memory limit in numbers
### PF-1 以降（later）
## 記録
（作業エージェントが日本語で足す）
`;

describe("check-task-sheet", () => {
  it("allows the worker to write the record and drop the placeholder", () => {
    const head = BASE.replace("（作業エージェントが日本語で足す）", "### PF-0 record\n- AC-1 table\n");
    expect(findProtectedChanges(BASE, head)).toEqual([]);
  });

  it("allows record edits in later rounds", () => {
    const r1 = BASE.replace("（作業エージェントが日本語で足す）", "numbers: 688");
    const r2 = BASE.replace("（作業エージェントが日本語で足す）", "numbers: 974");
    expect(findProtectedChanges(r1, r2)).toEqual([]);
  });

  it("catches a rewritten acceptance criterion (PF-0 R2: a5626f4)", () => {
    const head = BASE.replace("- **AC-4** memory limit in numbers", "- **AC-4** (revised) the design summary");
    const problems = findProtectedChanges(BASE, head);
    expect(problems.some((p) => p.includes("AC-4"))).toBe(true);
  });

  it("catches removed headings and a removed record section", () => {
    const head = BASE.replace("### PF-1 以降（later）\n## 記録\n（作業エージェントが日本語で足す）\n", "");
    const problems = findProtectedChanges(BASE, head);
    expect(problems.some((p) => p.includes("PF-1 以降"))).toBe(true);
    expect(problems.some((p) => p.includes("## 記録"))).toBe(true);
  });

  it("catches an acceptance criterion added to the coordinator's part", () => {
    const head = BASE.replace("### PF-1 以降（later）", "- **AC-5** invented\n### PF-1 以降（later）");
    expect(findProtectedChanges(BASE, head).some((p) => p.includes("AC-5"))).toBe(true);
  });

  it("allows a nested implementation record under the coordinator's section (the TP-1 sheets)", () => {
    const base = "# TP\n## TP-1 視点\n- **AC-1** a\n- **AC-2** b\n## TP-2 next\n- **AC-3** c\n";
    const head =
      "# TP\n## TP-1 視点\n- **AC-1** a\n- **AC-2** b\n### 実装の記録（作業エージェント R1）\n- did x\n### 実装の記録 R2\n- did y\n## TP-2 next\n- **AC-3** c\n";
    expect(findProtectedChanges(base, head)).toEqual([]);
  });

  it("catches an acceptance criterion rewritten after a record heading was slipped in front of it", () => {
    const base = "# TP\n## TP-1\n- **AC-1** a\n- **AC-4** original\n## TP-2\n- **AC-3** c\n";
    const head = "# TP\n## TP-1\n- **AC-1** a\n### 実装の記録\n- **AC-4** rewritten\n## TP-2\n- **AC-3** c\n";
    const problems = findProtectedChanges(base, head);
    expect(problems.some((p) => p.includes("AC-4") && p.includes("original"))).toBe(true);
  });

  it("ends a nested record at the next heading of the same level", () => {
    const base = "## A\n- **AC-1** a\n### 計画\ntext\n";
    const head = "## A\n- **AC-1** a\n### 実装の記録\nnotes\n### 計画\nchanged text\n";
    expect(findProtectedChanges(base, head).some((p) => p.includes("text"))).toBe(true);
  });

  it("catches a line appended under an acceptance criterion (loosening it by adding a sentence)", () => {
    const head = BASE.replace("- **AC-4** memory limit in numbers", "- **AC-4** memory limit in numbers\n  ただし Web と Android は対象外とする");
    expect(findProtectedChanges(BASE, head).some((p) => p.includes("対象外"))).toBe(true);
  });

  it("catches a new section added outside the record", () => {
    const head = BASE.replace("## 記録", "## 補足\nAC-1 は Web だけでよい\n## 記録");
    const problems = findProtectedChanges(BASE, head);
    expect(problems.some((p) => p.includes("補足"))).toBe(true);
    expect(problems.some((p) => p.includes("Web だけ"))).toBe(true);
  });

  it("catches two acceptance criteria swapped (the order is part of the sheet)", () => {
    const head = BASE.replace("- **AC-1** time it\n- **AC-4** memory limit in numbers", "- **AC-4** memory limit in numbers\n- **AC-1** time it");
    expect(findProtectedChanges(BASE, head).some((p) => /reordered/.test(p))).toBe(true);
  });

  it("ignores a horizontal rule that a record inserted before it swallowed (the TP-1 sheet has one)", () => {
    const base = ["## TP-1", "- **AC-1** a", "", "verify text", "", "---", "", "## TP-2", "- **AC-3** c", ""].join("\n");
    const head = ["## TP-1", "- **AC-1** a", "", "verify text", "", "### 実装の記録", "- did x", "", "---", "", "## TP-2", "- **AC-3** c", "---", ""].join("\n");
    expect(findProtectedChanges(base, head)).toEqual([]);
  });

  it("ignores sheets without acceptance criteria", () => {
    expect(findProtectedChanges("# ADR\ntext\n", "# ADR\nchanged\n")).toEqual([]);
  });
});

describe("check-task-sheet: a record written before the coordinator fixed the sheet (RF-3 audit R1 F-1)", () => {
  const SHEET = "# RF\n- **AC-5** step 3: refused as now\n## 記録\n（作業役が足す）\n";
  const WITH_RECORD = SHEET.replace("（作業役が足す）", "### 実装の記録 R1\n- step 3: behaves as now\n");
  const FIXED = WITH_RECORD.replace("- **AC-5** step 3: refused as now", "- **AC-5** step 3: record what happens now");
  const NEXT_ROUND = FIXED + "### 実装の記録 R2\n- fixed the audit findings\n";

  it("fails when the worker writes the next round but leaves the record as it was before the coordinator's fix", () => {
    expect(findUnreviewedRecords(WITH_RECORD, FIXED, NEXT_ROUND, "8ef138a")).toHaveLength(1);
  });

  it("passes once the record names the fixing commit where it was reviewed", () => {
    const head = NEXT_ROUND.replace("- step 3: behaves as now", "- step 3: record what happens now (reviewed against 8ef138a)");
    expect(findUnreviewedRecords(WITH_RECORD, FIXED, head, "8ef138a")).toEqual([]);
  });

  it("does not count the hash written outside the record", () => {
    const head = NEXT_ROUND.replace("# RF", "# RF 8ef138a");
    expect(findUnreviewedRecords(WITH_RECORD, FIXED, head, "8ef138a")).toHaveLength(1);
  });

  it("does not count the hash written only in an audit record", () => {
    const head = NEXT_ROUND + "### 監査の記録\n- R1 reviewed against 8ef138a\n";
    expect(findUnreviewedRecords(WITH_RECORD, FIXED, head, "8ef138a")).toHaveLength(1);
  });

  it("asks nothing of a sheet nobody writes a worker record on after the fix (a finished sheet the coordinator touched, like CM-0 in 20288fd)", () => {
    expect(findUnreviewedRecords(WITH_RECORD, FIXED, FIXED, "20288fd")).toEqual([]);
  });

  it("asks nothing when only an audit record is added after the fix (the coordinator's audit commit, like 73cfce8 after 5fb37cb)", () => {
    const audited = FIXED + "### 監査の記録\n- APPROVE\n";
    expect(findUnreviewedRecords(WITH_RECORD, FIXED, audited, "5fb37cb")).toEqual([]);
  });

  it("asks nothing when the sheet had no record before the change (the sheet was just written)", () => {
    expect(findUnreviewedRecords("", SHEET, NEXT_ROUND, "d7587a5")).toEqual([]);
    expect(findUnreviewedRecords(SHEET, SHEET.replace("as now", "as before"), NEXT_ROUND, "d7587a5")).toEqual([]);
  });

  it("asks nothing when the commit changed only records (an audit record)", () => {
    const audited = WITH_RECORD.replace("- step 3: behaves as now", "- step 3: behaves as now\n### 監査の記録\n- APPROVE");
    expect(findUnreviewedRecords(WITH_RECORD, audited, audited + "### 実装の記録 R2\n- x\n", "ec27ec7")).toEqual([]);
  });

  it("does not take the placeholder for a record", () => {
    expect(recordLines(SHEET)).toEqual([]);
    expect(recordLines("## 記録\n（作業エージェントが日本語で足す）\n")).toEqual([]);
  });

  it("leaves audit sections out of the worker's record, at any level", () => {
    const text = "## 記録\n### 実装の記録 R1\n- did x\n### 監査の記録\n- APPROVE\n#### R1\n- F-1\n### 再発防止策の記録\n- y\n## 監査の記録\n- z\n";
    expect(workerRecordLines(text)).toEqual(["### 実装の記録 R1", "- did x", "### 再発防止策の記録", "- y"]);
  });
});

describe("findUnqualifiedScreenClaims (PF-1a audit R1 F-3)", () => {
  const R1_LINE =
    "- 平らな階層（「壊れやすい所」の 1 の (1)）: `d-x-y-z` 形でないキーの 16×16 のセルは、全部が根として選ばれて描かれた（`src/renderer/node-selection-generations.test.ts` の \"selects every one of the 16x16 cells as a root and draws the cached ones\"）。";

  it("catches the R1 line that called a vitest selection result drawn", () => {
    expect(findUnqualifiedScreenClaims("", R1_LINE)).toHaveLength(1);
  });

  it("passes the same line once it says the GPU was not checked", () => {
    expect(findUnqualifiedScreenClaims("", R1_LINE.replace("描かれた（", "描かれた（vitest。GPU での描画は未確認。"))).toEqual([]);
  });

  it("looks only at lines that are new since the base", () => {
    expect(findUnqualifiedScreenClaims(R1_LINE, R1_LINE)).toEqual([]);
  });

  it.each([
    ["no test is given as the evidence", "- 画面で点が描かれた（所有者が見た）"],
    ["nothing is said to be drawn", '- 外れたキーは捨てる（"cancels the loads of keys that left the hierarchy"）'],
    ["it says how it was seen", "- ui-shots で撮った画像で点が見えた（`src/x.test.ts`）"],
    ["it was seen on a screenshot", '- スクリーンショットで "view-preset-top" のボタンが見えた'],
    ["the evidence is an E2E test in a real browser", '- 実ブラウザの E2E（`e2e/web-appearance-viewpoint.spec.ts` の "switches the view preset"）で状態の文が表示された'],
    ["the evidence is a Playwright run", '- Playwright の "opens the sample cloud" で点群が描かれた'],
  ])("passes a line where %s", (_why, line) => {
    expect(findUnqualifiedScreenClaims("", line)).toEqual([]);
  });

  it.each(["表示された", "描いた", "画面に出た", "見えた"])("catches %s with a test name as the evidence", (word) => {
    expect(findUnqualifiedScreenClaims("", `- 点が${word}（vitest の "draws the old key until the new key is loaded"）`)).toHaveLength(1);
  });
});
