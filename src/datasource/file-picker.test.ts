// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { pickFilesToOpen } from "./file-picker";

function attachedInput(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('input[type="file"]');
}

function startPicking(): { picked: Promise<string[] | File[] | null>; input: HTMLInputElement } {
  const picked = pickFilesToOpen();
  const input = attachedInput();
  if (!input) throw new Error("the file input is not attached to the page");
  return { picked, input };
}

describe("pickFilesToOpen on the Web", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it("is already attached and hidden when the chooser opens", () => {
    let attachedAtClick = false;
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
      attachedAtClick = this.isConnected && this.hidden === true;
    });
    void pickFilesToOpen();
    expect(attachedAtClick).toBe(true);
  });

  it("returns the chosen files and removes the input", async () => {
    const { picked, input } = startPicking();
    const file = new File(["x"], "a.laz");
    Object.defineProperty(input, "files", { value: [file] });
    input.dispatchEvent(new Event("change"));
    expect(await picked).toEqual([file]);
    expect(attachedInput()).toBeNull();
  });

  it("returns null and removes the input when cancelled", async () => {
    const { picked, input } = startPicking();
    input.dispatchEvent(new Event("cancel"));
    expect(await picked).toBeNull();
    expect(attachedInput()).toBeNull();
  });
});
