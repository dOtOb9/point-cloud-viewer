import { describe, expect, it } from "vitest";

const RAW = import.meta.glob(["../../TaskSheets/ADR-0024-progressive-open.md", "./preview-layer.ts", "../renderer/layer-input.ts", "../state/layers.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function withLfLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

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

function unionMembers(lines: string[], name: string): string[] {
  const start = lines.indexOf(`type ${name} =`);
  if (start < 0) return [];
  const members: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("|")) break;
    members.push(line);
  }
  return members;
}

const ADR_LINES = codeLines(lastTsBlockMentioning(withLfLineEndings(RAW["../../TaskSheets/ADR-0024-progressive-open.md"]), "PreviewMsg"));
const PREVIEW_LINES = codeLines(RAW["./preview-layer.ts"]);
const LAYER_INPUT_LINES = codeLines(RAW["../renderer/layer-input.ts"]);
const LAYERS_LINES = codeLines(RAW["../state/layers.ts"]);

describe("ADR-0024 revision (PF-1c): the preview layer's shape in the ADR is the shape in the code", () => {
  it.each(["PreviewRun", "PreviewModel", "PreviewEffects"])("interface %s has the members the ADR lists", (name) => {
    const inAdr = interfaceMembers(ADR_LINES, name);
    expect(inAdr.length).toBeGreaterThan(0);
    expect(interfaceMembers(PREVIEW_LINES, name)).toEqual(inAdr);
  });

  it("PreviewMsg has the messages the ADR lists", () => {
    const inAdr = unionMembers(ADR_LINES, "PreviewMsg");
    expect(inAdr.length).toBeGreaterThan(0);
    expect(unionMembers(PREVIEW_LINES, "PreviewMsg")).toEqual(inAdr);
  });

  it("PreviewPhase and NewLayerCamera are the types the ADR names", () => {
    const phase = ADR_LINES.find((line) => line.startsWith("type PreviewPhase ="));
    const camera = ADR_LINES.find((line) => line.startsWith("type NewLayerCamera ="));
    expect(phase).toBeDefined();
    expect(camera).toBeDefined();
    expect(PREVIEW_LINES).toContain(phase);
    expect(LAYER_INPUT_LINES).toContain(camera);
    expect(interfaceMembers(LAYER_INPUT_LINES, "LayerInput")).toContain("camera?: NewLayerCamera");
  });

  it("ViewerLayer has the provisional field the ADR names", () => {
    expect(interfaceMembers(LAYERS_LINES, "ViewerLayer")).toContain("provisional?: true");
  });
});
