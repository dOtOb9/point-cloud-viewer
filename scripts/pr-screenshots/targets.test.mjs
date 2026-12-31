import { describe, expect, it } from "vitest";
import { manifestOf, selectTargets, storyIdsOf } from "./targets.mjs";

const existing = (...paths) => (path) => paths.includes(path);

describe("selecting the parts to take pictures of", () => {
  it("takes a changed part that has a story next to it", () => {
    expect(selectTargets(["src/ui/status/Notice.tsx"], existing("src/ui/status/Notice.stories.tsx"))).toEqual({
      withStory: ["src/ui/status/Notice.tsx"],
      withoutStory: [],
    });
  });

  it("takes the part when only its story changed, and only once when both changed", () => {
    const story = "src/plugins/view/view/Status.stories.tsx";
    const expected = { withStory: ["src/plugins/view/view/Status.tsx"], withoutStory: [] };
    expect(selectTargets([story], existing(story))).toEqual(expected);
    expect(selectTargets([story, "src/plugins/view/view/Status.tsx"], existing(story))).toEqual(expected);
  });

  it("lists a changed part without a story", () => {
    expect(selectTargets(["src/ui/b/B.tsx", "src/ui/a/A.tsx"], existing("src/ui/other/A.stories.tsx"))).toEqual({
      withStory: [],
      withoutStory: ["src/ui/a/A.tsx", "src/ui/b/B.tsx"],
    });
  });

  it("ignores tests, generated files, other extensions and other folders", () => {
    const files = [
      "src/ui/a/A.test.tsx",
      "src/ui/a/Icons.generated.tsx",
      "src/ui/a/a.ts",
      "src/main.tsx",
      "src/uix/A.tsx",
      "docs/src/ui/A.tsx",
      "src/index.css",
    ];
    expect(selectTargets(files, () => true)).toEqual({ withStory: [], withoutStory: [] });
  });
});

describe("the pictures to take, from the index of Storybook", () => {
  const entry = (id, name, importPath, type = "story") => ({ id, name, importPath, type });
  const storybookIndex = {
    entries: {
      docs: entry("a--docs", "Docs", "./src/ui/a/A.stories.tsx", "docs"),
      idle: entry("a--idle", "待機", "./src/ui/a/A.stories.tsx"),
      failed: entry("a--failed", "失敗", "./src/ui/a/A.stories.tsx"),
      other: entry("b--idle", "待機", "./src/ui/b/B.stories.tsx"),
    },
  };
  const targets = { withStory: ["src/ui/a/A.tsx"], withoutStory: ["src/ui/c/C.tsx"] };

  it("are the stories of the selected parts only, without the documents", () => {
    expect(storyIdsOf(targets, storybookIndex)).toEqual(["a--idle", "a--failed"]);
    expect(manifestOf(targets, storybookIndex)).toEqual({
      parts: [
        {
          path: "src/ui/a/A.tsx",
          stories: [
            { name: "待機", light: "a--idle-light.png", dark: "a--idle-dark.png" },
            { name: "失敗", light: "a--failed-light.png", dark: "a--failed-dark.png" },
          ],
        },
      ],
      withoutStory: ["src/ui/c/C.tsx"],
    });
  });

  it("are refused when Storybook does not know the story file of a selected part", () => {
    const unknown = { withStory: ["src/ui/z/Z.tsx"], withoutStory: [] };
    expect(() => manifestOf(unknown, storybookIndex)).toThrow("no story in src/ui/z/Z.stories.tsx");
  });
});
