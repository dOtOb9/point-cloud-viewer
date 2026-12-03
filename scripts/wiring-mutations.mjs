import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DECLARATION_ONLY =
  /^\s*((private|public|protected|readonly)\s|import\b|export\s+(type|interface)\b|export\s*\{|type\s|interface\s|(export\s+)?(async\s+)?function\b|(private\s+|public\s+|readonly\s+)*[\w$]+\??:\s[^=]*;$|[\w$]+\(.*\)(:\s*[^{]+)?\s*\{$|[\w$]+\??\(.*\)\s*:\s*[^=]+;$)/;
const STATEMENT_END = /;\s*$/;
const WRAPPING_CALL = /\b([A-Za-z_$][\w$]*)\(([^(),]+),\s*[^()]*\)/g;

export function addedLineNumbers(unifiedDiff) {
  const numbers = [];
  let next = 0;
  for (const line of unifiedDiff.split(/\r?\n/)) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      next = Number(hunk[1]);
      continue;
    }
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) numbers.push(next++);
    else if (!line.startsWith("-")) next++;
  }
  return numbers;
}

export function mutationsOfLine(line) {
  const trimmed = line.trim();
  if (trimmed === "" || DECLARATION_ONLY.test(line)) return [];
  const mutations = [];
  if (STATEMENT_END.test(line) && !/^(return\b|const |let |var )/.test(trimmed)) {
    mutations.push({ kind: "delete the statement", text: "" });
  }
  for (const match of line.matchAll(WRAPPING_CALL)) {
    const [whole, , firstArgument] = match;
    if (/^(if|for|while|switch|catch|function)$/.test(match[1])) continue;
    const text = line.slice(0, match.index) + firstArgument.trim() + line.slice(match.index + whole.length);
    mutations.push({ kind: `replace ${match[1]}(…) with its first argument`, text });
  }
  return mutations;
}

export function mutationsOfFile(text, lineNumbers) {
  const lines = text.split("\n");
  const out = [];
  for (const number of lineNumbers) {
    const line = lines[number - 1];
    if (line === undefined) continue;
    for (const mutation of mutationsOfLine(line.replace(/\r$/, ""))) {
      const mutated = [...lines];
      mutated[number - 1] = mutation.text + (line.endsWith("\r") ? "\r" : "");
      out.push({ line: number, original: line.trim(), kind: mutation.kind, mutatedText: mutated.join("\n") });
    }
  }
  return out;
}

const USAGE = `usage: node scripts/wiring-mutations.mjs <base-ref> <source file…> [--tests <vitest filter…>]

For every line a source file gained since <base-ref> (git diff <base-ref> against the working tree), makes small
mutations one at a time: deletes the statement, and replaces a call that wraps its first argument
(f(a, b) → a). Runs "npx vitest run <tests>" for each and lists the mutations no test noticed (exit 1 if any).
Declarations (types, interfaces, imports, method headers) and declarations of variables are not mutated.
A surviving mutation is a wire no test goes through; add a test that fails with it, or write in the task sheet
why the mutation does not change the behavior. The file is restored after each run, also on failure.
Run it from C:\\ with a capital drive letter on Windows (vitest).`;

function runTests(filters) {
  const r = spawnSync("npx", ["vitest", "run", ...filters], { shell: true, encoding: "utf8" });
  return r.status === 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help")) {
    console.log(USAGE);
    process.exit(args.length === 0 ? 2 : 0);
  }
  const testsAt = args.indexOf("--tests");
  const tests = testsAt >= 0 ? args.slice(testsAt + 1) : [];
  const [baseRef, ...files] = testsAt >= 0 ? args.slice(0, testsAt) : args;
  if (!runTests(tests)) {
    console.error("the tests fail before any mutation; fix them first");
    process.exit(2);
  }
  const survivors = [];
  let tried = 0;
  for (const file of files) {
    const diff = execFileSync("git", ["diff", "-U0", baseRef, "--", file], { encoding: "utf8" });
    const original = readFileSync(file, "utf8");
    const mutations = mutationsOfFile(original, addedLineNumbers(diff));
    try {
      for (const m of mutations) {
        tried++;
        writeFileSync(file, m.mutatedText);
        const caught = !runTests(tests);
        console.log(`${caught ? "caught  " : "SURVIVED"} ${file}:${m.line} ${m.kind}: ${m.original}`);
        if (!caught) survivors.push(`${file}:${m.line} ${m.kind}: ${m.original}`);
      }
    } finally {
      writeFileSync(file, original);
    }
  }
  console.log(`\n${tried} mutations, ${survivors.length} survived`);
  for (const s of survivors) console.log(`  ${s}`);
  process.exit(survivors.length > 0 ? 1 : 0);
}
