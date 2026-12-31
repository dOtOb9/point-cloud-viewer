// @vitest-environment node
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  addedLineNumbers,
  changedSourcesLeftOut,
  DECISION_MARK,
  describeSurvivor,
  looksLikeDecision,
  survivorSummary,
  isProcessAlive,
  leftOutSummary,
  mutationsOfFile,
  mutationsOfLine,
  OWNER_FILE,
  removeScratchCopy,
  runFoldersWithoutOwner,
  scratchCopiesToRemove,
  unsafeScratchRootReason,
} from "./wiring-mutations.mjs";

const SCRIPT = fileURLToPath(new URL("./wiring-mutations.mjs", import.meta.url));

describe("wiring-mutations marks the survivors that hold a decision (PF-1c audit R1 F-1, F-4)", () => {
  const decisions = [
    `    if (viewer.status.kind === "converting" && prev.statusKind !== "converting" && !previewShown) setConversionDialogOpen(true);`,
    "    if (previewShown && !prev.previewShown) setConversionDialogOpen(false);",
    "      if (isMeasureLayer(layer) || isProvisionalLayer(layer)) return;",
    "      if (run.phase !== \"switching\" || run.copcLayerId === null) continue;",
    "    const camera = afterConversion === \"openKeepingCamera\" ? \"keep\" : \"fitNodes\";",
    "    while (queue.length > 0) step(queue.shift());",
    "    const target = chosen ?? fallback;",
  ];
  const wiring = [
    "      samplePreviewSwitch(preview, rendererRef.current);",
    "    removeLayer: (layerId: string) => removeLayerOrPreview(preview, layers.removeLayer, layerId),",
    "  const layers = useLayers({ rendererRef, sourceRef, setStatus, reportError: errorLog.reportError });",
    "  const [status, setStatus] = useState<ViewerStatus>({ kind: \"idle\" });",
    "    ctx.preview.dispatch({ type: \"conversionFailed\" });",
  ];

  it.each(decisions)("sees a decision in %s", (line) => {
    expect(looksLikeDecision(line)).toBe(true);
  });

  it.each(wiring)("does not see a decision in the plain wiring %s", (line) => {
    expect(looksLikeDecision(line)).toBe(false);
  });

  it("marks the AppShell line of PF-1c R1 that was called wiring, and tells to move it into a pure function", () => {
    const survivors = [
      { file: "src/ui/shell/AppShell.tsx", line: 78, kind: "delete the statement", original: decisions[1].trim() },
      { file: "src/state/useCopcViewer.ts", line: 49, kind: "delete the statement", original: wiring[0].trim() },
    ];

    const lines = survivorSummary(94, survivors);

    expect(lines[0]).toBe("94 mutations, 2 survived");
    expect(lines[1]).toContain("1 of them hold a decision");
    expect(lines[1]).toContain("pure function");
    expect(lines).toContain(`  ${DECISION_MARK} src/ui/shell/AppShell.tsx:78 delete the statement: ${decisions[1].trim()}`);
    expect(lines).toContain(`  src/state/useCopcViewer.ts:49 delete the statement: ${wiring[0].trim()}`);
  });

  it("adds no decision line when no survivor holds one", () => {
    expect(survivorSummary(3, [{ file: "a.ts", line: 1, kind: "delete the statement", original: "f(x);" }])).toEqual([
      "3 mutations, 1 survived",
      "  a.ts:1 delete the statement: f(x);",
    ]);
    expect(describeSurvivor({ file: "a.ts", line: 1, kind: "k", original: "f(x);" })).toBe("a.ts:1 k: f(x);");
  });
});

