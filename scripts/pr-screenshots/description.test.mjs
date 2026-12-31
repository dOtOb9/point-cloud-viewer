import { describe, expect, it } from "vitest";
import {
  descriptionWithScreenshots,
  fullSection,
  MAX_DESCRIPTION_LENGTH,
  SECTION_END,
  SECTION_START,
  shortSection,
  withoutSection,
  withSection,
} from "./description.mjs";

const EMPTY = { parts: [], withoutStory: [] };

function detailsOf(manifest, headSha = "0123456789abcdef0123456789abcdef01234567") {
  return {
    manifest,
    headSha,
    imageUrl: (name) => `https://images.example/${name}`,
    imagesPageUrl: "https://images.example/all",
  };
}

const oneStory = {
  parts: [{ path: "src/ui/status/Notice.tsx", stories: [{ name: "失敗", light: "n--failed-light.png", dark: "n--failed-dark.png" }] }],
  withoutStory: [],
};
const oneMissing = { parts: [], withoutStory: ["src/ui/a/A.tsx"] };

const section = (text) => `${SECTION_START}\n${text}\n${SECTION_END}`;

const BODIES = [
  ["empty", ""],
  ["plain", "説明"],
  ["ending with line breaks", "説明\n\n\n"],
  ["with CRLF", "## 目的\r\n\r\n- [x] a\r\n"],
  ["with replacement patterns", "$& $1 $$ $`"],
  ["ending with a code block", "```\ncode\n```"],
  ["quoting the markers in a sentence", `欄は \`${SECTION_START}\` と \`${SECTION_END}\` で囲む`],
];

describe("the screenshot section", () => {
  it("shows both themes of each story", () => {
    const text = fullSection(detailsOf(oneStory));
    expect(text).toContain("### Notice\n\n`src/ui/status/Notice.tsx`");
    expect(text).toContain(
      '| 失敗 | <img src="https://images.example/n--failed-light.png" width="400" alt="失敗、明るいテーマ"> | <img src="https://images.example/n--failed-dark.png" width="400" alt="失敗、暗いテーマ"> |',
    );
    expect(text).toContain("0123456");
    expect(text).not.toContain("story が無く");
  });

  it("names the parts without a story, even when there is no picture", () => {
    expect(fullSection(detailsOf(oneMissing))).toContain("- `src/ui/a/A.tsx`");
  });
});

describe("rewriting the description", () => {
  it.each(BODIES)("adds, replaces and removes the section of a description %s without changing the rest", (_, body) => {
    const added = withSection(body, section("one"));
    expect(added.startsWith(body)).toBe(true);
    expect(added.endsWith(section("one"))).toBe(true);
    expect(withSection(added, section("one"))).toBe(added);
    expect(withSection(added, section("$& two"))).toBe(added.replace("\none\n", () => "\n$& two\n"));
    expect(withoutSection(added)).toBe(body);
    expect(withoutSection(body)).toBe(body);
  });

  it("keeps the text before and after a section that was moved, with CRLF", () => {
    const before = "前\r\n\r\n";
    const after = "\r\n\r\n後\r\n";
    const body = before + section("one").replaceAll("\n", "\r\n") + after;
    expect(withSection(body, section("two"))).toBe(before + section("two") + after);
    expect(withoutSection(body)).toBe(before + after);
  });

  it.each([
    ["no end", SECTION_START],
    ["no start", SECTION_END],
    ["the end first", `${SECTION_END}\n${SECTION_START}`],
    ["two sections", `${section("one")}\n${section("two")}`],
  ])("refuses a description with %s instead of guessing", (_, body) => {
    expect(() => withSection(body, section("new"))).toThrow("by hand");
    expect(() => withoutSection(body)).toThrow("by hand");
  });
});

describe("the description of a pull request", () => {
  it("has one section after two runs", () => {
    const first = descriptionWithScreenshots("説明", detailsOf(oneStory));
    const second = descriptionWithScreenshots(first, detailsOf(oneMissing, "f".repeat(40)));
    expect(second.split(SECTION_START)).toHaveLength(2);
    expect(second).toContain("src/ui/a/A.tsx");
    expect(second).not.toContain("n--failed");
  });

  it("loses the section, or stays as it is, when no part changed", () => {
    expect(descriptionWithScreenshots(descriptionWithScreenshots("説明", detailsOf(oneStory)), detailsOf(EMPTY))).toBe("説明");
    expect(descriptionWithScreenshots("説明", detailsOf(EMPTY))).toBe("説明");
  });

  it("gets the short section only when the full one does not fit", () => {
    const details = detailsOf(oneStory);
    const room = MAX_DESCRIPTION_LENGTH - fullSection(details).length - "\n\n".length;
    expect(descriptionWithScreenshots("a".repeat(room), details)).toHaveLength(MAX_DESCRIPTION_LENGTH);
    const shortened = descriptionWithScreenshots("a".repeat(room + 1), details);
    expect(shortened.endsWith(shortSection(details))).toBe(true);
    expect(shortened).toContain("[2 枚](https://images.example/all)");
  });

  it("is refused when even the short section does not fit", () => {
    expect(() => descriptionWithScreenshots("a".repeat(MAX_DESCRIPTION_LENGTH), detailsOf(oneStory))).toThrow("no room");
  });
});
