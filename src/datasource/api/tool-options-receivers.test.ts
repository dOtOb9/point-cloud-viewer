import { describe, expect, it } from "vitest";

const RAW = import.meta.glob(["./tools.ts", "../web/web-tools.test.ts", "../tauri/tauri-tools.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function withLfLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function interfaceMemberNames(source: string, name: string): string[] {
  const lines = withLfLineEndings(source).split("\n");
  const start = lines.findIndex((line) => line.startsWith(`export interface ${name} {`));
  if (start < 0) return [];
  const end = lines.findIndex((line, i) => i > start && line.startsWith("}"));
  return lines
    .slice(start + 1, end)
    .map((line) => /^\s*(\w+)\??:/.exec(line)?.[1])
    .filter((member): member is string => member !== undefined);
}

const PLATFORM_TESTS = [withLfLineEndings(RAW["../web/web-tools.test.ts"]), withLfLineEndings(RAW["../tauri/tauri-tools.test.ts"])];

describe("each value in ToolOptions is checked where a platform reads it", () => {
  const members = interfaceMemberNames(RAW["./tools.ts"], "ToolOptions");

  it("reads the members of ToolOptions", () => {
    expect(members).toEqual(expect.arrayContaining(["onProgress", "tempDir", "isMobile"]));
  });

  it.each(members)("%s appears in a platform test (web-tools.test.ts or tauri-tools.test.ts)", (member) => {
    expect(PLATFORM_TESTS.some((test) => new RegExp(`\\b${member}\\b`).test(test))).toBe(true);
  });

  it("reads members whatever the line endings", () => {
    expect(interfaceMemberNames("export interface ToolOptions {\r\n  isMobile?: boolean;\r\n}\r\n", "ToolOptions")).toEqual(["isMobile"]);
  });
});
