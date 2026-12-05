// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("./wiring-mutations.mjs", import.meta.url));

describe("wiring-mutations removes only the scratch copies it made (PF-1a-PR audit R2 F-5)", () => {
  it("keeps an old run-* folder without an owner file that another tool left in --scratch-root", () => {
    const repo = mkdtempSync(join(tmpdir(), "pcv-wiring-repo-"));
    const outside = mkdtempSync(join(tmpdir(), "pcv-wiring-outside-"));
    const run = (...args) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
    try {
      run("init", "-q");
      run("config", "user.email", "fixture@example.invalid");
      run("config", "user.name", "fixture");
      writeFileSync(join(repo, "a.ts"), "a();\n");
      run("add", "a.ts");
      run("commit", "-q", "-m", "base");
      const results = join(outside, "run-2026-11-30");
      mkdirSync(results);
      writeFileSync(join(results, "measurements.csv"), "x");
      const longAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      utimesSync(results, longAgo, longAgo);

      spawnSync(process.execPath, [SCRIPT, "HEAD", "a.ts", "--command", "node -e 0", "--scratch-root", outside], { cwd: repo });

      expect(existsSync(join(results, "measurements.csv"))).toBe(true);
    } finally {
      rmSync(repo, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  }, 60_000);
});
