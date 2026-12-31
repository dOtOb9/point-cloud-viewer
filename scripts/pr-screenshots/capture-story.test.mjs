// @vitest-environment jsdom
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureEveryStory, captureStory, errorShownByStorybook, storyHasSettled } from "./capture-story.mjs";

const STORY = { origin: "http://localhost", id: "notice--idle", theme: "dark", folder: "out" };

function fakePage({ whileLoading = () => {}, shownError = null, settles = true } = {}) {
  const page = new EventEmitter();
  return Object.assign(page, {
    goto: vi.fn(async () => whileLoading(page)),
    waitForFunction: vi.fn(async () => {
      if (!settles) throw new Error("Timeout 30000ms exceeded");
    }),
    evaluate: vi.fn(async (script) => (script === errorShownByStorybook ? shownError : undefined)),
    screenshot: vi.fn(async () => {}),
  });
}

const consoleMessage = (type, text) => ({ type: () => type, text: () => text });

describe("taking the picture of one story", () => {
  it("opens the story in the theme, waits for it, and reports nothing when it is shown", async () => {
    const page = fakePage();
    expect(await captureStory(page, STORY)).toEqual([]);
    expect(page.goto).toHaveBeenCalledWith("http://localhost/iframe.html?id=notice--idle&viewMode=story&globals=theme:dark");
    expect(page.waitForFunction.mock.calls[0][0]).toBe(storyHasSettled);
    expect(page.evaluate).toHaveBeenCalledTimes(2);
    expect(page.screenshot).toHaveBeenCalledWith({ path: join("out", "notice--idle-dark.png"), animations: "disabled" });
    expect(page.waitForFunction.mock.invocationCallOrder[0]).toBeLessThan(page.screenshot.mock.invocationCallOrder[0]);
  });

  it.each([
    ["a console error", { whileLoading: (page) => page.emit("console", consoleMessage("error", "logged")) }, "console: logged"],
    ["an uncaught error", { whileLoading: (page) => page.emit("pageerror", new Error("thrown")) }, "uncaught: thrown"],
    ["an error shown by Storybook", { shownError: "broken" }, "not shown: broken"],
    ["a story that never settles", { settles: false }, "Timeout 30000ms exceeded"],
  ])("reports %s with the name of the story", async (_, behavior, problem) => {
    expect(await captureStory(fakePage(behavior), STORY)).toEqual([`notice--idle (dark): ${problem}`]);
  });

  it("does not report a console warning", async () => {
    const page = fakePage({ whileLoading: (p) => p.emit("console", consoleMessage("warning", "careful")) });
    expect(await captureStory(page, STORY)).toEqual([]);
  });
});

describe("taking the pictures of every story", () => {
  it("takes both themes of each story", async () => {
    const capture = vi.fn(async () => []);
    await captureEveryStory(["a", "b"], capture);
    expect(capture.mock.calls).toEqual([["a", "light"], ["a", "dark"], ["b", "light"], ["b", "dark"]]);
  });

  it("fails after trying all of them, and names every story that has a problem", async () => {
    const capture = vi.fn(async (id, theme) => (theme === "dark" ? [`${id} (${theme}): broken`] : []));
    await expect(captureEveryStory(["a", "b"], capture)).rejects.toThrow("some stories have problems:\na (dark): broken\nb (dark): broken");
    expect(capture).toHaveBeenCalledTimes(4);
  });
});

describe("reading the page of Storybook", () => {
  afterEach(() => {
    document.body.className = "";
    document.body.innerHTML = "";
    delete window.__STORYBOOK_PREVIEW__;
  });

  it("has settled when the story finished, or when an error or no story is shown", () => {
    expect(storyHasSettled()).toBe(false);
    window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: "rendering" } };
    expect(storyHasSettled()).toBe(false);
    window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: "finished" } };
    expect(storyHasSettled()).toBe(true);
    delete window.__STORYBOOK_PREVIEW__;
    for (const className of ["sb-show-errordisplay", "sb-show-nopreview"]) {
      document.body.className = className;
      expect(storyHasSettled()).toBe(true);
    }
  });

  it("shows no error only while the story is shown", () => {
    document.body.innerHTML = '<pre id="error-message"> broken </pre>';
    document.body.className = "sb-show-main";
    expect(errorShownByStorybook()).toBeNull();
    document.body.className = "sb-show-errordisplay";
    expect(errorShownByStorybook()).toBe("broken");
    document.body.innerHTML = "";
    expect(errorShownByStorybook()).toBe("Storybook did not show the story");
  });
});
