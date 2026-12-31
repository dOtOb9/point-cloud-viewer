import { describe, expect, it } from "vitest";

const RAW = import.meta.glob(["../../../TaskSheets/ADR-0025-tools-in-datasource.md", "./DataSource.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function withLfLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

const ADR_0025 = withLfLineEndings(RAW["../../../TaskSheets/ADR-0025-tools-in-datasource.md"]);
const DATA_SOURCE = withLfLineEndings(RAW["./DataSource.ts"]);

const PARTS_MARK = "口の一覧:";

function declarationLines(text: string): string[] {
  return withLfLineEndings(text)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => line.replace(/^export /, ""));
}

function interfaceMembers(text: string, name: string): string[] {
  const lines = declarationLines(text);
  const start = lines.findIndex((line) => line.startsWith(`interface ${name} {`));
  if (start < 0) return [];
  const end = lines.indexOf("}", start);
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

function memberName(member: string): string {
  return /^(\w+)/.exec(member)?.[1] ?? "";
}

function tsBlocksOf(markdown: string): string[] {
  return [...markdown.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]);
}

function lastPartsLine(markdown: string): string[] {
  const lines = markdown.split("\n").filter((line) => line.startsWith(PARTS_MARK));
  const last = lines[lines.length - 1] ?? "";
  return [...last.matchAll(/`(\w+)`/g)].map((m) => m[1]);
}

function typeLine(text: string, name: string): string | undefined {
  return declarationLines(text).find((line) => line.startsWith(`type ${name} =`));
}

describe("ADR-0025 and src/datasource/api/DataSource.ts declare the same tool backend", () => {
  const declarations = tsBlocksOf(ADR_0025).filter((block) => block.includes("interface PointCloudToolBackend"));
  const adrBlock = declarations[declarations.length - 1] ?? "";

  it("the ADR has the declaration", () => {
    expect(interfaceMembers(adrBlock, "PointCloudToolBackend").length).toBeGreaterThan(0);
  });

  it("PointCloudToolBackend has the same members in the ADR and in the code, both ways", () => {
    expect(interfaceMembers(adrBlock, "PointCloudToolBackend")).toEqual(interfaceMembers(DATA_SOURCE, "PointCloudToolBackend"));
  });

  it.each(["SaveDestination", "TextFileFormat"])("type %s is the same in the ADR and in the code", (name) => {
    expect(typeLine(adrBlock, name)).toBeDefined();
    expect(typeLine(adrBlock, name)).toBe(typeLine(DATA_SOURCE, name));
  });

  it(`the last "${PARTS_MARK}" line names exactly the members of PointCloudToolBackend`, () => {
    expect(lastPartsLine(ADR_0025)).toEqual(interfaceMembers(DATA_SOURCE, "PointCloudToolBackend").map(memberName));
  });

  it("DataSource holds the backend as tools", () => {
    expect(interfaceMembers(DATA_SOURCE, "DataSource")).toContain("readonly tools: PointCloudToolBackend;");
  });

  it("reads the members whatever the line endings", () => {
    const crlf = "export interface PointCloudToolBackend {\r\n  cancel(): void;\r\n}\r\n";
    expect(interfaceMembers(crlf, "PointCloudToolBackend")).toEqual(["cancel(): void;"]);
  });
});
