import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { captureEveryStory, captureStory } from "./capture-story.mjs";
import { checkManifest, imagesOf, MANIFEST_NAME } from "./manifest.mjs";
import { selectTargets, storyFileOf } from "./targets.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUTPUT_FOLDER = join(ROOT, "pr-screenshots");
const STORYBOOK_FOLDER = join(ROOT, "storybook-static");
const STORYBOOK_ORIGIN = "http://localhost";
const APP_WINDOW = { width: 800, height: 600 };

const USAGE = `usage: node scripts/pr-screenshots/capture.mjs [--base <ref>] [--check]   (npm run pr:screenshots)

Takes a picture of every story of the screen parts (src/ui, src/plugins) added or changed since the merge base with <ref>
(default: origin/main), including changes that are not committed yet. Each story is taken in the light and the dark theme.
Writes the pictures and ${MANIFEST_NAME} to pr-screenshots/. Fails when a story cannot be shown or logs a console error.
Needs npm ci and "npx playwright install chromium", but only when there is something to take.
--check: only print capture=true or capture=false (whether there is something to take).`;

function git(...args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function filesAddedOrChangedSince(base) {
  const mergeBase = git("merge-base", base, "HEAD").trim();
  const tracked = git("diff", "--name-only", "--no-renames", "--diff-filter=d", "-z", mergeBase);
  const untracked = git("ls-files", "--others", "--exclude-standard", "-z");
  return `${tracked}${untracked}`.split("\0").filter(Boolean);
}

function storiesOf(partPath, storybookIndex) {
  const importPath = `./${storyFileOf(partPath)}`;
  const stories = Object.values(storybookIndex.entries).filter((entry) => entry.type === "story" && entry.importPath === importPath);
  if (stories.length === 0) throw new Error(`Storybook found no story in ${storyFileOf(partPath)}. See "stories" in .storybook/main.ts`);
  return stories;
}

function manifestOf(targets, storybookIndex) {
  return checkManifest({
    parts: targets.withStory.map((path) => ({
      path,
      stories: storiesOf(path, storybookIndex).map(({ id, name }) => ({ name, light: `${id}-light.png`, dark: `${id}-dark.png` })),
    })),
    withoutStory: targets.withoutStory,
  });
}

function serveBuiltStorybook(route) {
  const url = new URL(route.request().url());
  if (url.origin !== STORYBOOK_ORIGIN) return route.abort();
  const path = join(STORYBOOK_FOLDER, decodeURIComponent(url.pathname));
  return existsSync(path) ? route.fulfill({ path }) : route.fulfill({ status: 404 });
}

async function captureInBrowser(ids) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    await captureEveryStory(ids, async (id, theme) => {
      const page = await browser.newPage({ viewport: APP_WINDOW, locale: "ja-JP" });
      await page.route("**/*", serveBuiltStorybook);
      const problems = await captureStory(page, { origin: STORYBOOK_ORIGIN, id, theme, folder: OUTPUT_FOLDER });
      await page.close();
      return problems;
    });
  } finally {
    await browser.close();
  }
}

async function buildAndCapture(targets) {
  execSync("npm run build-storybook", { cwd: ROOT, stdio: "inherit" });
  const storybookIndex = JSON.parse(readFileSync(join(STORYBOOK_FOLDER, "index.json"), "utf8"));
  const manifest = manifestOf(targets, storybookIndex);
  const ids = targets.withStory.flatMap((path) => storiesOf(path, storybookIndex).map((story) => story.id));
  await captureInBrowser(ids);
  return manifest;
}

function parseArguments(args) {
  const options = { base: "origin/main", check: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--check") options.check = true;
    else if (args[i] === "--base" && args[i + 1]) options.base = args[++i];
    else throw new Error(`unknown argument: ${args[i]}\n${USAGE}`);
  }
  return options;
}

async function main(args) {
  if (args.includes("--help")) return console.log(USAGE);
  const { base, check } = parseArguments(args);
  const targets = selectTargets(filesAddedOrChangedSince(base), (path) => existsSync(join(ROOT, path)));
  const needsCapture = targets.withStory.length > 0;
  if (check) return console.log(`capture=${needsCapture}`);
  rmSync(OUTPUT_FOLDER, { recursive: true, force: true });
  mkdirSync(OUTPUT_FOLDER);
  const manifest = needsCapture ? await buildAndCapture(targets) : checkManifest({ parts: [], withoutStory: targets.withoutStory });
  writeFileSync(join(OUTPUT_FOLDER, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${imagesOf(manifest).length} pictures of ${manifest.parts.length} parts in ${OUTPUT_FOLDER}`);
  for (const path of manifest.withoutStory) console.log(`no story: ${path}`);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
