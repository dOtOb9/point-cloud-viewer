import { fileURLToPath } from "node:url";
import { descriptionWithScreenshots } from "./description.mjs";
import { imagesOf, readCheckedScreenshots } from "./manifest.mjs";
import { pushImages } from "./push-images.mjs";

const USAGE = `usage: node scripts/pr-screenshots/publish.mjs <folder>

Used by .github/workflows/pr-screenshots.yml. Checks the pictures in <folder>, pushes them to the pr-screenshots branch, and
rewrites the screenshot section of the pull request description. Needs only Node.js and git (no npm ci).
Environment: GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, HEAD_SHA.`;

export function pullRequestApi({ repository, number, token, fetch = globalThis.fetch }) {
  const request = async (options) => {
    const response = await fetch(`https://api.github.com/repos/${repository}/pulls/${number}`, {
      ...options,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "pr-screenshots",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}: ${await response.text()}`);
    return response.json();
  };
  return {
    read: async () => {
      const pullRequest = await request({ method: "GET" });
      return { body: pullRequest.body ?? "", headSha: pullRequest.head.sha };
    },
    saveBody: (body) => request({ method: "PATCH", body: JSON.stringify({ body }) }),
  };
}

export async function publish({ manifest, repository, number, headSha, pullRequest, push }) {
  if ((await pullRequest.read()).headSha !== headSha) return "a newer commit was pushed, so nothing was written";
  const images = imagesOf(manifest);
  const directory = `pr-${number}`;
  const commit = images.length > 0 ? await push({ images, directory, message: `PR #${number} ${headSha}` }) : null;
  const latest = await pullRequest.read();
  if (latest.headSha !== headSha) return "a newer commit was pushed, so the description was not changed";
  const body = descriptionWithScreenshots(latest.body, {
    manifest,
    headSha,
    imageUrl: (name) => `https://raw.githubusercontent.com/${repository}/${commit}/${directory}/${name}`,
    imagesPageUrl: `https://github.com/${repository}/tree/${commit}/${directory}`,
  });
  if (body === latest.body) return "the description is already up to date";
  await pullRequest.saveBody(body);
  return `the description was updated with ${images.length} pictures`;
}

export function settingsFrom(environment) {
  const checked = (name, pattern) => {
    const value = environment[name] ?? "";
    if (!pattern.test(value)) throw new Error(`the environment variable ${name} is missing or malformed\n${USAGE}`);
    return value;
  };
  return {
    token: checked("GITHUB_TOKEN", /^\S+$/),
    repository: checked("GITHUB_REPOSITORY", /^[\w.-]+\/[\w.-]+$/),
    number: checked("PR_NUMBER", /^\d+$/),
    headSha: checked("HEAD_SHA", /^[0-9a-f]{40}$/),
  };
}

function gitLogin(token) {
  const credentials = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${credentials}`,
  };
}

async function main([folder]) {
  if (!folder) throw new Error(USAGE);
  const { token, repository, number, headSha } = settingsFrom(process.env);
  const result = await publish({
    manifest: readCheckedScreenshots(folder),
    repository,
    number,
    headSha,
    pullRequest: pullRequestApi({ repository, number, token }),
    push: (images) => pushImages({ ...images, remote: `https://github.com/${repository}.git`, sourceFolder: folder, gitEnv: gitLogin(token) }),
  });
  console.log(result);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
