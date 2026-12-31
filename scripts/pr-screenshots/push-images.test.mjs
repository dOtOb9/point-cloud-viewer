import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMAGE_BRANCH, pushImages } from "./push-images.mjs";

const GIT_TEST_TIMEOUT_MS = 120_000;

describe("pushing the images to a real git repository", { timeout: GIT_TEST_TIMEOUT_MS }, () => {
  let folder;
  let bare;
  let source;
  const git = (...args) => execFileSync("git", ["--git-dir", bare, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const filesAt = (commit) => git("ls-tree", "-r", "--name-only", commit).split("\n");

  function push(number, images, options = {}) {
    for (const [name, content] of Object.entries(images)) writeFileSync(join(source, name), content);
    return pushImages({
      remote: pathToFileURL(bare).href,
      sourceFolder: source,
      images: Object.keys(images),
      directory: `pr-${number}`,
      message: `PR #${number}`,
      retryWaitMs: 50,
      ...options,
    });
  }

  function installHook(name, script) {
    const path = join(bare, "hooks", name);
    writeFileSync(path, `#!/bin/sh\n${script}\n`);
    chmodSync(path, 0o755);
  }

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    folder = mkdtempSync(join(tmpdir(), "pcv-push-images-"));
    bare = join(folder, "remote.git");
    source = mkdtempSync(join(folder, "source-"));
    execFileSync("git", ["init", "--quiet", "--bare", bare]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });

  it("creates the branch without a parent commit when it does not exist", async () => {
    const commit = await push(1, { "a.png": "one" });
    expect(git("rev-parse", IMAGE_BRANCH)).toBe(commit);
    expect(git("rev-list", "--count", IMAGE_BRANCH)).toBe("1");
    expect(git("show", `${commit}:pr-1/a.png`)).toBe("one");
  });

  it("replaces the images of the same pull request, keeps the others, and keeps old commits readable", async () => {
    const first = await push(1, { "a.png": "old", "gone.png": "gone" });
    await push(2, { "b.png": "other" });
    const last = await push(1, { "a.png": "new" });
    expect(filesAt(last)).toEqual(["pr-1/a.png", "pr-2/b.png"]);
    expect(git("show", `${last}:pr-1/a.png`)).toBe("new");
    expect(git("show", `${first}:pr-1/a.png`)).toBe("old");
    expect(git("rev-list", "--count", IMAGE_BRANCH)).toBe("3");
  });

  it("returns the existing commit when the images did not change", async () => {
    const first = await push(1, { "a.png": "same" });
    expect(await push(1, { "a.png": "same" })).toBe(first);
  });

  it("keeps every image when several pull requests push at the same time, including the first push of the branch", async () => {
    const numbers = [1, 2, 3, 4];
    const commits = await Promise.all(numbers.map((n) => push(n, { [`p${n}.png`]: `image ${n}` }, { maxAttempts: 20 })));
    expect(filesAt(IMAGE_BRANCH)).toEqual(numbers.map((n) => `pr-${n}/p${n}.png`));
    commits.forEach((commit, i) => expect(git("show", `${commit}:pr-${i + 1}/p${i + 1}.png`)).toBe(`image ${i + 1}`));
    expect(git("rev-list", "--count", IMAGE_BRANCH)).toBe(String(numbers.length));
  });

  it("tries again after a refused push", async () => {
    installHook("pre-receive", 'if [ ! -e refused ]; then touch refused; exit 1; fi');
    const commit = await push(1, { "a.png": "one" });
    expect(existsSync(join(bare, "refused"))).toBe(true);
    expect(git("rev-parse", IMAGE_BRANCH)).toBe(commit);
  });

  it("stops after the limit", async () => {
    installHook("pre-receive", "echo x >> attempts; exit 1");
    await expect(push(1, { "a.png": "one" }, { maxAttempts: 3 })).rejects.toThrow("after 3 attempts");
    expect(readFileSync(join(bare, "attempts"), "utf8").trim().split("\n")).toHaveLength(3);
  });
});
