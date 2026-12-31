import { describe, expect, it } from "vitest";
import { selectTargets } from "./targets.mjs";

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
