import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkManifest,
  imagesOf,
  MANIFEST_NAME,
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  MAX_MANIFEST_BYTES,
  MAX_PARTS_WITHOUT_STORY,
  readCheckedScreenshots,
} from "./manifest.mjs";

const PNG = Buffer.from("89504e470d0a1a0a00", "hex");

function story(id = "notice--idle", name = "ダウンロード中") {
  return { name, light: `${id}-light.png`, dark: `${id}-dark.png` };
}

function manifestWith(change = {}) {
  return { parts: [{ path: "src/ui/status/Notice.tsx", stories: [story()] }], withoutStory: ["src/plugins/map/view/Map.tsx"], ...change };
}

function manifestWithPart(change) {
  return manifestWith({ parts: [{ path: "src/ui/status/Notice.tsx", stories: [story()], ...change }] });
}

function manifestWithStory(change) {
  return manifestWithPart({ stories: [{ ...story(), ...change }] });
}

function manifestWithStories(count) {
  return manifestWithPart({ stories: Array.from({ length: count }, (_, i) => story(`notice--s${i}`)) });
}

function manifestWithMissing(count) {
  return manifestWith({ withoutStory: Array.from({ length: count }, (_, i) => `src/ui/a/P${i}.tsx`) });
}

describe("checking the list of pictures", () => {
  it("accepts a correct list and an empty list", () => {
    expect(checkManifest(manifestWith())).toEqual(manifestWith());
    expect(() => checkManifest({ parts: [], withoutStory: [] })).not.toThrow();
  });

  it("accepts the story names used in this repository", () => {
    for (const name of ["Preparing", "Long Message", "確認しない", "失敗（署名）", "EDL-1 ・ 2"]) {
      expect(() => checkManifest(manifestWithStory({ name }))).not.toThrow();
    }
  });

  it.each([
    ["not an object", [], "is not an object"],
    ["null", null, "is not an object"],
    ["an extra key", manifestWith({ extra: 1 }), "has the keys"],
    ["a missing key", { parts: [] }, "has the keys"],
    ["parts that are not a list", manifestWith({ parts: {} }), "parts is not a list"],
    ["missing parts that are not a list", manifestWith({ withoutStory: "a" }), "withoutStory is not a list"],
    ["an extra key in a part", manifestWithPart({ extra: 1 }), "a part has the keys"],
    ["stories that are not a list", manifestWithPart({ stories: {} }), "stories is not a list"],
    ["a part without stories", manifestWithPart({ stories: [] }), "has no stories"],
    ["an extra key in a story", manifestWithStory({ extra: 1 }), "a story has the keys"],
    ["a path that leaves src/ui", manifestWithPart({ path: "src/ui/../../a.tsx" }), "the path of a part"],
    ["a path in another folder", manifestWithPart({ path: "src/app/A.tsx" }), "the path of a part"],
    ["a path with Markdown", manifestWithPart({ path: "src/ui/a`b.tsx" }), "the path of a part"],
    ["a path with a line break at the end", manifestWithPart({ path: "src/ui/a.tsx\n" }), "the path of a part"],
    ["a path that is not text", manifestWithPart({ path: ["src/ui/a.tsx"] }), "the path of a part"],
    ["a bad path of a part without a story", manifestWith({ withoutStory: ["src/ui/a.tsx\n@all"] }), "without a story"],
    ["HTML in a story name", manifestWithStory({ name: "<img>" }), "the name of a story"],
    ["a table separator in a story name", manifestWithStory({ name: "a|b" }), "the name of a story"],
    ["a mention in a story name", manifestWithStory({ name: "@all" }), "the name of a story"],
    ["a line break in a story name", manifestWithStory({ name: "a\nb" }), "the name of a story"],
    ["a long story name", manifestWithStory({ name: "a".repeat(101) }), "the name of a story"],
    ["an image in another folder", manifestWithStory({ light: "../a.png" }), "the name of an image"],
    ["an image with an absolute path", manifestWithStory({ light: "/a.png" }), "the name of an image"],
    ["an image with another extension", manifestWithStory({ dark: "a.html" }), "the name of an image"],
    ["the same image twice", manifestWithStory({ light: "a.png", dark: "a.png" }), "images has duplicates"],
    ["the same part twice", manifestWith({ withoutStory: ["src/ui/status/Notice.tsx"] }), "parts has duplicates"],
  ])("refuses %s", (_, manifest, message) => {
    expect(() => checkManifest(manifest)).toThrow(message);
  });

  it("accepts the largest allowed lists and refuses one more", () => {
    expect(() => checkManifest(manifestWithStories(MAX_IMAGES / 2))).not.toThrow();
    expect(() => checkManifest(manifestWithStories(MAX_IMAGES / 2 + 1))).toThrow("more than 400");
    expect(() => checkManifest(manifestWithMissing(MAX_PARTS_WITHOUT_STORY))).not.toThrow();
    expect(() => checkManifest(manifestWithMissing(MAX_PARTS_WITHOUT_STORY + 1))).toThrow("more than 1000");
  });
});

describe("reading the received pictures", () => {
  let folder;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "pcv-received-screenshots-"));
    writeFileSync(join(folder, MANIFEST_NAME), JSON.stringify(manifestWith()));
    for (const name of imagesOf(manifestWith())) writeFileSync(join(folder, name), PNG);
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it("accepts pictures that match the list", () => {
    expect(readCheckedScreenshots(folder)).toEqual(manifestWith());
  });

  it("refuses a missing picture", () => {
    rmSync(join(folder, "notice--idle-dark.png"));
    expect(() => readCheckedScreenshots(folder)).toThrow("notice--idle-dark.png");
  });

  it("refuses a file that is not a PNG", () => {
    writeFileSync(join(folder, "notice--idle-dark.png"), "<html></html>");
    expect(() => readCheckedScreenshots(folder)).toThrow("notice--idle-dark.png is not a PNG file");
  });

  it("refuses a folder with the name of a picture", () => {
    rmSync(join(folder, "notice--idle-dark.png"));
    mkdirSync(join(folder, "notice--idle-dark.png"));
    expect(() => readCheckedScreenshots(folder)).toThrow("not a regular file");
  });

  it("accepts a picture of the largest size and refuses one more byte", () => {
    writeFileSync(join(folder, "notice--idle-dark.png"), Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES - PNG.length)]));
    expect(() => readCheckedScreenshots(folder)).not.toThrow();
    writeFileSync(join(folder, "notice--idle-dark.png"), Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES - PNG.length + 1)]));
    expect(() => readCheckedScreenshots(folder)).toThrow("more than");
  });

  it("refuses a list that is too large to read", () => {
    writeFileSync(join(folder, MANIFEST_NAME), JSON.stringify(manifestWith()) + " ".repeat(MAX_MANIFEST_BYTES));
    expect(() => readCheckedScreenshots(folder)).toThrow("manifest.json is");
  });
});
