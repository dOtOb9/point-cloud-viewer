import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RELEASES_URL = "https://github.com/dOtOb9/point-cloud-viewer/releases/download";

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
  const { version } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const installers = {
    nsis: findInstaller(join(bundleFolder, "nsis"), `_${version}_x64-setup.exe`),
    msi: findInstaller(join(bundleFolder, "msi"), `_${version}_x64_ja-JP.msi`),
  };
  writeFileSync(output, `${JSON.stringify(latestJson(version, new Date().toISOString(), installers), null, 2)}\n`);
  console.log(`wrote ${output}: ${installers.nsis.name}, ${installers.msi.name}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
