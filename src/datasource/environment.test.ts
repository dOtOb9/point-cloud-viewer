import { afterEach, describe, expect, it, vi } from "vitest";
import { canExportPointClouds } from "./environment";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

afterEach(() => vi.unstubAllGlobals());

describe("canExportPointClouds", () => {
  it.each([
    ["the Android app", ANDROID, true, false],
    ["the desktop app", WINDOWS, true, true],
    ["the web version on an Android phone", ANDROID, false, true],
    ["the web version on a computer", WINDOWS, false, true],
  ])("for %s", (_name, userAgent, isApp, expected) => {
    vi.stubGlobal("navigator", { userAgent });
    vi.stubGlobal("window", isApp ? { __TAURI_INTERNALS__: {} } : {});

    expect(canExportPointClouds()).toBe(expected);
  });
});
