// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BOOK_SRC = join(ROOT, "docs", "book", "src");
const DOCUMENTS_OUTSIDE_THE_BOOK = ["TaskSheets/ARCHITECTURE.md", "CLAUDE.md"];
const KANJI_COUNTS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function readLf(path) {
  return readFileSync(path, "utf8").replace(/\r\n/g, "\n");
}

function withoutYamlComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).replace(/\s+$/, "");
    }
  }
  return line;
}

function yamlLinesWithoutComments(yaml) {
  return yaml
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .map(withoutYamlComment);
}

function ciJobs(ciYaml) {
  const lines = yamlLinesWithoutComments(ciYaml);
  const jobsAt = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  const jobs = new Map();
  if (jobsAt === -1) return jobs;
  let current = null;
  for (const line of lines.slice(jobsAt + 1)) {
    if (line.trim() === "") continue;
    const job = line.match(/^ {2}([\w-]+):\s*$/);
    if (job) {
      current = job[1];
      jobs.set(current, []);
    } else if (current && /^\S/.test(line)) {
      break;
    } else if (current) {
      jobs.get(current).push(line);
    }
  }
  return jobs;
}

function conventionsCheckedBy(jobLines) {
  const numbers = new Set();
  for (const line of jobLines) {
    const name = line.match(/name:\s*"?規約\s*([\d・、,\s]+)/);
    if (name) for (const n of name[1].match(/\d/g) ?? []) numbers.add(n);
  }
  return numbers;
}

function conventionsClaimedForJob(markdown, job) {
  const claims = [];
  const lines = markdown.split("\n");
  lines.forEach((line, index) => {
    for (const mention of line.matchAll(new RegExp("`" + job + "`", "g"))) {
      const after = line.slice(mention.index + mention[0].length);
      const clause = after.split(/[、。]|`[\w-]+` ジョブ/)[0];
      const numbers = [...clause.matchAll(/規約\s*([\d・/\s]+)/g)].flatMap((m) => m[1].match(/\d/g) ?? []);
      if (numbers.length > 0) claims.push({ line: index + 1, numbers });
    }
  });
  return claims;
}

function statedJobCount(section) {
  const match = section.match(/([1-9一二三四五六七八九])\s*(?:つの)?ジョブ/);
  if (!match) return null;
  return KANJI_COUNTS[match[1]] ?? Number(match[1]);
}

function ciSectionOf(distribution) {
  const start = distribution.indexOf("## `ci.yml`");
  const end = distribution.indexOf("\n## ", start + 1);
  return distribution.slice(start, end === -1 ? undefined : end);
}

function markdownFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return markdownFiles(path);
    return name.endsWith(".md") ? [path] : [];
  });
}

const ciYaml = readLf(join(ROOT, ".github", "workflows", "ci.yml"));
const jobs = ciJobs(ciYaml);
const documents = [
  ...markdownFiles(BOOK_SRC).map((path) => relative(ROOT, path).replace(/\\/g, "/")),
  ...DOCUMENTS_OUTSIDE_THE_BOOK,
].map((path) => ({ path, markdown: readLf(join(ROOT, path)) }));

describe("the CI facts written in the documents follow ci.yml", () => {
  it("reads the jobs of ci.yml", () => {
    expect([...jobs.keys()]).toContain("invariants");
    expect(conventionsCheckedBy(jobs.get("invariants")).size).toBeGreaterThan(0);
  });

  it("the ci.yml section of distribution.md names every job and states their number", () => {
    const section = ciSectionOf(readLf(join(BOOK_SRC, "distribution.md")));
    const missing = [...jobs.keys()].filter((job) => !section.includes("`" + job + "`"));
    expect(missing).toEqual([]);
    expect(statedJobCount(section)).toBe(jobs.size);
  });

  it.each([...jobs.keys()].filter((job) => conventionsCheckedBy(jobs.get(job)).size > 0))("every document that says which conventions the %s job checks says what ci.yml says", (job) => {
    const checked = conventionsCheckedBy(jobs.get(job));
    const wrong = documents.flatMap(({ path, markdown }) =>
      conventionsClaimedForJob(markdown, job)
        .filter((claim) => claim.numbers.some((n) => !checked.has(n)))
        .map((claim) => `${path}:${claim.line} 規約${claim.numbers.join("・")}`),
    );
    expect(wrong).toEqual([]);
  });
});