describe("wiring-mutations", () => {
  it("finds the lines a unified diff adds, by their number in the new file", () => {
    const diff = ["--- a/x.ts", "+++ b/x.ts", "@@ -3,0 +4,2 @@", "+a();", "+b();", "@@ -10 +12 @@", "-old();", "+c();"].join("\n");

    expect(addedLineNumbers(diff)).toEqual([4, 5, 12]);
  });

  it("replaces a call that wraps its first argument (PF-1a audit R1 F-1: stillCached(this.lastDrawn, this.cache))", () => {
    const line = "    const fine = await this.gpu.renderDepthWindow(refineVP, refineSize, stillCached(this.lastDrawn, this.cache), options);";

    const texts = mutationsOfLine(line).map((m) => m.text);

    expect(texts).toContain("    const fine = await this.gpu.renderDepthWindow(refineVP, refineSize, this.lastDrawn, options);");
  });

  it("deletes a statement that calls into a new module", () => {
    const mutations = mutationsOfLine("    replaceLayerNodes(layer, hierarchy, replacements, this.cache, this.loader);");

    expect(mutations.map((m) => m.kind)).toContain("delete the statement");
  });

  it("deletes a guard that returns early", () => {
    const line = "    if (!storeLoadedNode(layer, parsed.nodeKey, this.cache, () => this.gpu.createCachedNode(key, node, colorBuffer))) return;";

    expect(mutationsOfLine(line).map((m) => m.kind)).toContain("delete the statement");
  });

  it.each([
    'import { stillCached } from "./layer-nodes";',
    'export type { LayerStats, RenderStats } from "./render-stats";',
    "  positionKey?: string;",
    "  readonly cancelled: string[] = [];",
    "  getLayerStats(layerId: string): LayerStats | null {",
    "interface Layer extends LayerNodes {",
    "  peek(key: string): CachedNode | undefined;",
    "  cancel(key: string): void;",
    "  };",
    "  });",
    "    }",
    "  ),",
    "export function stillCached(nodes: readonly CachedNode[], cache: Pick<ReplacementCache, \"peek\">): CachedNode[] {",
    "",
  ])("does not mutate the declaration %s", (line) => {
    expect(mutationsOfLine(line)).toEqual([]);
  });

  it("does not delete a variable declaration or a return, which would only break the build", () => {
    expect(mutationsOfLine("    const layer = this.layers.get(layerId);").map((m) => m.kind)).not.toContain("delete the statement");
    expect(mutationsOfLine("    return layer ? layerStatsOf(layer.keyPrefix, this.lastDrawn, this.loader) : null;").map((m) => m.kind)).toEqual([
      "replace layerStatsOf(…) with its first argument",
    ]);
  });

  it("does not treat if or for as a call", () => {
    expect(mutationsOfLine("    for (const key of keys) count(key, 1);").map((m) => m.kind)).toEqual([
      "delete the statement",
      "replace count(…) with its first argument",
    ]);
  });

  it("mutates only the added lines of a file and keeps its line endings", () => {
    const text = "a();\r\nb();\r\nc();\r\n";

    const mutations = mutationsOfFile(text, [2]);

    expect(mutations).toHaveLength(1);
    expect(mutations[0].line).toBe(2);
    expect(mutations[0].mutatedText).toBe("a();\r\n\r\nc();\r\n");
  });
});

describe("wiring-mutations names the changed files it did not look at (SB-2 audit R1 F-1)", () => {
  it("lists changed sources that were not given, and no tests, stories, declarations or documents", () => {
    const changed = ["s/capture.mjs", "s/publish.mjs", "s/publish.test.mjs", "src/ui/A.tsx", "src/ui/A.stories.tsx", "src/a.d.ts", "README.md"];
    expect(changedSourcesLeftOut(changed, ["s/publish.mjs"])).toEqual(["s/capture.mjs", "src/ui/A.tsx"]);
    expect(changedSourcesLeftOut(changed, ["./s/publish.mjs", "s\\capture.mjs", "src/ui/A.tsx"])).toEqual([]);
  });

  it("prints nothing when every changed source was given", () => {
    expect(leftOutSummary([])).toEqual([]);
    expect(leftOutSummary(["s/capture.mjs"])[1]).toBe("  s/capture.mjs");
  });
});

const BASE_TEXT = "a();\n";
const WORKING_TEXT = "a();\nb();\n";
const MODULES_MARKER = "keep-me.txt";
const CHECK_SCRIPT = [
  'import { existsSync, readFileSync, writeFileSync } from "node:fs";',
  'if (!readFileSync("a.ts", "utf8").includes("b()")) setTimeout(() => process.exit(1), 3000);',
  'else if (existsSync("fail-from-now")) process.exit(1);',
  "else process.exit(0);",
  "",
].join("\n");

