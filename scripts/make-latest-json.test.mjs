import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkSignedWith, checkUpdaterConfig, findInstaller, latestJson, UPDATE_ENDPOINT } from "./make-latest-json.mjs";

describe("latest.json", () => {
  it("points each installer type to its own file and signature", () => {
    const json = latestJson("0.2.0", "2026-12-31T00:00:00.000Z", {
      nsis: { name: "app_0.2.0_x64-setup.exe", signature: "exe-sig" },
      msi: { name: "app_0.2.0_x64_ja-JP.msi", signature: "msi-sig" },
    });
    expect(json.version).toBe("0.2.0");
    expect(json.platforms["windows-x86_64-nsis"]).toEqual({
      signature: "exe-sig",
      url: "https://github.com/dOtOb9/point-cloud-viewer/releases/download/v0.2.0/app_0.2.0_x64-setup.exe",
    });
    expect(json.platforms["windows-x86_64-msi"]).toEqual({
      signature: "msi-sig",
      url: "https://github.com/dOtOb9/point-cloud-viewer/releases/download/v0.2.0/app_0.2.0_x64_ja-JP.msi",
    });
  });
});

const minisign = (id) => {
  const body = Buffer.concat([Buffer.from("Ed"), Buffer.from(id, "hex"), Buffer.alloc(32)]).toString("base64");
  return Buffer.from(`untrusted comment: test\n${body}\n`).toString("base64");
};

describe("the updater settings", () => {
  const good = { pubkey: minisign("0011223344556677"), endpoints: [UPDATE_ENDPOINT], requireSignedVersion: true };

  it("in tauri.conf.json are complete, because the desktop app cannot start without them", () => {
    checkUpdaterConfig(JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).plugins?.updater);
  });

  it("are refused when a part is missing or wrong", () => {
    expect(() => checkUpdaterConfig(good)).not.toThrow();
    expect(() => checkUpdaterConfig(undefined)).toThrow("missing");
    expect(() => checkUpdaterConfig({ ...good, pubkey: "abc" })).toThrow("minisign");
    expect(() => checkUpdaterConfig({ ...good, endpoints: [] })).toThrow("endpoints");
    expect(() => checkUpdaterConfig({ ...good, requireSignedVersion: false })).toThrow("requireSignedVersion");
  });

  it("refuse an installer signed with another key", () => {
    expect(() => checkSignedWith(good.pubkey, { name: "a.exe", signature: good.pubkey })).not.toThrow();
    expect(() => checkSignedWith(good.pubkey, { name: "a.exe", signature: minisign("ffeeddccbbaa9988") })).toThrow("a.exe");
  });
});

describe("finding an installer", () => {
  let folder;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "pcv-latest-json-"));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it("reads the signature next to the installer and ignores the other language", () => {
    for (const name of ["app_1.0.0_x64_en-US.msi", "app_1.0.0_x64_ja-JP.msi"]) {
      writeFileSync(join(folder, name), "installer");
      writeFileSync(join(folder, `${name}.sig`), `sig of ${name}\n`);
    }
    expect(findInstaller(folder, "_1.0.0_x64_ja-JP.msi")).toEqual({
      name: "app_1.0.0_x64_ja-JP.msi",
      signature: "sig of app_1.0.0_x64_ja-JP.msi",
    });
  });

  it("fails when the installer or its signature is missing", () => {
    expect(() => findInstaller(folder, ".exe")).toThrow("found 0");
    writeFileSync(join(folder, "app.exe"), "installer");
    expect(() => findInstaller(folder, ".exe")).toThrow("app.exe.sig");
  });
});
