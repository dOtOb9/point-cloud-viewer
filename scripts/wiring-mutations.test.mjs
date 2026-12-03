// @vitest-environment node
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  addedLineNumbers,
  isProcessAlive,
  mutationsOfFile,
  mutationsOfLine,
  OWNER_FILE,
  removeScratchCopy,
  scratchCopiesToRemove,
} from "./wiring-mutations.mjs";

const SCRIPT = fileURLToPath(new URL("./wiring-mutations.mjs", import.meta.url));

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
  it("removes copies whose run is gone or that have no owner, and keeps the ones whose run is alive", () => {
    const entries = [
      { path: "a", owner: { pid: 1 } },
      { path: "b", owner: { pid: 2 } },
      { path: "c", owner: null },
    ];

    expect(scratchCopiesToRemove(entries, (pid) => pid === 2)).toEqual(["a", "c"]);
  });

  it("sees this process as alive", () => {
    expect(isProcessAlive(process.pid)).toBe(true);
  });
});
