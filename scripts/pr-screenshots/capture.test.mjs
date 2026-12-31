import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPTS = fileURLToPath(new URL("./", import.meta.url));
const TEST_TIMEOUT_MS = 60_000;

describe("the capture command in a small repository", { timeout: TEST_TIMEOUT_MS }, () => {
  let root;
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

  function write(path, content) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }

  function commitAll(message) {
    git("add", "--all");
    git("commit", "--quiet", "-m", message);
  }

  function capture(...args) {
    return spawnSync(process.execPath, [join(root, "scripts/pr-screenshots/capture.mjs"), ...args], { cwd: tmpdir(), encoding: "utf8" });
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "pcv-capture-"));
    cpSync(SCRIPTS, join(root, "scripts/pr-screenshots"), { recursive: true });
    write(".gitignore", "pr-screenshots/\n!scripts/pr-screenshots/\n");
    write("package.json", JSON.stringify({ scripts: { "build-storybook": "node -e process.exit(3)" } }));
    write("src/ui/a/A.tsx", "before");
    write("src/ui/a/A.stories.tsx", "story");
    write("src/ui/b/B.tsx", "before");
    git("init", "--quiet", "--initial-branch=main");
    git("config", "user.name", "fixture");
    git("config", "user.email", "fixture@example.invalid");
    commitAll("base");
    git("checkout", "--quiet", "-b", "work");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

  it("has something to take when a part with a story changed, committed or not", () => {
    expect(capture("--base", "main", "--check").stdout).toBe("capture=false\n");
    write("src/ui/a/A.tsx", "after");
    expect(capture("--base", "main", "--check").stdout).toBe("capture=true\n");
    commitAll("change");
    expect(capture("--base", "main", "--check").stdout).toBe("capture=true\n");
    expect(capture("--base", "HEAD", "--check").stdout).toBe("capture=false\n");
  });

  it("sees new files, and ignores removed files and what the base branch changed after the work started", () => {
    git("rm", "--quiet", "src/ui/b/B.tsx");
    commitAll("remove");
    git("checkout", "--quiet", "main");
    write("src/ui/a/A.tsx", "changed on main");
    commitAll("main moves on");
    git("checkout", "--quiet", "work");
    expect(capture("--base", "main", "--check").stdout).toBe("capture=false\n");
    write("src/plugins/p/New.stories.tsx", "story");
    expect(capture("--base", "main", "--check").stdout).toBe("capture=true\n");
  });

  it("replaces the old output with the names of the parts without a story, without building Storybook", () => {
    write("src/ui/b/B.tsx", "after");
    write("pr-screenshots/old.png", "old");
    const result = capture("--base", "main");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("no story: src/ui/b/B.tsx");
    expect(JSON.parse(readFileSync(join(root, "pr-screenshots/manifest.json"), "utf8"))).toEqual({
      parts: [],
      withoutStory: ["src/ui/b/B.tsx"],
    });
    expect(existsSync(join(root, "pr-screenshots/old.png"))).toBe(false);
  });

  it("ends with a failure and writes no list when Storybook cannot be built", () => {
    write("src/ui/a/A.tsx", "after");
    const result = capture("--base", "main");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("build-storybook");
    expect(existsSync(join(root, "pr-screenshots/manifest.json"))).toBe(false);
  });

  it("refuses an unknown argument and an unknown base", () => {
    const unknownArgument = capture("--bse", "main");
    expect(unknownArgument.status).toBe(1);
    expect(unknownArgument.stderr).toContain("unknown argument: --bse");
    expect(capture("--base", "no-such-branch", "--check").status).toBe(1);
  });
});
