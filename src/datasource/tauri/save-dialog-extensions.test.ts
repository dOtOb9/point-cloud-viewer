import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TextFileFormat } from "../api/DataSource";
import { TauriSource } from "./tauri";

const save = vi.fn<(options: unknown) => Promise<string | null>>(async () => null);

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: () => "" }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: (options: unknown) => save(options) }));

afterEach(() => save.mockClear());

const SOURCES = import.meta.glob("./tauri.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const SAVE_DIALOG = "saveFileDialog";

function descendantsOf(node: ts.Node): ts.Node[] {
  const children: ts.Node[] = [];
  node.forEachChild((child) => {
    children.push(child, ...descendantsOf(child));
  });
  return children;
}

function propertyOf(node: ts.Node | undefined, name: string): ts.Expression | undefined {
  if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
  return node.properties.filter(ts.isPropertyAssignment).find((property) => property.name.getText() === name)?.initializer;
}

function elementsOf(node: ts.Expression | undefined, what: string): ts.NodeArray<ts.Expression> {
  if (!node || !ts.isArrayLiteralExpression(node)) {
    throw new Error(`${what} of a save dialog is not written as an array, so this test cannot read it`);
  }
  return node.elements;
}

function enclosingFunctionName(node: ts.Node): string {
  if (ts.isFunctionDeclaration(node)) return node.name?.text ?? "";
  return node.parent ? enclosingFunctionName(node.parent) : "";
}

function saveDialogExtensions(sourceText: string) {
  const file = ts.createSourceFile("tauri.ts", sourceText, ts.ScriptTarget.Latest, true);
  const calls = descendantsOf(file)
    .filter(ts.isCallExpression)
    .filter((call) => call.expression.getText() === SAVE_DIALOG);
  const written: string[] = [];
  const passedIn: string[] = [];
  for (const call of calls) {
    for (const filter of elementsOf(propertyOf(call.arguments[0], "filters"), "filters")) {
      for (const extension of elementsOf(propertyOf(filter, "extensions"), "extensions")) {
        if (ts.isStringLiteralLike(extension)) written.push(extension.text);
        else passedIn.push(`${enclosingFunctionName(call)}: ${extension.getText()}`);
      }
    }
  }
  return { calls: calls.length, written, passedIn };
}

const TEXT_FILE_FORMATS: Record<TextFileFormat, true> = { csv: true, dxf: true };

describe("the extensions given to the save dialogs", () => {
  it("has no dot in any extension written at a save dialog, because Windows would add it to the name again", () => {
    const { calls, written } = saveDialogExtensions(SOURCES["./tauri.ts"]);

    expect(calls).toBeGreaterThan(0);
    expect(written.filter((extension) => extension.includes("."))).toEqual([]);
  });

  it("knows every place where the extension is passed in, so that each one is called through below", () => {
    expect(saveDialogExtensions(SOURCES["./tauri.ts"]).passedIn).toEqual(["chooseTextDestination: extension"]);
  });

  it.each(Object.keys(TEXT_FILE_FORMATS) as TextFileFormat[])("passes an extension without a dot for a %s file", async (format) => {
    await new TauriSource().tools.saveText("section", "text", format);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({ filters: [{ extensions: [expect.not.stringContaining(".")] }] });
  });
});
