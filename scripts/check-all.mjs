import { spawnSync } from "node:child_process";

const USAGE = `usage: node scripts/check-all.mjs   (npm run check:all)

Runs the checks of the frontend and rust jobs of .github/workflows/ci.yml that need no extra setup, every step even
when one fails, then lists OK / FAILED for each (the first failure alone would hide the rest).
Needs the wasm32-unknown-unknown target of rustup, and origin/develop fetched (the ADRs changed since then are checked strictly).
cargo test of the workspace, and the wasm, e2e and tauri builds are left to CI.`;

if (process.argv.includes("--help")) {
  console.log(USAGE);
  process.exit(0);
}

function withUpperCaseDriveLetter(path) {
  return /^[a-z]:/.test(path) ? path[0].toUpperCase() + path.slice(1) : path;
}

const cwd = withUpperCaseDriveLetter(process.cwd());

const STEPS = [
  ["typecheck", "npm run typecheck"],
  ["lint", "npm run lint"],
  ["check:circular", "npm run check:circular"],
  ["check:docs", "npm run check:docs -- --base origin/develop"],
  ["check:comments", "npm run check:comments"],
  ["check:wasm-paths", "npm run check:wasm-paths"],
  ["vitest", "npx vitest run"],
  ["cargo fmt (workspace)", "cargo fmt --all -- --check"],
  ["cargo clippy (workspace)", "cargo clippy --workspace --all-targets -- -D warnings"],
  ["cargo fmt (vendor/copc-writer)", "cargo fmt --manifest-path vendor/copc-writer/Cargo.toml -- --check"],
  ["cargo fmt (pcv-wasm)", "cargo fmt --manifest-path crates/pcv-wasm/Cargo.toml -- --check"],
  ["cargo clippy (pcv-wasm)", "cargo clippy --manifest-path crates/pcv-wasm/Cargo.toml --target wasm32-unknown-unknown --all-targets -- -D warnings"],
  ["cargo test (pcv-wasm)", "cargo test --manifest-path crates/pcv-wasm/Cargo.toml"],
];

const results = [];
for (const [name, command] of STEPS) {
  console.log(`\n=== ${name}: ${command}`);
  const r = spawnSync(command, { cwd, shell: true, stdio: "inherit" });
  results.push([name, r.status === 0]);
}

console.log("\n=== check:all summary");
for (const [name, ok] of results) console.log(`${ok ? "OK    " : "FAILED"} ${name}`);
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
