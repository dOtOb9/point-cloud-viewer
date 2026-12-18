import { describe, expect, it, vi } from "vitest";
import type { LatestRelease } from "../datasource/update-check";
import {
  checkForUpdateIfEnabled,
  createUpdateCheckContext,
  dismissUpdate,
  openLatestRelease,
  setUpdateCheckEnabled,
  updateStatus,
  type UpdateCheckDeps,
} from "./update-check";

const NEWER: LatestRelease = { tagName: "v9.0.0", htmlUrl: "https://example.test/v9", body: "" };

function deps(overrides: Partial<UpdateCheckDeps> = {}): UpdateCheckDeps {
  return {
    checkingAllowed: true,
    getAppVersion: async () => "1.0.0",
    fetchLatestRelease: async () => NEWER,
    openReleasePage: vi.fn(async () => {}),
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
