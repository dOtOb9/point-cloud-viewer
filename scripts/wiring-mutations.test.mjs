// @vitest-environment node
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { addedLineNumbers, leftScratchTrees, mutationsOfFile, mutationsOfLine, SCRATCH_TREE_PREFIX } from "./wiring-mutations.mjs";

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
const CHECK_SCRIPT = [
  'import { readFileSync } from "node:fs";',
  'if (readFileSync("a.ts", "utf8").includes("b()")) process.exit(0);',
  "setTimeout(() => process.exit(1), 3000);",
  "",
].join("\n");

function fixtureRepo() {
  const dir = mkdtempSync(join(tmpdir(), "pcv-wiring-fixture-"));
  const run = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  run("init", "-q");
  run("config", "user.email", "fixture@example.invalid");
  run("config", "user.name", "fixture");
  run("config", "core.autocrlf", "false");
  writeFileSync(join(dir, "a.ts"), BASE_TEXT);
  run("add", "a.ts");
  run("commit", "-q", "-m", "base");
  writeFileSync(join(dir, "a.ts"), WORKING_TEXT);
  writeFileSync(join(dir, "check.mjs"), CHECK_SCRIPT);
  const cleanUp = () => {
    for (const path of leftScratchTrees(run("worktree", "list", "--porcelain"))) rmSync(path, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, worktrees: () => run("worktree", "list", "--porcelain"), cleanUp };
}

function startScript(cwd, command) {
  const child = spawn(process.execPath, [SCRIPT, "HEAD", "a.ts", "--command", command], { cwd, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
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

describe("wiring-mutations never leaves a mutation in the working tree (PF-1a-RP audit R1 F-RP-1)", () => {
  it("keeps the working tree as it was when the run is killed in the middle of a mutation, and removes the left copy at the next start", async () => {
    const { dir, worktrees, cleanUp } = fixtureRepo();
    try {
      const killed = startScript(dir, "node check.mjs");
      await killed.printed("trying");
      killed.child.kill("SIGKILL");
      await killed.ended;

      expect(readFileSync(join(dir, "a.ts"), "utf8")).toBe(WORKING_TEXT);
      expect(leftScratchTrees(worktrees())).toHaveLength(1);

      const { out, code } = await startScript(dir, "node check.mjs").ended;

      expect(out).toContain("removed the scratch copy a stopped run left");
      expect(out).toContain("1 mutations, 0 survived");
      expect(code).toBe(0);
      expect(leftScratchTrees(worktrees())).toEqual([]);
      expect(readFileSync(join(dir, "a.ts"), "utf8")).toBe(WORKING_TEXT);
    } finally {
      cleanUp();
    }
  }, 60_000);

  it("reports a mutation no test notices, and leaves no copy behind", async () => {
    const { dir, worktrees, cleanUp } = fixtureRepo();
    try {
      const { out, code } = await startScript(dir, "node -e 0").ended;

      expect(out).toContain("SURVIVED a.ts:2 delete the statement: b();");
      expect(code).toBe(1);
      expect(leftScratchTrees(worktrees())).toEqual([]);
      expect(readFileSync(join(dir, "a.ts"), "utf8")).toBe(WORKING_TEXT);
    } finally {
      cleanUp();
    }
  }, 60_000);

  it("finds its scratch copies in a worktree list by their prefix", () => {
    const list = ["worktree C:/repo", "HEAD 1", "", `worktree C:/Temp/${SCRATCH_TREE_PREFIX}abc`, "HEAD 2", "detached", ""].join("\n");

    expect(leftScratchTrees(list)).toEqual([`C:/Temp/${SCRATCH_TREE_PREFIX}abc`]);
  });
});
