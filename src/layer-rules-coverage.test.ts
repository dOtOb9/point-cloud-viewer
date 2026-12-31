// @vitest-environment node
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it, vi } from "vitest";

const ESLINT_UNDER_LOAD_TIMEOUT_MS = 60_000;
vi.setConfig({ testTimeout: ESLINT_UNDER_LOAD_TIMEOUT_MS });

const FILES_UNDER_NUMBERED_CONVENTIONS = ["src/app/x.ts", "src/app/x.test.ts", "src/renderer/x.ts", "src/ui/x.tsx", "src/state/x.ts", "src/datasource/x.ts"];

interface PatternCase {
  conventions: number[];
  docsPhrase: string;
  file: string;
  forbidden: string;
  mocksForbiddenInAppTests?: boolean;
}

const UNNORMALIZED_REGEX = String.raw`/\.(/|$)|^\./\.|(^|/)(?!\.\.?(/|$))[^/]+/\.\.(/|$)`;

const PATTERNS: Record<string, PatternCase> = {
  "^@tauri-apps/": { conventions: [2], docsPhrase: "@tauri-apps/", file: "src/ui/x.tsx", forbidden: "@tauri-apps/api/core" },
  "^react(-dom)?($|/)": { conventions: [3, 5], docsPhrase: "React", file: "src/app/x.ts", forbidden: "react-dom/client" },
  "(^|/)state/use[A-Z]": { conventions: [5], docsPhrase: "src/state/use", file: "src/app/x.ts", forbidden: "../state/useLayers" },
  [String.raw`(^|/)renderer/point-cloud-renderer(\.[cm]?[jt]sx?)?$`]: {
    conventions: [3],
    docsPhrase: "PointCloudRenderer",
    file: "src/ui/x.tsx",
    forbidden: "../renderer/point-cloud-renderer",
  },
  [UNNORMALIZED_REGEX]: { conventions: [], docsPhrase: "", file: "src/app/x.ts", forbidden: "../state/./layers" },
  [String.raw`(^|/)datasource/(tauri/tauri|web/web)(\.[cm]?[jt]sx?)?$`]: {
    conventions: [5],
    docsPhrase: "src/datasource/tauri",
    file: "src/app/x.ts",
    forbidden: "../datasource/tauri/tauri",
    mocksForbiddenInAppTests: true,
  },
};

const IMPORT_FORMS: Array<[string, (path: string) => string]> = [
  ["a value import", (path) => `import { a } from "${path}";`],
  ["a type import", (path) => `import type { A } from "${path}";`],
  ["a re-export", (path) => `export { a } from "${path}";`],
  ["a dynamic import with a string", (path) => `export const f = () => import("${path}");`],
  ["a dynamic import with a template literal", (path) => `export const f = () => import(\`${path}\`);`],
  ["an import() type", (path) => `export type A = import("${path}").A;`],
  ["a require with a string", (path) => `const r = require("${path}");`],
  ["a require with a template literal", (path) => `const r = require(\`${path}\`);`],
];

const MOCK_FORMS: Array<[string, (path: string) => string]> = ["mock", "doMock", "importActual", "importMock"].flatMap((name) => [
  [`vi.${name} with a string`, (path: string) => `import { vi } from "vitest";\nvi.${name}("${path}");`] as [string, (path: string) => string],
  [`vi.${name} with a template literal`, (path: string) => `import { vi } from "vitest";\nvi.${name}(\`${path}\`);`] as [string, (path: string) => string],
]);

let eslint: ESLint;

beforeAll(() => {
  eslint = new ESLint();
});

async function layerMessages(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId === "no-restricted-imports" || m.ruleId === "no-restricted-syntax").map((m) => m.message);
}

async function restrictedImportRegexes(filePath: string): Promise<string[]> {
  const config = await eslint.calculateConfigForFile(filePath);
  const rule = config.rules?.["no-restricted-imports"];
  const patterns: Array<{ regex: string }> = rule?.[1]?.patterns ?? [];
  return patterns.map((p) => p.regex);
}

const DOCS = import.meta.glob(["../CLAUDE.md", "../TaskSheets/ARCHITECTURE.md", "../docs/book/src/conventions.md"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function readLf(path: string): string {
  return DOCS[`../${path}`].replace(/\r\n?/g, "\n");
}

function numberedItem(text: string, heading: string, convention: number): string {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(heading));
  if (start < 0) return "";
  const out: string[] = [];
  let inside = false;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,3} /.test(line)) break;
    const item = /^(\d+)\. /.exec(line);
    if (item) inside = Number(item[1]) === convention;
    else if (line.trim() === "" && inside) inside = false;
    if (inside) out.push(line);
  }
  return out.join("\n");
}

function bookSection(text: string, convention: number): string {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`## 規約${convention}:`));
  if (start < 0) return "";
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

const CONVENTION_TEXTS: Array<[string, (convention: number) => string]> = [
  ["CLAUDE.md", (n) => numberedItem(readLf("CLAUDE.md"), "## 規約", n)],
  ["TaskSheets/ARCHITECTURE.md", (n) => numberedItem(readLf("TaskSheets/ARCHITECTURE.md"), "## 守る規約", n)],
  ["docs/book/src/conventions.md", (n) => bookSection(readLf("docs/book/src/conventions.md"), n)],
];

describe("every import rule of the numbered conventions is in the table below", () => {
  it("covers every restricted-import pattern of src/app, src/renderer, src/ui, src/state and src/datasource (a new one must be added here)", async () => {
    const used = new Set<string>();
    for (const file of FILES_UNDER_NUMBERED_CONVENTIONS) for (const regex of await restrictedImportRegexes(file)) used.add(regex);
    expect([...used].sort()).toEqual(Object.keys(PATTERNS).sort());
  });
});

describe.each(Object.entries(PATTERNS))("the import rule %s", (_regex, pattern) => {
  it.each(IMPORT_FORMS)("rejects %s", async (_form, code) => {
    expect(await layerMessages(pattern.file, code(pattern.forbidden))).not.toEqual([]);
  });

  it.runIf(pattern.mocksForbiddenInAppTests === true).each(MOCK_FORMS)("rejects %s in a test of src/app", async (_form, code) => {
    expect(await layerMessages("src/app/x.test.ts", code(pattern.forbidden))).not.toEqual([]);
  });

  it.each(pattern.conventions.flatMap((n) => CONVENTION_TEXTS.map(([doc, section]) => [doc, n, section] as const)))(
    "is written in %s under convention %i",
    (_doc, convention, section) => {
      expect(section(convention)).toContain(pattern.docsPhrase);
    },
  );
});

describe("reading the numbered conventions", () => {
  it("finds the text of each convention in every document", () => {
    for (const [, section] of CONVENTION_TEXTS) for (const n of [2, 3, 5]) expect(section(n).length).toBeGreaterThan(0);
  });

  it("stops a numbered item at the next item, so a phrase under convention 2 is not read as convention 5", () => {
    const text = "## 規約\n\n2. tauri の話\n   src/datasource/tauri の続き\n3. renderer\n5. React\n";
    expect(numberedItem(text, "## 規約", 5)).not.toContain("src/datasource/tauri");
    expect(numberedItem(text, "## 規約", 2)).toContain("src/datasource/tauri");
  });
});
