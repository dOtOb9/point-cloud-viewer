import { join } from "node:path";
import { THEMES } from "./manifest.mjs";

const STORY_TIMEOUT_MS = 30_000;

export function storyHasSettled() {
  return (
    document.body.classList.contains("sb-show-errordisplay") ||
    document.body.classList.contains("sb-show-nopreview") ||
    window.__STORYBOOK_PREVIEW__?.currentRender?.phase === "finished"
  );
}

export function errorShownByStorybook() {
  if (document.body.classList.contains("sb-show-main")) return null;
  return document.querySelector("#error-message")?.textContent?.trim() || "Storybook did not show the story";
}

export async function captureStory(page, { origin, id, theme, folder }) {
  const problems = [];
  page.on("console", (message) => message.type() === "error" && problems.push(`console: ${message.text()}`));
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  try {
    await page.goto(`${origin}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme}`);
    await page.waitForFunction(storyHasSettled, null, { timeout: STORY_TIMEOUT_MS });
    const shownError = await page.evaluate(errorShownByStorybook);
    if (shownError) problems.push(`not shown: ${shownError}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: join(folder, `${id}-${theme}.png`), animations: "disabled" });
  } catch (error) {
    problems.push(error.message);
  }
  return problems.map((problem) => `${id} (${theme}): ${problem}`);
}

export async function captureEveryStory(ids, capture) {
  const problems = [];
  for (const id of ids) for (const theme of THEMES) problems.push(...(await capture(id, theme)));
  if (problems.length > 0) throw new Error(`some stories have problems:\n${problems.join("\n")}`);
}
