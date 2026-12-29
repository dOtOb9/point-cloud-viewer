import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const USAGE = `usage: node scripts/check-gpkg-wasm.mjs [--build-only] [--out-dir <dir>]

Builds crates/pcv-gpkg (through its wasm_smoke example) for wasm32-unknown-unknown in release, with the zig cc that
tools/wasm-cc pins as the C compiler for SQLite. Nothing is installed outside this checkout.
Without --build-only it then runs wasm-bindgen (the version in Cargo.lock), calls the wasm in Node.js and reads the
GeoPackage it wrote with node:sqlite. The outputs go to --out-dir, or to a new folder in the temporary directory.
Needs uv, the wasm32-unknown-unknown target of rustup and, without --build-only, the wasm-bindgen CLI.
Honors CARGO_TARGET_DIR.`;

const TARGET = "wasm32-unknown-unknown";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const EXPECTED_TABLES = [
  {
    name: "距離",
    geometryType: "LINESTRING",
    wkbType: 1002,
    columns: ["名前", "距離_m", "水平距離_m", "高低差_m"],
    rows: [
      { values: ["道路の幅", 13, 5, 12], points: [[-12000, -37000, 10], [-11997, -36996, 22]] },
      { values: ["歩道の幅", 2, 2, 0], points: [[-11990, -37010, 11.5], [-11990, -37008, 11.5]] },
    ],
  },
  {
    name: "高さ",
    geometryType: "LINESTRING",
    wkbType: 1002,
    columns: ["名前", "高さ_m"],
    rows: [{ values: ["電柱", 12.5], points: [[-11980, -37020, 9.25], [-11980, -37020, 21.75]] }],
  },
  {
    name: "面積",
    geometryType: "POLYGON",
    wkbType: 1003,
    columns: ["名前", "面積_m2", "周長_m"],
    rows: [
      {
        values: ["敷地", 100, 40],
        points: [[-11970, -37040, 8], [-11960, -37040, 8.5], [-11960, -37030, 9], [-11970, -37030, 8.25], [-11970, -37040, 8]],
      },
    ],
  },
];

function zigDirectory() {
  try {
    return execFileSync(
      "uv",
      ["run", "--project", join(REPO_ROOT, "tools", "wasm-cc"), "--locked", "python", "-c", "import pathlib, ziglang; print(pathlib.Path(ziglang.__file__).parent)"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    ).trim();
  } catch (error) {
    if (error.code === "ENOENT") fail("uv was not found. Install uv and put it on PATH; it provides the zig cc of tools/wasm-cc.");
    throw error;
  }
}

function zigExecutable() {
  const directory = zigDirectory();
  const zig = join(directory, process.platform === "win32" ? "zig.exe" : "zig").replaceAll("\\", "/");
  assert.ok(!/\s/.test(zig), `the path of zig must not contain spaces, because cc splits CC_${TARGET} at spaces: ${zig}`);
  return zig;
}

function fail(reason) {
  console.error(`check-gpkg-wasm: ${reason}`);
  process.exit(1);
}

function givenOutDir() {
  const at = process.argv.indexOf("--out-dir");
  if (at === -1) return null;
  const value = process.argv[at + 1];
  if (value === undefined || value.startsWith("--")) fail("--out-dir needs a directory after it.");
  return resolve(value);
}

function buildWasm() {
  const zig = zigExecutable();
  const env = {
    ...process.env,
    CC_wasm32_unknown_unknown: `${zig} cc`,
    AR_wasm32_unknown_unknown: `${zig} ar`,
    CFLAGS_wasm32_unknown_unknown: "-target wasm32-freestanding",
  };
  execFileSync("cargo", ["build", "-p", "pcv-gpkg", "--example", "wasm_smoke", "--target", TARGET, "--release"], {
    cwd: REPO_ROOT,
    env,
    stdio: "inherit",
  });
  const targetDir = process.env.CARGO_TARGET_DIR ?? join(REPO_ROOT, "target");
  return join(targetDir, TARGET, "release", "examples", "wasm_smoke.wasm");
}

function lockedWasmBindgenVersion() {
  const lock = readFileSync(join(REPO_ROOT, "Cargo.lock"), "utf8");
  return /\nname = "wasm-bindgen"\r?\nversion = "([^"]+)"/.exec(lock)[1];
}