describe("the readers of the CI facts", () => {
  const invariantsLines = ["      - name: \"規約1: pcv-core が wasm32 でビルドできる\"", "        run: cargo build"];

  const smallCi = [
    "on:",
    "  push:",
    "    branches: [main]",
    "",
    "jobs:",
    "  frontend:",
    "    steps:",
    "      - run: npm run lint",
    "  invariants:",
    "    steps:",
    "      - name: \"規約1: pcv-core が wasm32 でビルドできる\"",
    "        run: cargo build -p pcv-core --target wasm32-unknown-unknown",
  ].join("\n");

  function jobsSummary(yaml) {
    return [...ciJobs(yaml)].map(([job, lines]) => [job, [...conventionsCheckedBy(lines)]]);
  }

  it("reads the jobs and their convention numbers from a small ci.yml", () => {
    expect(jobsSummary(smallCi)).toEqual([
      ["frontend", []],
      ["invariants", ["1"]],
    ]);
  });

  it("reads the same jobs when comments are added: a whole-line comment between jobs, after jobs:, and at the end of lines", () => {
    const commented = smallCi
      .replace("jobs:", "jobs: # all")
      .replace("  invariants:", "# rust job\n  invariants: # conventions")
      .replace("      - run: npm run lint", "      - run: npm run lint # 規約2・3・5\n    # 規約9 is not a step")
      .replace('wasm32 でビルドできる"', 'wasm32 でビルドできる" # 規約7');
    expect(jobsSummary(commented)).toEqual(jobsSummary(smallCi));
  });

  it("keeps a # inside a quoted step name", () => {
    expect(withoutYamlComment('      - name: "規約1: issue #12 の再発防止" # note')).toBe('      - name: "規約1: issue #12 の再発防止"');
  });

  it("takes the convention numbers from the step names of a job", () => {
    expect([...conventionsCheckedBy(invariantsLines)]).toEqual(["1"]);
    expect([...conventionsCheckedBy(["      - name: \"規約3・5: src/app\""])]).toEqual(["3", "5"]);
  });

  it("finds the CM-F14 R1 forms: invariants said to check conventions 1・2, and 3・5", () => {
    const old = [
      "`frontend`（typecheck/lint/test）・`invariants`（[規約1・2](./conventions.md)の機械検査）・",
      "**CI での検査**: `invariants` ジョブの「規約3・5」ステップ（2026-10-18 から）。",
    ].join("\n");
    expect(conventionsClaimedForJob(old, "invariants")).toEqual([
      { line: 1, numbers: ["1", "2"] },
      { line: 2, numbers: ["3", "5"] },
    ]);
  });

  it("reads only the clause that follows the job name, so a sentence about two jobs is read per job", () => {
    const line = "規約1は `invariants` ジョブが、規約2・3・5は `frontend` ジョブの `npm run lint` が見ます。";
    expect(conventionsClaimedForJob(line, "invariants")).toEqual([]);
    const list = "の `invariants` ジョブ（規約1）と `frontend` ジョブ（規約2・3・5 の `npm run lint`）";
    expect(conventionsClaimedForJob(list, "invariants")).toEqual([{ line: 1, numbers: ["1"] }]);
    expect(conventionsClaimedForJob("`invariants`（[規約1](./conventions.md)の機械検査: `pcv-core` が wasm32 でビルドできる）", "invariants")).toEqual([
      { line: 1, numbers: ["1"] },
    ]);
  });

  it("reads the stated number of jobs, in digits or kanji", () => {
    expect(statedJobCount("の4ジョブです")).toBe(4);
    expect(statedJobCount("の5ジョブです")).toBe(5);
    expect(statedJobCount("五つのジョブ")).toBe(5);
    expect(statedJobCount("ジョブの説明")).toBeNull();
  });
});
