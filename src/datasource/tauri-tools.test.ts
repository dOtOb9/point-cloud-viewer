import { beforeEach, describe, expect, it, vi } from "vitest";
import { TauriSource } from "./tauri";

const core = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>(async () => undefined),
  convertFileSrc: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => core);

beforeEach(() => vi.clearAllMocks());

function invokedCommands(): string[] {
  return core.invoke.mock.calls.map((call) => call[0]);
}

describe("TauriSource.tools.cancel", () => {
  it("reaches the cancel command shared with conversion", async () => {
    new TauriSource().tools.cancel();
    await Promise.resolve();
    expect(invokedCommands()).toEqual(["cancel_las_conversion"]);
  });

  it("logs a failed cancel instead of throwing", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    core.invoke.mockRejectedValueOnce(new Error("no backend"));
    expect(() => new TauriSource().tools.cancel()).not.toThrow();
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith("cancelLasConversion failed", expect.any(Error)));
    logged.mockRestore();
  });
});
