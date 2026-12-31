import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DECLARATION_ONLY =
  /^\s*((private|public|protected|readonly)\s|import\b|export\s+(type|interface)\b|export\s*\{|type\s|interface\s|(export\s+)?(async\s+)?function\b|(private\s+|public\s+|readonly\s+)*[\w$]+\??:\s[^=]*;$|[\w$]+\(.*\)(:\s*[^{]+)?\s*\{$|[\w$]+\??\(.*\)\s*:\s*[^=]+;$)/;
const CLOSING_BRACKETS_ONLY = /^[\s)\]}]*[;,]?\s*$/;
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
  if (CLOSING_BRACKETS_ONLY.test(line) || DECLARATION_ONLY.test(line)) return [];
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

const BRANCH_KEYWORD = /(^|[^\w$])(if|while|switch|case)\b/;
const COMPARISON = /\s(===|!==|==|!=|<=|>=|<|>)\s/;
const LOGICAL = /&&|\|\||\?\?/;
const TERNARY = /\s\?\s[^:]*\s:\s/;

export function looksLikeDecision(line) {
  return BRANCH_KEYWORD.test(line) || COMPARISON.test(line) || LOGICAL.test(line) || TERNARY.test(line);
}

export const DECISION_MARK = "[decision?]";

export function describeSurvivor(survivor) {
  const text = `${survivor.file}:${survivor.line} ${survivor.kind}: ${survivor.original}`;
  return looksLikeDecision(survivor.original) ? `${DECISION_MARK} ${text}` : text;
}

export function survivorSummary(tried, survivors) {
  const decisions = survivors.filter((s) => looksLikeDecision(s.original)).length;
  const lines = [`${tried} mutations, ${survivors.length} survived`];
  if (decisions > 0) {
    lines.push(
      `${decisions} of them hold a decision (a condition, a comparison or a branch), marked ${DECISION_MARK}: do not call them wiring; move the decision into a pure function with a test`,
    );
  }
  for (const s of survivors) lines.push(`  ${describeSurvivor(s)}`);
  return lines;
}

const MUTABLE_SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const NOT_MUTATED = /\.(test|spec|stories|generated)\.\w+$|\.d\.ts$/;