function generateNodeGlue(wasm, outDir) {
  const wanted = `wasm-bindgen ${lockedWasmBindgenVersion()}`;
  const installed = execFileSync("wasm-bindgen", ["--version"], { encoding: "utf8" }).trim();
  assert.equal(installed, wanted, "the wasm-bindgen CLI must be the version of Cargo.lock");
  execFileSync("wasm-bindgen", ["--target", "nodejs", "--out-dir", outDir, "--out-name", "pcv_gpkg_smoke", wasm], {
    stdio: "inherit",
  });
  writeFileSync(join(outDir, "package.json"), '{ "type": "commonjs" }\n');
}

function decodeGeometry(blob) {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const wkbType = view.getUint32(57, true);
  const countAt = wkbType === 1003 ? 65 : 61;
  const points = Array.from({ length: view.getUint32(countAt, true) }, (_, i) =>
    [0, 1, 2].map((axis) => view.getFloat64(countAt + 4 + i * 24 + axis * 8, true)),
  );
  return { magic: String.fromCharCode(blob[0], blob[1]), srsId: view.getInt32(4, true), wkbType, points };
}

async function checkGeoPackage(path) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path, { readOnly: true });
  const all = (sql) => db.prepare(sql).all().map((row) => Object.values(row));

  assert.equal(readFileSync(path).subarray(68, 72).toString("latin1"), "GPKG");
  assert.deepEqual(all("PRAGMA user_version"), [[10300]]);
  assert.deepEqual(all("PRAGMA integrity_check"), [["ok"]]);
  assert.deepEqual(all("PRAGMA foreign_key_check"), []);
  assert.deepEqual(all("SELECT srs_id FROM gpkg_spatial_ref_sys ORDER BY srs_id"), [[-1], [0], [4326], [6677]]);
  assert.deepEqual(
    all("SELECT table_name, geometry_type_name, srs_id, z FROM gpkg_geometry_columns ORDER BY rowid"),
    EXPECTED_TABLES.map((table) => [table.name, table.geometryType, 6677, 1]),
  );
  assert.equal(all("SELECT * FROM gpkg_contents").length, EXPECTED_TABLES.length);

  for (const table of EXPECTED_TABLES) {
    const columns = table.columns.map((column) => `"${column}"`).join(", ");
    assert.deepEqual(
      all(`SELECT ${columns} FROM "${table.name}" ORDER BY fid`),
      table.rows.map((row) => row.values),
    );
    const geometries = all(`SELECT geom FROM "${table.name}" ORDER BY fid`).map(([blob]) => decodeGeometry(blob));
    assert.deepEqual(
      geometries,
      table.rows.map((row) => ({ magic: "GP", srsId: 6677, wkbType: table.wkbType, points: row.points })),
    );
  }
  db.close();
}

function sizeLine(path) {
  const bytes = readFileSync(path);
  return `${path}: ${statSync(path).size} bytes, gzip ${gzipSync(bytes, { level: 9 }).length} bytes`;
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log(USAGE);
    return;
  }
  const givenDir = givenOutDir();
  const wasm = buildWasm();
  console.log(sizeLine(wasm));
  if (process.argv.includes("--build-only")) return;

  const outDir = givenDir ?? mkdtempSync(join(tmpdir(), "pcv-gpkg-wasm-"));
  mkdirSync(outDir, { recursive: true });
  generateNodeGlue(wasm, outDir);
  console.log(sizeLine(join(outDir, "pcv_gpkg_smoke_bg.wasm")));

  const { write_sample_geopackage } = createRequire(import.meta.url)(join(outDir, "pcv_gpkg_smoke.js"));
  const path = join(outDir, "sample.gpkg");
  writeFileSync(path, write_sample_geopackage());
  await checkGeoPackage(path);
  console.log(`OK: the GeoPackage written by the wasm in Node.js ${process.version} has the expected contents (${path})`);
}

await main();
