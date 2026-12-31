import { basename } from "node:path/posix";
import { imagesOf } from "./manifest.mjs";

export const SECTION_START = "<!-- pr-screenshots:start -->";
export const SECTION_END = "<!-- pr-screenshots:end -->";
export const MAX_DESCRIPTION_LENGTH = 65536;
const IMAGE_WIDTH = 400;

function lineStartsOf(body, marker) {
  return [...body.matchAll(new RegExp(`^${marker}(?=\\r?$)`, "gm"))].map((match) => match.index);
}

function findSection(body) {
  const starts = lineStartsOf(body, SECTION_START);
  const ends = lineStartsOf(body, SECTION_END);
  if (starts.length === 0 && ends.length === 0) return null;
  if (starts.length !== 1 || ends.length !== 1 || ends[0] < starts[0]) {
    throw new Error(
      `the description must have one "${SECTION_START}" line and one "${SECTION_END}" line after it. ` +
        "Remove the broken section by hand and run this job again",
    );
  }
  return { start: starts[0], end: ends[0] + SECTION_END.length };
}

export function withSection(body, section) {
  const found = findSection(body);
  if (found) return body.slice(0, found.start) + section + body.slice(found.end);
  return body === "" ? section : `${body}\n\n${section}`;
}

export function withoutSection(body) {
  const found = findSection(body);
  if (!found) return body;
  const before = body.slice(0, found.start);
  const after = body.slice(found.end);
  return after === "" ? before.replace(/\r?\n\r?\n$/, "") : before + after;
}

function wrapped(lines) {
  return [SECTION_START, "## 画面", "", ...lines, SECTION_END].join("\n");
}

function introduction(headSha) {
  return `コミット ${headSha.slice(0, 7)} で変えた部品を、CI が Storybook で撮りました。この欄は、次の push で CI が書き換えます。`;
}

function partTable(part, imageUrl) {
  const image = (name, alt) => `<img src="${imageUrl(name)}" width="${IMAGE_WIDTH}" alt="${alt}">`;
  return [
    `### ${basename(part.path, ".tsx")}`,
    "",
    `\`${part.path}\``,
    "",
    "| 状態 | 明るいテーマ | 暗いテーマ |",
    "|---|---|---|",
    ...part.stories.map(
      ({ name, light, dark }) => `| ${name} | ${image(light, `${name}、明るいテーマ`)} | ${image(dark, `${name}、暗いテーマ`)} |`,
    ),
    "",
  ];
}

export function fullSection({ manifest, headSha, imageUrl }) {
  const missing = manifest.withoutStory.map((path) => `- \`${path}\``);
  return wrapped([
    introduction(headSha),
    "",
    ...manifest.parts.flatMap((part) => partTable(part, imageUrl)),
    ...(missing.length > 0 ? ["### story が無く、撮っていない部品", "", ...missing, ""] : []),
  ]);
}

export function shortSection({ manifest, headSha, imagesPageUrl }) {
  const imageCount = imagesOf(manifest).length;
  return wrapped([
    introduction(headSha),
    "",
    "説明の文字数の上限を超えるので、件数だけを載せます。",
    "",
    ...(imageCount > 0 ? [`- 撮った画像: [${imageCount} 枚](${imagesPageUrl})`] : []),
    `- story が無く、撮っていない部品: ${manifest.withoutStory.length} 個`,
    "",
  ]);
}

export function descriptionWithScreenshots(body, details) {
  const { manifest } = details;
  if (manifest.parts.length === 0 && manifest.withoutStory.length === 0) return withoutSection(body);
  const candidates = [fullSection(details), shortSection(details)].map((section) => withSection(body, section));
  const fitting = candidates.find((candidate) => candidate.length <= MAX_DESCRIPTION_LENGTH);
  if (fitting === undefined) throw new Error(`the description has no room for the screenshots (${body.length} characters now)`);
  return fitting;
}
