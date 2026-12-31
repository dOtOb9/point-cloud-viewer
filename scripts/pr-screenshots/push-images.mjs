import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

export const IMAGE_BRANCH = "pr-screenshots";
const MAX_ATTEMPTS = 8;
const RETRY_WAIT_MS = 2000;
const GIT_SETTINGS = [
  "user.name=github-actions[bot]",
  "user.email=41898282+github-actions[bot]@users.noreply.github.com",
  "commit.gpgsign=false",
  "core.autocrlf=false",
].flatMap((setting) => ["-c", setting]);

const run = promisify(execFile);

async function commitAndPush({ remote, sourceFolder, images, directory, message, gitEnv }) {
  const work = mkdtempSync(join(tmpdir(), "pcv-pr-screenshots-"));
  const git = async (...args) =>
    (await run("git", [...GIT_SETTINGS, ...args], { cwd: work, env: { ...process.env, ...gitEnv } })).stdout.trim();
  try {
    await git("init", "--quiet");
    const branchExists = (await git("ls-remote", "--heads", remote, `refs/heads/${IMAGE_BRANCH}`)) !== "";
    if (branchExists) {
      await git("fetch", "--quiet", "--depth=1", "--no-tags", remote, `refs/heads/${IMAGE_BRANCH}`);
      await git("checkout", "--quiet", "--detach", "FETCH_HEAD");
    }
    rmSync(join(work, directory), { recursive: true, force: true });
    mkdirSync(join(work, directory));
    for (const image of images) copyFileSync(join(sourceFolder, image), join(work, directory, image));
    await git("add", "--all", "--force");
    if ((await git("status", "--porcelain")) !== "") {
      await git("commit", "--quiet", "-m", message);
      await git("push", "--quiet", remote, `HEAD:refs/heads/${IMAGE_BRANCH}`);
    }
    return await git("rev-parse", "HEAD");
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

export async function pushImages({ maxAttempts = MAX_ATTEMPTS, retryWaitMs = RETRY_WAIT_MS, ...options }) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await commitAndPush(options);
    } catch (error) {
      if (attempt >= maxAttempts) throw new Error(`could not push the images after ${attempt} attempts: ${error.message}`, { cause: error });
      console.warn(`attempt ${attempt} to push the images failed, trying again: ${error.message}`);
      await sleep(retryWaitMs * (0.5 + Math.random()) * attempt);
    }
  }
}
