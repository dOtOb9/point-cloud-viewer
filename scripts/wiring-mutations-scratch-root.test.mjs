// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("./wiring-mutations.mjs", import.meta.url));

describe("wiring-mutations removes only the scratch copies it made (PF-1a-PR audit R1 F-1)", () => {
  it("keeps a folder under --scratch-root that is not one of its copies", () => {
    const dir = mkdtempSync(join(tmpdir(), "pcv-wiring-root-"));
    const run = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    try {
      run("init", "-q");
      run("config", "user.email", "fixture@example.invalid");
      run("config", "user.name", "fixture");
      writeFileSync(join(dir, "a.ts"), "a();\n");
      run("add", "a.ts");
      run("commit", "-q", "-m", "base");
      const scratchRoot = join(dir, "not-a-scratch-root");
      mkdirSync(join(scratchRoot, "src"), { recursive: true });
      writeFileSync(join(scratchRoot, "src", "keep-me.ts"), "x");

      spawnSync(process.execPath, [SCRIPT, "HEAD", "a.ts", "--command", "node -e 0", "--scratch-root", scratchRoot], { cwd: dir });

      expect(existsSync(join(scratchRoot, "src", "keep-me.ts"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
