import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onAndroidBackButton, TauriSource } from "./tauri";

const appApi = vi.hoisted(() => ({
  getVersion: vi.fn(),
  onBackButtonPress: vi.fn(async () => ({ unregister: async () => {} })),
}));
vi.mock("@tauri-apps/api/app", () => appApi);
const pathApi = vi.hoisted(() => ({ basename: vi.fn(async () => "駅前.copc.laz") }));
vi.mock("@tauri-apps/api/path", () => pathApi);

const DOCUMENT = "content://com.android.providers.downloads.documents/document/msf%3A37";

function runOn(userAgent: string): void {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
  vi.stubGlobal("navigator", { userAgent });
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe("on Android", () => {
  beforeEach(() => runOn("Mozilla/5.0 (Linux; Android 13)"));

  it("names a document as the device names it", async () => {
    expect(await new TauriSource().fileNameOf(DOCUMENT)).toBe("駅前.copc.laz");
  });

  it("falls back to the last part of the address when the device gives no name", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    pathApi.basename.mockRejectedValueOnce(new Error("no name"));
    expect(await new TauriSource().fileNameOf(DOCUMENT)).toBe("msf%3A37");
    expect(warned).toHaveBeenCalledTimes(1);
    warned.mockRestore();
  });

  it("listens to the back button", async () => {
    await onAndroidBackButton(() => {});
    expect(appApi.onBackButtonPress).toHaveBeenCalledTimes(1);
  });
});

describe("on Windows", () => {
  beforeEach(() => runOn("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"));

  it("takes the name from the path and does not listen to the back button", async () => {
    expect(await new TauriSource().fileNameOf("C:\\測量\\駅.laz")).toBe("駅.laz");
    await onAndroidBackButton(() => {});
    expect(pathApi.basename).not.toHaveBeenCalled();
    expect(appApi.onBackButtonPress).not.toHaveBeenCalled();
  });
});