export function changedSourcesLeftOut(changedFiles, givenFiles) {
  const given = new Set(givenFiles.map((file) => file.replaceAll("\\", "/").replace(/^\.\//, "")));
  return changedFiles.filter((file) => MUTABLE_SOURCE.test(file) && !NOT_MUTATED.test(file) && !given.has(file));
}

export function leftOutSummary(files) {
  if (files.length === 0) return [];
  return [`${files.length} changed source files were not given, so nothing is known about their tests:`, ...files.map((file) => `  ${file}`)];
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


export const DEFAULT_SCRATCH_ROOT = join(tmpdir(), "pcv-wiring-mutations");
export const OWNER_FILE = ".wiring-mutations-owner.json";
const SCRATCH_REMOVE_ATTEMPTS = 60;
const SCRATCH_REMOVE_RETRY_DELAY_MS = 250;

export function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

export const SCRATCH_COPY_PREFIX = "run-";
function isRunFolder(entry) {
  return entry.isDirectory && entry.name.startsWith(SCRATCH_COPY_PREFIX);
}

function isOwnerRecord(owner) {
  return owner !== null && typeof owner === "object" && Number.isInteger(owner.pid) && typeof owner.repoRoot === "string";
}

export function scratchCopiesToRemove(entries, isAlive, repoRoot) {
  return entries
    .filter(isRunFolder)
    .filter((entry) => isOwnerRecord(entry.owner))
    .filter((entry) => samePathKey(entry.owner.repoRoot) === samePathKey(repoRoot))
    .filter((entry) => !isAlive(entry.owner.pid))
    .map((entry) => entry.path);
}

export function runFoldersWithoutOwner(entries) {
  return entries
    .filter(isRunFolder)
    .filter((entry) => !isOwnerRecord(entry.owner))
    .map((entry) => entry.path);
}

function realPathOfNearestExisting(path) {
  const absolute = resolve(path);
  let existing = absolute;
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
  try {
    return join(realpathSync.native(existing), relative(existing, absolute));
  } catch {
    return absolute;
  }
}

function samePathKey(path) {
  const normalized = realPathOfNearestExisting(path).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function isSameOrInside(path, ancestor) {
  const p = samePathKey(path);
  const a = samePathKey(ancestor);
  return p === a || p.startsWith(a + sep);
}

export function unsafeScratchRootReason(scratchRoot, repoRoot, hasGitEntry) {
  if (isSameOrInside(scratchRoot, repoRoot)) return "it is the repository or inside it";
  if (isSameOrInside(repoRoot, scratchRoot)) return "the repository is inside it";
  if (hasGitEntry) return "it holds a .git";
  return null;
}

const USAGE = `usage: node scripts/wiring-mutations.mjs <base-ref> <source file…> [--tests <vitest filter…>] [--command <test command>] [--scratch-root <dir>]

For every line a source file gained since <base-ref> (git diff <base-ref> against the working tree), makes small
mutations one at a time: deletes the statement, and replaces a call that wraps its first argument
(f(a, b) → a). Runs "npx vitest run <tests>" (or <test command>) for each and lists the mutations no test noticed
(exit 1 if any). Declarations (types, interfaces, imports, method headers), declarations of variables and lines of
closing brackets only are not mutated.
A surviving mutation is a wire no test goes through; add a test that fails with it, or write in the task sheet
why the mutation does not change the behavior. The changed source files (not tests) you did not give are listed at
the end: give them too, or write in the task sheet that they were left out. A survivor whose line holds a condition, a comparison or a branch is
marked [decision?]: that is a decision, not wiring; move it into a pure function with a test.
The mutations are made in a scratch copy, never in your working tree: a plain folder under <dir>
(default: the temp folder's pcv-wiring-mutations) with the tracked and untracked, not ignored files of the working
tree copied in and node_modules linked as a junction. It is not a git worktree. The copy holds ${OWNER_FILE}
with the pid and the repository of its run. At the start, a folder is removed only when it is named
${SCRATCH_COPY_PREFIX}*, holds that owner file, the owner file names this repository and its pid is no longer alive
(the link first, then the folder, never following the link). A ${SCRATCH_COPY_PREFIX}* folder without the owner file is only
reported, never removed, however old. A <dir> that is the repository, inside it, above it or holds a .git is
refused (exit 2); links are followed before comparing. After the last mutation the tests run once more without
mutations; if they fail, the result is not trusted and the exit code is 2.
A run takes minutes: start it in the background. On Windows, start it from C:\\ with a capital drive letter (vitest).`;

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

export function removeScratchCopy(path) {
  const link = join(path, "node_modules");
  if (isLink(link)) unlinkSync(link);
  removeFolderRetryingWhileBusy(path);
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function removeFolderRetryingWhileBusy(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      rmSync(path, { recursive: true, force: true });
      return;
    } catch (error) {
      if (attempt >= SCRATCH_REMOVE_ATTEMPTS || !["EBUSY", "EPERM", "ENOTEMPTY"].includes(error?.code)) throw error;
      sleepSync(SCRATCH_REMOVE_RETRY_DELAY_MS);
    }
  }
}

function readOwner(path) {
  try {
    return JSON.parse(readFileSync(join(path, OWNER_FILE), "utf8"));
  } catch {
    return null;
  }
}

function removeLeftScratchCopies(scratchRoot, repoRoot) {
  if (!existsSync(scratchRoot)) return;
  const entries = readdirSync(scratchRoot, { withFileTypes: true }).map((dirent) => {
    const path = join(scratchRoot, dirent.name);
    return { name: dirent.name, path, isDirectory: dirent.isDirectory(), owner: dirent.isDirectory() ? readOwner(path) : null };
  });
  for (const path of runFoldersWithoutOwner(entries)) {
    console.log(`left as it is, a ${SCRATCH_COPY_PREFIX}* folder without ${OWNER_FILE} (not made by this script, or by a run killed at once): ${path}`);
  }
  for (const path of scratchCopiesToRemove(entries, isProcessAlive, repoRoot)) {
    try {
      removeScratchCopy(path);
      console.log(`removed the scratch copy a stopped run left: ${path}`);
    } catch (error) {
      console.log(`could not remove the scratch copy a stopped run left (${error?.code ?? error}); it is tried again at the next start: ${path}`);
    }
  }
}

function filesOf(repoRoot) {
  const list = (args) => git(repoRoot, args).split("\u0000").filter(Boolean);
  return [...new Set([...list(["ls-files", "-z"]), ...list(["ls-files", "--others", "--exclude-standard", "-z"])])];
}

function filesChangedSince(repoRoot, baseRef) {
  const tracked = git(repoRoot, ["diff", "--name-only", "--diff-filter=d", "-z", baseRef]);
  const untracked = git(repoRoot, ["ls-files", "--others", "--exclude-standard", "-z"]);
  return `${tracked}${untracked}`.split("\u0000").filter(Boolean);
}

function makeScratchCopy(repoRoot, scratchRoot) {
  mkdirSync(scratchRoot, { recursive: true });
  const path = mkdtempSync(join(scratchRoot, SCRATCH_COPY_PREFIX));
  writeFileSync(join(path, OWNER_FILE), JSON.stringify({ pid: process.pid, repoRoot }));
  for (const file of filesOf(repoRoot)) {
    const from = join(repoRoot, file);
    if (!existsSync(from) || isLink(from)) continue;
    const to = join(path, file);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
  }
  const modules = join(repoRoot, "node_modules");
  if (existsSync(modules)) symlinkSync(modules, join(path, "node_modules"), "junction");
  return path;
}

function runTests(cwd, command) {
  return spawnSync(command, { cwd, shell: true, encoding: "utf8" }).status === 0;
}

function withUpperCaseDriveLetter(path) {
  return /^[a-z]:/.test(path) ? path[0].toUpperCase() + path.slice(1) : path;
}

function mutateInScratchCopy(repoRoot, scratch, baseRef, files, command) {
  const addedLinesByFile = new Map(files.map((file) => [file, addedLineNumbers(git(repoRoot, ["diff", "-U0", baseRef, "--", file]))]));
  if (!runTests(scratch, command)) {
    console.error("the tests fail before any mutation; fix them first");
    return 2;
  }
  const survivors = [];
  let tried = 0;
  for (const file of files) {
    const target = join(scratch, file);
    const original = readFileSync(target, "utf8");
    for (const m of mutationsOfFile(original, addedLinesByFile.get(file) ?? [])) {
      tried++;
      console.log(`trying   ${file}:${m.line} ${m.kind}`);
      writeFileSync(target, m.mutatedText);
      const caught = !runTests(scratch, command);
      writeFileSync(target, original);
      console.log(`${caught ? "caught  " : "SURVIVED"} ${file}:${m.line} ${m.kind}: ${m.original}`);
      if (!caught) survivors.push({ file, line: m.line, kind: m.kind, original: m.original });
    }
  }
  if (!runTests(scratch, command)) {
    console.error(`\nthe tests fail without mutations after the run; the ${tried} results are not trusted`);
    return 2;
  }
  console.log("");
  for (const line of survivorSummary(tried, survivors)) console.log(line);
  for (const line of leftOutSummary(changedSourcesLeftOut(filesChangedSince(repoRoot, baseRef), files))) console.log(line);
  return survivors.length > 0 ? 1 : 0;
}

function takeOption(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args.splice(at, 2)[1] : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help")) {
    console.log(USAGE);
    process.exit(args.length === 0 ? 2 : 0);
  }
  const customCommand = takeOption(args, "--command");
  const scratchRoot = resolve(takeOption(args, "--scratch-root") ?? DEFAULT_SCRATCH_ROOT);
  const testsAt = args.indexOf("--tests");
  const tests = testsAt >= 0 ? args.slice(testsAt + 1) : [];
  const [baseRef, ...files] = testsAt >= 0 ? args.slice(0, testsAt) : args;
  const command = customCommand ?? ["npx", "vitest", "run", ...tests].join(" ");
  const repoRoot = withUpperCaseDriveLetter(resolve(git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim()));
  const unsafe = unsafeScratchRootReason(scratchRoot, repoRoot, existsSync(join(scratchRoot, ".git")));
  if (unsafe !== null) {
    console.error(`refusing --scratch-root ${scratchRoot}: ${unsafe}`);
    process.exit(2);
  }
  removeLeftScratchCopies(scratchRoot, repoRoot);
  const scratch = withUpperCaseDriveLetter(makeScratchCopy(repoRoot, scratchRoot));
  let exitCode = 2;
  try {
    exitCode = mutateInScratchCopy(repoRoot, scratch, baseRef, files, command);
  } finally {
    removeScratchCopy(scratch);
  }
  process.exit(exitCode);
}
