import { createRequire } from "node:module";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const USAGE = `usage: node scripts/bench/web-preview.mjs <url> <file> <runsPerMode> <out.json>

Converts one LAS/LAZ in the Web app (a dev or preview server you started, e.g. npx vite --port <free> --strictPort)
<runsPerMode> times with the preview and as many times without it, alternating, each in a fresh browser profile
(so the OPFS cache of the previous run is not used; a persistent profile, because an ephemeral context has too small an
OPFS quota for a large input). "Without" rewrites the convertStart message to the worker to
previewPointCap: null, so the worker builds no preview store; nothing else changes.
Records, from the moment the file is handed to the file chooser: the first convert-preview message on the main thread,
the first "下見" badge in the layer list, and convert-done. Judge the conversion time with
scripts/bench/compare-runs.mjs, not by eye. Pin node to the P cores (ProcessorAffinity 0xFFF,
TaskSheets/BENCH-measurement-cores.md); Chromium inherits it.`;

const [url, file, runsStr, out] = process.argv.slice(2);
if (!url || !file || !runsStr || !out) {
  console.error(USAGE);
  process.exit(2);
}
const runsPerMode = Number(runsStr);
const TIMEOUT_MS = 30 * 60 * 1000;

function instrumentWorkers(withoutPreview) {
  window.__previewBench = { firstPreviewAt: null, doneAt: null, failedAt: null, previews: 0, lastPreviewPoints: 0 };
  const bench = window.__previewBench;
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(...args) {
      super(...args);
      this.addEventListener("message", (event) => {
        const data = event.data;
        if (data?.type === "convert-preview") {
          bench.previews++;
          bench.firstPreviewAt ??= performance.now();
          bench.lastPreviewPoints = data.preview.nodes.reduce((sum, n) => sum + n.point_count, 0);
        }
        if (data?.type === "convert-done") bench.doneAt ??= performance.now();
        if (data?.type === "convert-failed") bench.failedAt ??= performance.now();
      });
    }
    postMessage(message, transfer) {
      if (withoutPreview && message?.type === "convertStart") message = { ...message, previewPointCap: null };
      return transfer === undefined ? super.postMessage(message) : super.postMessage(message, transfer);
    }
  };
}

const runs = [];
for (let i = 0; i < runsPerMode * 2; i++) {
  const mode = i % 2 === 0 ? "with" : "without";
  const profile = mkdtempSync(join(tmpdir(), "pcv-web-preview-bench-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: ["--enable-unsafe-webgpu", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
    viewport: { width: 1280, height: 800 },
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push("pageerror: " + String(e)));
    await page.addInitScript(instrumentWorkers, mode === "without");
    await page.goto(url, { waitUntil: "networkidle" });
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("open-button").click();
    const fileChooser = await chooser;
    const t0 = await page.evaluate(() => performance.now());
    await fileChooser.setFiles(file);
    let badgeAt = null;
    if (mode === "with") {
      await page.getByTestId("layer-preview-badge").first().waitFor({ state: "visible", timeout: TIMEOUT_MS });
      badgeAt = await page.evaluate(() => performance.now());
    }
    await page.waitForFunction(() => window.__previewBench.doneAt !== null || window.__previewBench.failedAt !== null, null, { timeout: TIMEOUT_MS, polling: 100 });
    const bench = await page.evaluate(() => window.__previewBench);
    const secs = (t) => (t === null ? null : +((t - t0) / 1000).toFixed(3));
    const run = {
      mode,
      first_preview_s: secs(bench.firstPreviewAt),
      first_badge_s: secs(badgeAt),
      done_s: secs(bench.doneAt),
      failed_s: secs(bench.failedAt),
      previews: bench.previews,
      last_preview_points: bench.lastPreviewPoints,
      errors: errors.slice(0, 5),
    };
    runs.push(run);
    console.log(JSON.stringify(run));
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}
const doneOf = (mode) => runs.filter((r) => r.mode === mode && r.done_s !== null).map((r) => r.done_s);
const summary = { file, runsPerMode, runs, with_done_s: doneOf("with"), without_done_s: doneOf("without") };
writeFileSync(out, JSON.stringify(summary, null, 2));
console.log(`compare: node scripts/bench/compare-runs.mjs ${summary.without_done_s.join(",")} ${summary.with_done_s.join(",")} 5`);
