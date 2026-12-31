import { describe, expect, it, vi } from "vitest";
import type { LatestRelease } from "../datasource/api/update-check";
import {
  checkForUpdateIfEnabled,
  createUpdateCheckContext,
  dismissUpdate,
  downloadLatestUpdate,
  downloadPercent,
  installDownloadedUpdate,
  openLatestRelease,
  setUpdateCheckEnabled,
  updateStatus,
  type UpdateCheckDeps,
} from "./update-check";

const NEWER: LatestRelease = { tagName: "v9.0.0", htmlUrl: "https://example.test/v9" };

function deps(overrides: Partial<UpdateCheckDeps> = {}): UpdateCheckDeps {
  return {
    checkingAllowed: true,
    getAppVersion: async () => "1.0.0",
    fetchLatestRelease: async () => NEWER,
    openReleasePage: vi.fn(async () => {}),
    downloadUpdate: vi.fn(async () => {}),
    installDownloadedUpdate: vi.fn(async () => {}),
    saveEnabled: vi.fn(),
    ...overrides,
  };
}

const statusOf = (ctx: ReturnType<typeof createUpdateCheckContext>) => updateStatus(ctx.state.get(), ctx.checkingAllowed);

describe("update check", () => {
  it("reports a newer release as available", async () => {
    const ctx = createUpdateCheckContext(deps(), true);
    const done = checkForUpdateIfEnabled(ctx);
    expect(statusOf(ctx)).toBe("checking");
    await done;
    expect(statusOf(ctx)).toBe("available");
    expect(ctx.state.get().currentVersion).toBe("1.0.0");
  });

  it("reports none when the latest release is not newer", async () => {
    const ctx = createUpdateCheckContext(deps({ fetchLatestRelease: async () => ({ ...NEWER, tagName: "v1.0.0" }) }), true);
    await checkForUpdateIfEnabled(ctx);
    expect(statusOf(ctx)).toBe("none");
    expect(ctx.state.get().latest).toBeNull();
  });

  it("ends the check quietly when reading the version fails", async () => {
    const ctx = createUpdateCheckContext(deps({ getAppVersion: () => Promise.reject(new Error("no")) }), true);
    await checkForUpdateIfEnabled(ctx);
    expect(statusOf(ctx)).toBe("none");
  });

  it("does not check while disabled or in development", async () => {
    const fetchLatestRelease = vi.fn(async () => NEWER);
    const disabled = createUpdateCheckContext(deps({ fetchLatestRelease }), false);
    await checkForUpdateIfEnabled(disabled);
    expect(statusOf(disabled)).toBe("disabled");
    const dev = createUpdateCheckContext(deps({ fetchLatestRelease, checkingAllowed: false }), true);
    await checkForUpdateIfEnabled(dev);
    expect(statusOf(dev)).toBe("disabled");
    expect(fetchLatestRelease).not.toHaveBeenCalled();
  });

  it("turning the check on saves it and checks; turning it off drops a check still running", async () => {
    let resolve: (r: LatestRelease) => void = () => {};
    const fetchLatestRelease = vi.fn(() => new Promise<LatestRelease>((r) => (resolve = r)));
    const d = deps({ fetchLatestRelease });
    const ctx = createUpdateCheckContext(d, false);
    setUpdateCheckEnabled(ctx, true);
    expect(d.saveEnabled).toHaveBeenCalledWith(true);
    expect(statusOf(ctx)).toBe("checking");
    setUpdateCheckEnabled(ctx, false);
    resolve(NEWER);
    await Promise.resolve();
    await Promise.resolve();
    expect(statusOf(ctx)).toBe("disabled");
    expect(ctx.state.get().latest).toBeNull();
  });

  it("dismissing hides the notice until the next check, and the release page opens the latest url", async () => {
    const d = deps();
    const ctx = createUpdateCheckContext(d, true);
    await checkForUpdateIfEnabled(ctx);
    dismissUpdate(ctx);
    expect(statusOf(ctx)).toBe("dismissed");
    await openLatestRelease(ctx);
    expect(d.openReleasePage).toHaveBeenCalledWith("https://example.test/v9");
    await checkForUpdateIfEnabled(ctx);
    expect(statusOf(ctx)).toBe("available");
  });
});

