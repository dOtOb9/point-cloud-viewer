import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RELEASES_URL = "https://github.com/dOtOb9/point-cloud-viewer/releases/download";
export const UPDATE_ENDPOINT = "https://github.com/dOtOb9/point-cloud-viewer/releases/latest/download/latest.json";

export function keyId(minisignFile) {
  const secondLine = Buffer.from(minisignFile, "base64").toString("utf8").split("\n")[1] ?? "";
  const id = Buffer.from(secondLine, "base64").subarray(2, 10);
  if (id.length !== 8) throw new Error("not a base64-encoded minisign key or signature");
  return id.toString("hex");
}

export function checkUpdaterConfig(updater) {
  if (!updater) throw new Error("plugins.updater is missing in src-tauri/tauri.conf.json");
  keyId(updater.pubkey);
  if (updater.endpoints?.length !== 1 || updater.endpoints[0] !== UPDATE_ENDPOINT) {
    throw new Error(`plugins.updater.endpoints must be ["${UPDATE_ENDPOINT}"]`);
  }
  if (updater.requireSignedVersion !== true) throw new Error("plugins.updater.requireSignedVersion must be true");
}

export function checkSignedWith(pubkey, { name, signature }) {
  if (keyId(signature) !== keyId(pubkey)) {
    throw new Error(`${name} is signed with a key that does not match plugins.updater.pubkey`);
  }
}

function onlyFileEndingWith(names, suffix) {
  const matches = names.filter((name) => name.endsWith(suffix));
  if (matches.length !== 1) throw new Error(`expected one file ending with ${suffix}, found ${matches.length}: ${matches}`);
  return matches[0];
}

export function latestJson(version, publishedAt, installers) {
  const platform = ({ name, signature }) => ({ signature, url: `${RELEASES_URL}/v${version}/${name}` });
  return {
    version,
    pub_date: publishedAt,
    platforms: {
      "windows-x86_64-nsis": platform(installers.nsis),
      "windows-x86_64-msi": platform(installers.msi),
    },
  };
}

export function findInstaller(folder, suffix) {
  const name = onlyFileEndingWith(readdirSync(folder), suffix);
  return { name, signature: readFileSync(join(folder, `${name}.sig`), "utf8").trim() };
}

function main() {
  const [bundleFolder, output] = process.argv.slice(2);
  if (!bundleFolder || !output) throw new Error("usage: node scripts/make-latest-json.mjs <target/release/bundle> <latest.json>");
  const { version, plugins } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  checkUpdaterConfig(plugins?.updater);
  const installers = {
    nsis: findInstaller(join(bundleFolder, "nsis"), `_${version}_x64-setup.exe`),
    msi: findInstaller(join(bundleFolder, "msi"), `_${version}_x64_ja-JP.msi`),
  };
  for (const installer of Object.values(installers)) checkSignedWith(plugins.updater.pubkey, installer);
  writeFileSync(output, `${JSON.stringify(latestJson(version, new Date().toISOString(), installers), null, 2)}\n`);
  console.log(`wrote ${output}: ${installers.nsis.name}, ${installers.msi.name}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