function fixtureRepo() {
  const dir = mkdtempSync(join(tmpdir(), "pcv-wiring-fixture-"));
  const scratchRoot = join(dir, "..", `${basename(dir)}-scratch`);
  const run = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  run("init", "-q");
  run("config", "user.email", "fixture@example.invalid");
  run("config", "user.name", "fixture");
  run("config", "core.autocrlf", "false");
  writeFileSync(join(dir, ".gitignore"), "node_modules/\n");
  writeFileSync(join(dir, "a.ts"), BASE_TEXT);
  run("add", "a.ts", ".gitignore");
  run("commit", "-q", "-m", "base");
  writeFileSync(join(dir, "a.ts"), WORKING_TEXT);
  writeFileSync(join(dir, "check.mjs"), CHECK_SCRIPT);
  mkdirSync(join(dir, "node_modules"));
  writeFileSync(join(dir, "node_modules", MODULES_MARKER), "the real node_modules");
  const cleanUp = () => {
    for (const name of existsSync(scratchRoot) ? readdirSync(scratchRoot) : []) removeScratchCopy(join(scratchRoot, name));
    rmSync(scratchRoot, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, scratchRoot, worktrees: () => run("worktree", "list", "--porcelain"), cleanUp };
}

function startScript(cwd, scratchRoot, command) {
  const child = spawn(process.execPath, [SCRIPT, "HEAD", "a.ts", "--command", command, "--scratch-root", scratchRoot], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (out += chunk));
  const ended = new Promise((resolve) => child.on("close", (code) => resolve({ out, code })));
  const printed = (text) =>
    new Promise((resolve, reject) => {
      const check = () => {
        if (out.includes(text)) resolve();
        else if (child.exitCode !== null) reject(new Error(`exited without "${text}": ${out}`));
        else setTimeout(check, 20);
      };
      check();
    });
  return { child, ended, printed };
}

function scratchCopies(scratchRoot) {
  return existsSync(scratchRoot) ? readdirSync(scratchRoot) : [];
}

describe("wiring-mutations never leaves a mutation in the working tree (PF-1a-RP audit R1 F-RP-1, R2 F-RP-3)", () => {
  it("keeps the working tree and the real node_modules when a run is killed in the middle of a mutation and the next start cleans up", async () => {
    const { dir, scratchRoot, worktrees, cleanUp } = fixtureRepo();
    try {
      const killed = startScript(dir, scratchRoot, "node check.mjs");
      await killed.printed("trying");
      killed.child.kill("SIGKILL");
      await killed.ended;

      expect(readFileSync(join(dir, "a.ts"), "utf8")).toBe(WORKING_TEXT);
      expect(scratchCopies(scratchRoot)).toHaveLength(1);
      expect(worktrees().match(/^worktree /gm)).toHaveLength(1);

      const { out, code } = await startScript(dir, scratchRoot, "node check.mjs").ended;

      expect(out).toContain("removed the scratch copy a stopped run left");
      expect(out).toContain("1 mutations, 0 survived");
      expect(code).toBe(0);
      expect(scratchCopies(scratchRoot)).toEqual([]);
      expect(readFileSync(join(dir, "node_modules", MODULES_MARKER), "utf8")).toBe("the real node_modules");
      expect(readFileSync(join(dir, "a.ts"), "utf8")).toBe(WORKING_TEXT);
    } finally {
      cleanUp();
    }
  }, 60_000);

  it("reports a mutation no test notices, and leaves no copy behind and the real node_modules in place", async () => {
    const { dir, scratchRoot, cleanUp } = fixtureRepo();
    try {
      const { out, code } = await startScript(dir, scratchRoot, "node -e 0").ended;

      expect(out).toContain("SURVIVED a.ts:2 delete the statement: b();");
      expect(out).toContain("1 changed source files were not given, so nothing is known about their tests:\n  check.mjs");
      expect(code).toBe(1);
      expect(scratchCopies(scratchRoot)).toEqual([]);
      expect(existsSync(join(dir, "node_modules", MODULES_MARKER))).toBe(true);
    } finally {
      cleanUp();
    }
  }, 60_000);

  it("does not remove the copy of a run that is still alive (PF-1a-RP audit R2 F-RP-4)", async () => {
    const { dir, scratchRoot, cleanUp } = fixtureRepo();
    try {
      const living = join(scratchRoot, "run-living");
      mkdirSync(living, { recursive: true });
      writeFileSync(join(living, OWNER_FILE), JSON.stringify({ pid: process.pid, repoRoot: dir }));

      const { code } = await startScript(dir, scratchRoot, "node check.mjs").ended;

      expect(code).toBe(0);
      expect(existsSync(join(living, OWNER_FILE))).toBe(true);
    } finally {
      cleanUp();
    }
  }, 60_000);

  it("does not trust the result when the tests fail without mutations after the run (PF-1a-RP audit R2 F-RP-4)", async () => {
    const { dir, scratchRoot, cleanUp } = fixtureRepo();
    const breakAfterFirstMutation = [
      'import { existsSync, readFileSync, writeFileSync } from "node:fs";',
      'if (!readFileSync("a.ts", "utf8").includes("b()")) { writeFileSync("fail-from-now", ""); process.exit(1); }',
      'if (existsSync("fail-from-now")) process.exit(1);',
      "process.exit(0);",
      "",
    ].join("\n");
    writeFileSync(join(dir, "check.mjs"), breakAfterFirstMutation);
    try {
      const { out, code } = await startScript(dir, scratchRoot, "node check.mjs").ended;

      expect(out).toContain("the tests fail without mutations after the run");
      expect(out).not.toContain("0 survived");
      expect(code).toBe(2);
    } finally {
      cleanUp();
    }
  }, 60_000);
});

describe("scratchCopiesToRemove", () => {
  const REPO = join(tmpdir(), "some-repo");
  const OTHER_REPO = join(tmpdir(), "other-repo");
  const entry = (name, owner, isDirectory = true) => ({ name, path: `root/${name}`, isDirectory, owner });
  const ownedBy = (pid, repoRoot = REPO) => ({ pid, repoRoot });

  it("removes its copies whose run is gone, and keeps the ones whose run is alive", () => {
    const entries = [entry("run-a", ownedBy(1)), entry("run-b", ownedBy(2))];

    expect(scratchCopiesToRemove(entries, (pid) => pid === 2, REPO)).toEqual(["root/run-a"]);
  });

  it("looks only at folders named run-* (PF-1a-PR audit R1 F-1)", () => {
    const entries = [entry("src", ownedBy(1)), entry(".git", ownedBy(1)), entry("run-file", ownedBy(1), false)];

    expect(scratchCopiesToRemove(entries, () => false, REPO)).toEqual([]);
  });

  it("never removes a run-* folder without an owner file, however old, and only reports it (PF-1a-PR audit R2 F-5)", () => {
    const entries = [entry("run-2026-11-30", null), entry("run-broken-owner", { pid: "x" }), entry("run-a", ownedBy(1))];

    expect(scratchCopiesToRemove(entries, () => false, REPO)).toEqual(["root/run-a"]);
    expect(runFoldersWithoutOwner(entries)).toEqual(["root/run-2026-11-30", "root/run-broken-owner"]);
  });

  it("keeps a dead run's copy that another repository made (PF-1a-PR audit R2 F-5)", () => {
    const entries = [entry("run-mine", ownedBy(1)), entry("run-theirs", ownedBy(1, OTHER_REPO))];

    expect(scratchCopiesToRemove(entries, () => false, REPO)).toEqual(["root/run-mine"]);
  });

  it("sees this process as alive", () => {
    expect(isProcessAlive(process.pid)).toBe(true);
  });
});

describe("unsafeScratchRootReason (PF-1a-PR audit R1 F-1)", () => {
  const repo = join(tmpdir(), "some-repo");

  it.each([
    ["the repository itself", repo, false],
    ["a folder inside the repository", join(repo, "scratch"), false],
    ["a folder above the repository", tmpdir(), false],
    ["a folder that holds a .git", join(tmpdir(), "other-repo"), true],
  ])("refuses %s", (_what, scratchRoot, hasGitEntry) => {
    expect(unsafeScratchRootReason(scratchRoot, repo, hasGitEntry)).not.toBeNull();
  });

  it("accepts the default scratch root and a sibling folder", () => {
    expect(unsafeScratchRootReason(join(tmpdir(), "pcv-wiring-mutations"), repo, false)).toBeNull();
    expect(unsafeScratchRootReason(join(tmpdir(), "some-repo-scratch"), repo, false)).toBeNull();
  });

  it("refuses a link that points to the repository or to a folder above it (PF-1a-PR audit R2 F-6)", () => {
    const base = mkdtempSync(join(tmpdir(), "pcv-wiring-links-"));
    try {
      const realRepo = join(base, "parent", "repo");
      mkdirSync(join(realRepo, "src"), { recursive: true });
      const toRepo = join(base, "link-to-repo");
      const toParent = join(base, "link-to-parent");
      symlinkSync(realRepo, toRepo, "junction");
      symlinkSync(join(base, "parent"), toParent, "junction");

      expect(unsafeScratchRootReason(join(toRepo, "src"), realRepo, false)).not.toBeNull();
      expect(unsafeScratchRootReason(toParent, realRepo, false)).not.toBeNull();
      expect(unsafeScratchRootReason(join(base, "elsewhere"), realRepo, false)).toBeNull();
    } finally {
      for (const link of ["link-to-repo", "link-to-parent"]) unlinkSync(join(base, link));
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("refuses the repository written with another letter case on Windows", () => {
    if (process.platform !== "win32") return;
    expect(unsafeScratchRootReason(repo.toUpperCase(), repo, false)).not.toBeNull();
  });

  it("refuses --scratch-root . before it removes anything, and the working tree stays", async () => {
    const { dir, cleanUp } = fixtureRepo();
    try {
      mkdirSync(join(dir, "run-looks-like-a-copy"));
      writeFileSync(join(dir, "run-looks-like-a-copy", "keep-me.txt"), "x");

      const { out, code } = await startScript(dir, ".", "node -e 0").ended;

      expect(code).toBe(2);
      expect(out).toContain("refusing --scratch-root");
      expect(existsSync(join(dir, "run-looks-like-a-copy", "keep-me.txt"))).toBe(true);
      expect(readFileSync(join(dir, "a.ts"), "utf8")).toBe(WORKING_TEXT);
      expect(existsSync(join(dir, "node_modules", MODULES_MARKER))).toBe(true);
    } finally {
      cleanUp();
    }
  }, 60_000);
});
