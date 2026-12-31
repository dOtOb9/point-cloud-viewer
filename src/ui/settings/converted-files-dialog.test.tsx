// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createConvertedFilesContext, refreshConvertedFiles } from "../../app/converted-files";
import type { ConvertedFile } from "../../datasource/api/converted-files";
import { ConvertedFilesDialog } from "./pages/ConvertedFilesDialog";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const A: ConvertedFile = { id: "1/a.copc.laz", name: "a.copc.laz", sizeBytes: 1024 ** 3, inUse: false };
const OPEN: ConvertedFile = { id: "2/b.copc.laz", name: "b.copc.laz", sizeBytes: 1024 ** 3, inUse: true };

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function show(files: ConvertedFile[]) {
  const remove = vi.fn<(ids: string[]) => Promise<void>>(async () => {});
  const context = createConvertedFilesContext({ list: async () => files, remove, reportError: vi.fn() });
  await act(async () => {
    root.render(<ConvertedFilesDialog convertedFiles={context} open onBack={() => {}} onClose={() => {}} />);
    await refreshConvertedFiles(context);
  });
  return remove;
}

const buttonsNamed = (name: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent === name);

describe("ConvertedFilesDialog", () => {
  it("shows the total size and offers no button for the file of an open layer", async () => {
    await show([A, OPEN]);

    expect(document.body.textContent).toContain("変換結果(2件、約2.0GiB)");
    expect(document.body.textContent).toContain("開いている");
    expect(buttonsNamed("消す")).toHaveLength(1);
  });

  it("removes one file, or every file that is not open", async () => {
    const remove = await show([A, OPEN]);

    await act(async () => buttonsNamed("消す")[0].click());
    expect(remove).toHaveBeenLastCalledWith([A.id]);

    await act(async () => buttonsNamed("開いていないものをすべて消す")[0].click());
    expect(remove).toHaveBeenLastCalledWith([A.id]);
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("shows why a removal was refused", async () => {
    const remove = await show([A]);
    remove.mockRejectedValueOnce("別の変換またはツールの処理が進行中です");

    await act(async () => buttonsNamed("すべて消す")[0].click());

    expect(document.querySelector('[role="alert"]')?.textContent).toBe("別の変換またはツールの処理が進行中です");
  });
});
