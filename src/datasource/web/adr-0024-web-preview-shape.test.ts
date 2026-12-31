import { describe, expect, it } from "vitest";

const RAW = import.meta.glob(["../../../TaskSheets/ADR-0024-progressive-open.md", "../api/DataSource.ts", "./web-protocol.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function withLfLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function lastTsBlockMentioning(markdown: string, word: string): string {
  const blocks = [...withLfLineEndings(markdown).matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]).filter((b) => b.includes(word));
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

const ADR_LINES = codeLines(lastTsBlockMentioning(RAW["../../../TaskSheets/ADR-0024-progressive-open.md"], "interface ConvertPreviewResponse"));
const PROTOCOL_LINES = codeLines(RAW["./web-protocol.ts"]);
const DATA_SOURCE_LINES = codeLines(RAW["../api/DataSource.ts"]);

describe("ADR-0024 revision (PF-1d): the Web preview messages in the ADR are the ones in web-protocol.ts", () => {
  it.each(["PreviewReadNodeRequest", "PreviewDiscardRequest", "ConvertPreviewResponse", "PreviewNodeResponse", "PreviewDiscardedResponse"])(
    "interface %s has the members the ADR lists",
    (name) => {
      const inAdr = interfaceMembers(ADR_LINES, name);
      expect(inAdr.length).toBeGreaterThan(0);
      expect(interfaceMembers(PROTOCOL_LINES, name)).toEqual(inAdr);
    },
  );

  it("PrepareOptions has the previewPointCap the ADR names, and convertStart carries it", () => {
    expect(ADR_LINES).toContain("previewPointCap?: number");
    expect(interfaceMembers(DATA_SOURCE_LINES, "PrepareOptions")).toContain("previewPointCap?: number");
    expect(ADR_LINES).toContain("previewPointCap: number | null");
    expect(interfaceMembers(PROTOCOL_LINES, "ConvertStartRequest")).toContain("previewPointCap: number | null");
  });
});
