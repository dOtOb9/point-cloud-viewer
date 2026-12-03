import { describe, expect, it } from "vitest";

const RAW = import.meta.glob(
  [
    "../../TaskSheets/ADR-0024-progressive-open.md",
    "./point-cloud-renderer.ts",
    "./node-selection.ts",
    "./layer-nodes.ts",
    "./render-stats.ts",
    "./node-cache.ts",
    "./node-loader.ts",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

function withLfLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

const ADR = withLfLineEndings(RAW["../../TaskSheets/ADR-0024-progressive-open.md"]);
const SOURCE_FILES = Object.entries(RAW).filter(([path]) => path.endsWith(".ts"));

function lastTsBlockMentioning(markdown: string, word: string): string {
  const blocks = [...markdown.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]).filter((b) => b.includes(word));
  return blocks[blocks.length - 1] ?? "";
}

function codeLines(text: string): string[] {
  return withLfLineEndings(text)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => line.replace(/^export /, "").replace(/\s*[{;]$/, ""));
}

function interfaceMembers(lines: string[], name: string): string[] {
  const start = lines.findIndex((line) => line.startsWith(`interface ${name}`));
  if (start < 0) return [];
  const end = lines.indexOf("}", start);
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

const ADR_LINES = codeLines(lastTsBlockMentioning(ADR, "replaceLayerHierarchy"));
const SOURCE_LINES = SOURCE_FILES.flatMap(([, text]) => codeLines(text));

describe("ADR-0024 revision (PF-1a): the renderer API in the ADR is the API in the code", () => {
  it("finds the revision block", () => {
    expect(ADR_LINES).toContain("replaceLayerHierarchy(layerId: string, hierarchy: LayerHierarchyNode[], replacements: readonly NodeReplacement[]): void");
  });

  it.each(ADR_LINES.filter((line) => /^\w+\(/.test(line)))("the method signature %s is in the code", (line) => {
    expect(SOURCE_LINES).toContain(line);
  });

  it.each(["LayerHierarchyNode", "NodeReplacement", "LayerStats"])("interface %s has the members the ADR lists", (name) => {
    const inAdr = interfaceMembers(ADR_LINES, name);
    expect(inAdr.length).toBeGreaterThan(0);
    const header = ADR_LINES.find((line) => line.startsWith(`interface ${name}`));
    expect(SOURCE_LINES).toContain(header);
    expect(interfaceMembers(SOURCE_LINES, name)).toEqual(inAdr);
  });
});