describe("installing the update", () => {
  it("shows the download percent, then waits for the user before closing the app", async () => {
    const seen: (number | null)[] = [];
    const d = deps({
      downloadUpdate: async (onProgress) => {
        for (const receivedBytes of [50, 100]) {
          onProgress({ receivedBytes, totalBytes: 200 });
          const { install } = ctx.state.get();
          if (install.phase === "downloading") seen.push(install.percent);
        }
      },
    });
    const ctx = createUpdateCheckContext(d, true);
    await downloadLatestUpdate(ctx);
    expect(seen).toEqual([25, 50]);
    expect(ctx.state.get().install.phase).toBe("downloaded");
    expect(d.installDownloadedUpdate).not.toHaveBeenCalled();
    await installDownloadedUpdate(ctx);
    expect(d.installDownloadedUpdate).toHaveBeenCalledTimes(1);
    expect(ctx.state.get().install.phase).toBe("installing");
  });

  it("does not start a second download while one is running or finished", async () => {
    let finish: () => void = () => {};
    const downloadUpdate = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const ctx = createUpdateCheckContext(deps({ downloadUpdate }), true);
    const first = downloadLatestUpdate(ctx);
    await downloadLatestUpdate(ctx);
    finish();
    await first;
    await downloadLatestUpdate(ctx);
    expect(downloadUpdate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["downloaded", async () => {}],
    ["failed", () => Promise.reject("offline")],
  ])("shows the notice again when a download put off by the user ends as %s", async (phase, downloadUpdate) => {
    const ctx = createUpdateCheckContext(deps({ downloadUpdate }), true);
    await checkForUpdateIfEnabled(ctx);
    const download = downloadLatestUpdate(ctx);
    dismissUpdate(ctx);
    expect(statusOf(ctx)).toBe("dismissed");
    await download;
    expect(ctx.state.get().install.phase).toBe(phase);
    expect(statusOf(ctx)).toBe("available");
  });

  it("does not install before the download has finished", async () => {
    const d = deps();
    const ctx = createUpdateCheckContext(d, true);
    await installDownloadedUpdate(ctx);
    expect(d.installDownloadedUpdate).not.toHaveBeenCalled();
  });

  it("keeps the reason of a failure and can be tried again", async () => {
    const downloadUpdate = vi.fn().mockRejectedValueOnce("offline").mockResolvedValueOnce(undefined);
    const installFails = vi.fn(() => Promise.reject("no permission"));
    const ctx = createUpdateCheckContext(deps({ downloadUpdate, installDownloadedUpdate: installFails }), true);
    await downloadLatestUpdate(ctx);
    expect(ctx.state.get().install).toEqual({ phase: "failed", message: "offline" });
    await downloadLatestUpdate(ctx);
    await installDownloadedUpdate(ctx);
    expect(ctx.state.get().install).toEqual({ phase: "failed", message: "no permission" });
  });

  it("a new check forgets the last failure but keeps a finished download", async () => {
    const downloadUpdate = vi.fn().mockRejectedValueOnce("offline").mockResolvedValueOnce(undefined);
    const ctx = createUpdateCheckContext(deps({ downloadUpdate }), true);
    await downloadLatestUpdate(ctx);
    await checkForUpdateIfEnabled(ctx);
    expect(ctx.state.get().install.phase).toBe("idle");
    await downloadLatestUpdate(ctx);
    await checkForUpdateIfEnabled(ctx);
    expect(ctx.state.get().install.phase).toBe("downloaded");
  });

  it("has no percent when the size of the download is unknown", () => {
    expect(downloadPercent({ receivedBytes: 10, totalBytes: null })).toBeNull();
    expect(downloadPercent({ receivedBytes: 10, totalBytes: 0 })).toBeNull();
  });
});
