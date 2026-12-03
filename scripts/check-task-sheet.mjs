import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PLACEHOLDER = /^（作業エージェントが.*足す）$/;
const AC_LINE = /\*\*AC-\d+\*\*/;
const HORIZONTAL_RULE = /^(-{3,}|[*]{3,}|_{3,})$/;
const RECORD_HEADING = /^#{1,6}\s+.*記録/;
function isRecordHeading(line) {
  return RECORD_HEADING.test(line);
}

export function protectedLines(text) {
  const out = [];
  let recordLevel = null;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (recordLevel !== null && level <= recordLevel) recordLevel = null;
      if (recordLevel === null && /記録/.test(heading[2])) {
        recordLevel = level;
        out.push(line);
        continue;
      }
    }
    if (recordLevel === null && !PLACEHOLDER.test(line.trim()) && !HORIZONTAL_RULE.test(line.trim())) out.push(line);
  }
  return out;
}

const RECORD_PLACEHOLDER = /^（作業(エージェント|役)が.*足す）$/;

export function recordLines(text) {
  const out = [];
  let recordLevel = null;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (recordLevel !== null && level <= recordLevel) recordLevel = null;
      if (recordLevel === null && /記録/.test(heading[2])) {
        recordLevel = level;
        continue;
      }
    }
    const trimmed = line.trim();
    if (recordLevel !== null && trimmed !== "" && !RECORD_PLACEHOLDER.test(trimmed)) out.push(line);
  }
  return out;
}

const AUDIT_HEADING = /監査/;

export function workerRecordLines(text) {
  const out = [];
  let recordLevel = null;
  let auditLevel = null;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (recordLevel !== null && level <= recordLevel) recordLevel = null;
      if (auditLevel !== null && level <= auditLevel) auditLevel = null;
      if (recordLevel === null && /記録/.test(heading[2])) {
        recordLevel = level;
        if (AUDIT_HEADING.test(heading[2])) auditLevel = level;
        continue;
      }
      if (recordLevel !== null && auditLevel === null && AUDIT_HEADING.test(heading[2])) {
        auditLevel = level;
        continue;
      }
    }
    const trimmed = line.trim();
    if (recordLevel !== null && auditLevel === null && trimmed !== "" && !RECORD_PLACEHOLDER.test(trimmed)) out.push(line);
  }
  return out;
}

function sameLines(a, b) {
  return a.length === b.length && a.every((line, i) => line === b[i]);
}

export function findUnreviewedRecords(beforeFixText, fixText, headText, fixRef) {
  if (!AC_LINE.test(fixText)) return [];
  if (sameLines(protectedLines(beforeFixText), protectedLines(fixText))) return [];
  if (recordLines(beforeFixText).length === 0) return [];
  if (sameLines(workerRecordLines(fixText), workerRecordLines(headText))) return [];
  if (workerRecordLines(headText).some((line) => line.includes(fixRef))) return [];
  return [
    `the coordinator changed this sheet's main part in ${fixRef} after a record was written; ` +
      `review the record against that change and write "${fixRef}" in the record where you did`,
  ];
}

export function findProtectedChanges(baseText, headText) {
  if (!AC_LINE.test(baseText)) return [];
  const base = protectedLines(baseText);
  const head = protectedLines(headText);
  const headSet = new Set(head);
  const baseSet = new Set(base);
  const problems = [];
  base.forEach((line, i) => {
    if (line.trim() !== "" && !headSet.has(line)) {
      problems.push(`removed, changed or moved into a record section (base line ${i + 1}): ${line.slice(0, 100)}`);
    }
  });
  head.forEach((line, i) => {
    if (line.trim() === "" || baseSet.has(line) || isRecordHeading(line)) return;
    problems.push(`line added outside a record section (head line ${i + 1}): ${line.slice(0, 100)}`);
  });
  if (problems.length === 0) {
    const wanted = base.filter((l) => l.trim() !== "");
    let k = 0;
    for (const line of head) {
      if (k < wanted.length && line === wanted[k]) k++;
    }
    if (k < wanted.length) problems.push(`lines outside the record sections were reordered (first out of place: ${wanted[k].slice(0, 100)})`);
  }
  return problems;
}

const SCREEN_RESULT = /描かれ(た|る|て)|描いた|表示され(た|る)|画面に(出|映)|見え(た|る|て)/;
const TEST_EVIDENCE = /\.test\.(ts|tsx|mjs)\b|vitest|"[A-Za-z][^"]{8,}"/;
const SAYS_HOW_FAR_IT_WAS_CHECKED = /未確認|未検証|モック|GPU なし|実 GPU|ui-shots|画面で確かめ|撮った|スクリーンショット|[Ee]2[Ee]|[Pp]laywright/;

