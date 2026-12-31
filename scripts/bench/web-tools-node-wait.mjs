import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const USAGE = `usage: node scripts/bench/web-tools-node-wait.mjs <repoDir> <file.copc.laz> <job>[,<job>...]

jobs: section, sectionLine, dtm, ror, cut60, thin, raster

Runs each job through the WebSource of <repoDir> (a checkout with node_modules, served by its own vite) in headless
Chromium and reads one small node every 50 ms until the job ends. Prints one JSON line per job: how long the job took,
how long the reads waited, how many workers ran, and the private memory of the renderer processes before and after,
and the SHA-256 of the output (read after the memory), to check that two checkouts make the same bytes.
Give the same script two checkouts to compare them. Each job gets a fresh browser profile.
Pin node to the P cores (ProcessorAffinity 0xFFF, TaskSheets/BENCH-measurement-cores.md); Chromium inherits it.`;

const [repoArgument, file, jobList] = process.argv.slice(2);
if (!repoArgument || !file || !jobList) {
  console.error(USAGE);
  process.exit(2);
}
const repoDir = resolve(repoArgument);
const requireFromRepo = createRequire(join(repoDir, "package.json"));
const { chromium } = requireFromRepo("@playwright/test");
const { createServer } = await import(new URL(`file:///${join(repoDir, "node_modules/vite/dist/node/index.js").replaceAll("\\", "/")}`).href);

const BLANK_PAGE = "/bench-blank";
const server = await createServer({
  root: repoDir,
  configFile: join(repoDir, "vite.config.ts"),
  server: { port: 0, strictPort: false, host: "127.0.0.1", hmr: false, watch: null },
  logLevel: "error",
});
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;

async function rendererMegabytes(context) {
  const session = await context.browser().newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  await session.detach();
  const ids = processInfo.filter((p) => p.type === "renderer").map((p) => p.id);
  const command = `(Get-Process -Id ${ids.join(",")} | Measure-Object PrivateMemorySize64 -Sum).Sum`;
  return Math.round(Number(execFileSync("powershell", ["-NoProfile", "-Command", command]).toString()) / 1024 / 1024);
}

async function openSource() {
  const { WebSource } = await import("/src/datasource/web/web.ts");
  const input = document.querySelector("input").files[0];
  window.workerCount = 0;
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(...args) {
      super(...args);
      window.workerCount++;
    }
  };
  const source = new WebSource();
  const path = source.registerFile(input);
  const cloud = await source.open(path);
  window.bench = { source, path, cloud };
}

async function runJob(name) {
  const { CSF_PRESETS_METRES } = await import("/src/app/csf-params.ts");
  const { source, path, cloud } = window.bench;
  const { min, max } = cloud.info;
  const size = min.map((v, i) => max[i] - v);
  const middle = min.map((v, i) => v + size[i] / 2);
  const csf = { ...CSF_PRESETS_METRES.standard, clothResolution: 5 };
  const middleLine = { a: [min[0], middle[1], middle[2]], b: [max[0], middle[1], middle[2]], up: [0, 0, 1] };
  const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const displayUnit = { symbol: "m", fileUnitsPerDisplayUnit: 1 };
  const jobs = {
    section: () => source.tools.readSectionProfile(cloud.cloudId, middleLine, 2_000_000),
    sectionLine: () => source.tools.computeSectionLine(cloud.cloudId, middleLine, { corridorHalfWidth: 60, csf }, {}),
    dtm: () => source.tools.dtmCopc(path, { csf, cellSize: 5, output: { geotiff: true, landxml: false, tiff: "values", unit: "unknown" }, displayUnit }, {}),
    ror: () => source.tools.filterCopc(path, { kind: "ror", radius: 5, minNeighbors: 4 }, {}),
    cut60: () => source.tools.extractToCopc(path, { kind: "orientedBox", center: middle, axes, halfExtents: [size[0] * 0.3, size[1] * 0.3, size[2]] }, {}),
    thin: () => source.tools.thinCopc(path, { kind: "grid", size: 5, keep: "nearestCentre" }, {}),
    raster: () => source.tools.exportRasterGeoTiff(path, { cellSize: 1, value: "zMean", groundOnly: false, tiff: "values", range: null }, { kind: "download" }, {}),
  };
  const smallNode = cloud.nodes.filter((n) => n.pointCount > 500).sort((a, b) => a.pointCount - b.pointCount)[0];
  const waits = [];
  const readOnce = async () => {
    const asked = performance.now();
    await source.readNode(cloud.cloudId, smallNode.key);
    return performance.now() - asked;
  };
  await readOnce();
  let running = true;
  const started = performance.now();
  const job = jobs[name]().finally(() => {
    running = false;
  });
  const reads = (async () => {
    while (running) {
      waits.push(await readOnce());
      await new Promise((next) => setTimeout(next, 50));
    }
  })();
  const result = await job;
  window.bench.result = result;
  const seconds = (performance.now() - started) / 1000;
  await reads;
  waits.sort((a, b) => a - b);
  return {
    seconds: +seconds.toFixed(2),
    resultPoints: result.pointCount ?? null,
    reads: waits.length,
    waitMedianMs: Math.round(waits[waits.length >> 1]),
    waitMaxMs: Math.round(waits.at(-1)),
    workers: window.workerCount,
  };
}

async function hashResult() {
  const { source, result } = window.bench;
  const url = result.download?.url;
  const bytesOf = (value) => new Blob([ArrayBuffer.isView(value) ? value : JSON.stringify(value)]);
  const content = result.outputPath
    ? source.files.registered(result.outputPath)
    : url
      ? await (await fetch(url)).blob()
      : new Blob(Object.values(result).map(bytesOf));
  const digest = await crypto.subtle.digest("SHA-256", await content.arrayBuffer());
  return { bytes: content.size, sha256: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") };
}

try {
  for (const name of jobList.split(",")) {
    const profile = mkdtempSync(join(tmpdir(), "pcv-node-wait-bench-"));
    const context = await chromium.launchPersistentContext(profile, { channel: "chromium", headless: true });
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      await page.route(`**${BLANK_PAGE}`, (route) => route.fulfill({ contentType: "text/html", body: "<input type=file>" }));
      await page.goto(origin + BLANK_PAGE);
      await page.setInputFiles("input", file);
      await page.evaluate(openSource);
      const openedMb = await rendererMegabytes(context);
      const measured = await page.evaluate(runJob, name);
      console.log(JSON.stringify({ job: name, ...measured, openedMb, afterMb: await rendererMegabytes(context), output: await page.evaluate(hashResult) }));
    } finally {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    }
  }
} finally {
  await server.close();
}
