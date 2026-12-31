import { describe, expect, it } from "vitest";

const RAW = import.meta.glob(["../../../TaskSheets/ADR-0024-progressive-open.md", "./DataSource.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function withLfLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

const ADR = withLfLineEndings(RAW["../../../TaskSheets/ADR-0024-progressive-open.md"]);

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

const ADR_LINES = codeLines(lastTsBlockMentioning(ADR, "interface ConversionPreview"));
const SOURCE_LINES = codeLines(RAW["./DataSource.ts"]);

describe("ADR-0024 revision (PF-1b): the preview shape in the ADR is the shape in DataSource.ts", () => {
  it.each(["PreviewNodeInfo", "PreviewNodeReplacement", "ConversionPreview"])("interface %s has the members the ADR lists", (name) => {
    const inAdr = interfaceMembers(ADR_LINES, name);
    expect(inAdr.length).toBeGreaterThan(0);
    const header = ADR_LINES.find((line) => line.startsWith(`interface ${name}`));
    expect(SOURCE_LINES).toContain(header);
    expect(interfaceMembers(SOURCE_LINES, name)).toEqual(inAdr);
  });

  it("PrepareOptions has the onPreview the ADR names", () => {
    const onPreview = ADR_LINES.find((line) => line.startsWith("onPreview?:"));
    expect(onPreview).toBeDefined();
    expect(interfaceMembers(SOURCE_LINES, "PrepareOptions")).toContain(onPreview);
  });
});