export function findUnqualifiedScreenClaims(baseText, headText) {
  const baseSet = new Set(baseText.split(/\r?\n/));
  const problems = [];
  headText.split(/\r?\n/).forEach((line, i) => {
    if (baseSet.has(line)) return;
    if (!SCREEN_RESULT.test(line) || !TEST_EVIDENCE.test(line) || SAYS_HOW_FAR_IT_WAS_CHECKED.test(line)) return;
    problems.push(`line ${i + 1} says something was drawn or shown, with a test as the evidence, but not that the screen or GPU was left unchecked (write 未確認, or how it was seen): ${line.slice(0, 120)}`);
  });
  return problems;
}

function sheetsChangedSince(baseRef, headRef) {
  try {
    return gitQuiet(["diff", "--name-only", baseRef, ...(headRef ? [headRef] : []), "--", "TaskSheets"])
      .split("\n")
      .map((f) => f.trim())
      .filter((f) => f.endsWith(".md"));
  } catch {
    return [];
  }
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function showOrEmpty(ref, file) {
  try {
    return gitQuiet(["show", `${ref}:${file}`]);
  } catch {
    return "";
  }
}

function gitQuiet(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

function sheetsChangedBy(ref) {
  try {
    return gitQuiet(["diff", "--name-only", `${ref}^`, ref, "--", "TaskSheets"])
      .split("\n")
      .filter((f) => f.endsWith(".md"));
  } catch {
    return [];
  }
}

const USAGE = `usage: node scripts/check-task-sheet.mjs <base-ref> [head-ref]

A worker must not change the coordinator's part of a task sheet (AGENTS.md, 作業役の決まり).
Compares every TaskSheets/*.md that has acceptance criteria ("**AC-<n>**") at <base-ref> with the same file at
[head-ref] (default: the working tree). Outside the record sections, every non-blank line of <base-ref> must still be
there, in the same order, and no new non-blank line may appear (except the heading of a record section).
A record section starts at a heading that contains "記録" ("## 記録", "### 実装の記録 R1"), at any level, and ends at
the next heading of the same or a higher level. A horizontal rule is only a separator.
<base-ref> = the commit before the loop started; if the coordinator fixed an AC during the loop, the commit after that fix.
If <base-ref> itself changed the main part of a sheet that already had a record, and the worker's record (record sections
without "監査" in the heading) changed between <base-ref> and [head-ref], the worker's record at [head-ref] must contain the
short hash of <base-ref> (7 characters), written where the worker reviewed the record against that change.
In every TaskSheets/*.md changed since <base-ref>, a new line that says something was drawn or shown (描かれた・表示された・
見えた…) and gives a test (.test.ts, vitest, a quoted test name) as the evidence must also say how far it was checked
(未確認・未検証・モック・実 GPU・ui-shots・スクリーンショット・E2E・Playwright…): a vitest test does not see the screen.`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [baseRef, headRef] = process.argv.slice(2);
  if (baseRef === "--help") {
    console.log(USAGE);
    process.exit(0);
  }
  if (!baseRef) {
    console.error(USAGE);
    process.exit(2);
  }
  const files = git(["ls-tree", "-r", "--name-only", baseRef, "TaskSheets"]).split("\n").filter((f) => f.endsWith(".md"));
  let failed = false;
  for (const file of files) {
    const baseText = git(["show", `${baseRef}:${file}`]);
    let headText;
    if (headRef) {
      try {
        headText = git(["show", `${headRef}:${file}`]);
      } catch {
        headText = "";
      }
    } else {
      headText = existsSync(file) ? readFileSync(file, "utf8") : "";
    }
    const problems = findProtectedChanges(baseText, headText);
    if (problems.length > 0) {
      failed = true;
      console.error(`${file}: the coordinator's part changed`);
      for (const p of problems.slice(0, 20)) console.error(`  ${p}`);
    }
  }
  const baseShort = git(["rev-parse", "--short=7", baseRef]).trim();
  for (const file of sheetsChangedBy(baseRef)) {
    const beforeFixText = showOrEmpty(`${baseRef}^`, file);
    const fixText = showOrEmpty(baseRef, file);
    const headText = headRef ? showOrEmpty(headRef, file) : existsSync(file) ? readFileSync(file, "utf8") : "";
    const problems = findUnreviewedRecords(beforeFixText, fixText, headText, baseShort);
    if (problems.length > 0) {
      failed = true;
      console.error(`${file}: the record was not reviewed against ${baseShort}`);
      for (const p of problems) console.error(`  ${p}`);
    }
  }
  for (const file of sheetsChangedSince(baseRef, headRef)) {
    const headText = headRef ? showOrEmpty(headRef, file) : existsSync(file) ? readFileSync(file, "utf8") : "";
    const problems = findUnqualifiedScreenClaims(showOrEmpty(baseRef, file), headText);
    if (problems.length > 0) {
      failed = true;
      console.error(`${file}: a test is given as the evidence that something was drawn`);
      for (const p of problems) console.error(`  ${p}`);
    }
  }
  if (failed) process.exit(1);
  console.log(`task sheets OK (${files.length} files compared with ${baseRef})`);
}
