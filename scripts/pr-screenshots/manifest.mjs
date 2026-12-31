import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const MANIFEST_NAME = "manifest.json";
export const THEMES = ["light", "dark"];
export const MAX_IMAGES = 400;
export const MAX_PARTS_WITHOUT_STORY = 1000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 1024 * 1024;

const PART_PATH = /^src\/(ui|plugins)(\/[A-Za-z0-9_-]+)+\.tsx$/;
const STORY_NAME = /^[\p{L}\p{N} ・（）()_-]{1,100}$/u;
const IMAGE_NAME = /^[a-z0-9][a-z0-9-]{0,199}\.png$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function fail(reason) {
  throw new Error(`${MANIFEST_NAME}: ${reason}`);
}

function checkKeys(value, keys, where) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${where} is not an object`);
  const found = Object.keys(value).sort().join(", ");
  const wanted = [...keys].sort().join(", ");
  if (found !== wanted) fail(`${where} has the keys "${found}" instead of "${wanted}"`);
}

function checkText(value, pattern, where) {
  if (typeof value !== "string" || !pattern.test(value)) fail(`${where} is not allowed: ${JSON.stringify(value)}`);
}

function checkList(value, where) {
  if (!Array.isArray(value)) fail(`${where} is not a list`);
}

function checkNoDuplicates(values, where) {
  if (new Set(values).size !== values.length) fail(`${where} has duplicates`);
}

export function imagesOf(manifest) {
  return manifest.parts.flatMap((part) => part.stories.flatMap((story) => THEMES.map((theme) => story[theme])));
}

export function checkManifest(manifest) {
  checkKeys(manifest, ["parts", "withoutStory"], "the manifest");
  checkList(manifest.parts, "parts");
  checkList(manifest.withoutStory, "withoutStory");
  for (const part of manifest.parts) {
    checkKeys(part, ["path", "stories"], "a part");
    checkText(part.path, PART_PATH, "the path of a part");
    checkList(part.stories, "stories");
    if (part.stories.length === 0) fail(`${part.path} has no stories`);
    for (const story of part.stories) {
      checkKeys(story, ["name", ...THEMES], "a story");
      checkText(story.name, STORY_NAME, "the name of a story");
      for (const theme of THEMES) checkText(story[theme], IMAGE_NAME, "the name of an image");
    }
  }
  for (const path of manifest.withoutStory) checkText(path, PART_PATH, "the path of a part without a story");
  if (manifest.withoutStory.length > MAX_PARTS_WITHOUT_STORY) fail(`more than ${MAX_PARTS_WITHOUT_STORY} parts without a story`);
  const images = imagesOf(manifest);
  if (images.length > MAX_IMAGES) fail(`${images.length} images, more than ${MAX_IMAGES}`);
  checkNoDuplicates(images, "the list of images");
  checkNoDuplicates([...manifest.parts.map((part) => part.path), ...manifest.withoutStory], "the list of parts");
  return manifest;
}

function readRegularFile(folder, name, maxBytes) {
  const path = join(folder, name);
  const stats = lstatSync(path);
  if (!stats.isFile()) throw new Error(`${name} is not a regular file`);
  if (stats.size > maxBytes) throw new Error(`${name} is ${stats.size} bytes, more than ${maxBytes}`);
  return readFileSync(path);
}

export function readCheckedScreenshots(folder) {
  const manifest = checkManifest(JSON.parse(readRegularFile(folder, MANIFEST_NAME, MAX_MANIFEST_BYTES).toString("utf8")));
  for (const name of imagesOf(manifest)) {
    const content = readRegularFile(folder, name, MAX_IMAGE_BYTES);
    if (!content.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw new Error(`${name} is not a PNG file`);
  }
  return manifest;
}
