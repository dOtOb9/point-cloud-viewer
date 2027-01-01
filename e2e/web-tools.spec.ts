import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";
import { clickUntilAPointIsPicked } from "./pick-point";

const SOURCE_POINT_COUNT = 2000;
const CONVERSION_TIMEOUT_MS = 45_000;
const TOOL_TIMEOUT_MS = 30_000;

let tmpDir: string;
let pageErrors: string[];
let panics: string[];

test.beforeEach(async ({ page }) => {
  tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-tools-"));
  pageErrors = [];
  panics = [];
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.text().includes("panicked at")) panics.push(msg.text());
  });
  await openConvertedCloud(page);
});

test.afterEach(async ({ page }) => {
  rmSync(tmpDir, { recursive: true, force: true });
  expect(panics).toEqual([]);
  expect(pageErrors).toEqual([]);
  await expect(page.getByTestId("viewer-error")).toHaveCount(0);
});

async function openConvertedCloud(page: Page): Promise<void> {
  const lasPath = join(tmpDir, "synthetic.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: SOURCE_POINT_COUNT, seed: 11 }));
  await page.goto("./");
  const openButton = page.getByTestId("open-button");
  await expect(openButton).toBeVisible({ timeout: 30_000 });
  const chooserPromise = page.waitForEvent("filechooser");
  await openButton.click();
  await (await chooserPromise).setFiles(lasPath);
  await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: CONVERSION_TIMEOUT_MS });
  const conversionDoneDialog = page.getByRole("dialog", { name: "変換が完了しました" });
  await conversionDoneDialog.getByRole("button", { name: "閉じる" }).click();
  await expect(conversionDoneDialog).toHaveCount(0);
  await expect(page.getByTestId("layer-row")).toHaveCount(1);
  expect(await selectedPointCount(page)).toBe(SOURCE_POINT_COUNT);
}

async function selectedPointCount(page: Page): Promise<number> {
  return Number((await page.getByTestId("layer-point-count").innerText()).replaceAll(",", ""));
}

async function expectNewSelectedLayer(page: Page, namePrefix: string, layerCount: number): Promise<void> {
  const rows = page.getByTestId("layer-row");
  await expect(rows).toHaveCount(layerCount, { timeout: TOOL_TIMEOUT_MS });
  await expect(rows.filter({ hasText: namePrefix })).toHaveAttribute("aria-selected", "true");
}

async function expectFewerPointsThanTheSource(page: Page): Promise<void> {
  const count = await selectedPointCount(page);
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(SOURCE_POINT_COUNT);
}

async function thin(page: Page, cellSize: string): Promise<void> {
  await page.getByTestId("thin-button").click();
  await page.getByTestId("thin-size").fill(cellSize);
  await page.getByTestId("thin-confirm").click();
  await expectNewSelectedLayer(page, "間引き - ", 2);
}

async function clickCanvasAt(page: Page, fractions: Array<[number, number]>): Promise<void> {
  const box = await page.locator("canvas").first().boundingBox();
  if (!box) throw new Error("the viewer canvas has no box");
  for (const [x, y] of fractions) await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
}

async function drawPolygonUntilTheCameraIsStill(page: Page, corners: Array<[number, number]>): Promise<void> {
  const overlay = page.getByTestId("layer-tool-overlay");
  const drawnCorners = overlay.locator("circle");
  await expect(async () => {
    if ((await drawnCorners.count()) > 0) {
      await page.keyboard.press("Escape");
      await page.getByTestId("cut-button").click();
    }
    await clickCanvasAt(page, corners);
    await expect(drawnCorners).toHaveCount(corners.length, { timeout: 1_000 });
    await page.keyboard.press("Enter");
    await expect(overlay).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: TOOL_TIMEOUT_MS });
}

async function convertedFileHashes(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle("pcv-converted");
    const hashes: Record<string, string> = {};
    for await (const [name, handle] of folder as unknown as AsyncIterable<[string, FileSystemFileHandle]>) {
      if (!name.endsWith(".copc.laz")) continue;
      const digest = await crypto.subtle.digest("SHA-256", await (await handle.getFile()).arrayBuffer());
      hashes[name] = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    return hashes;
  });
}

async function openCopcFile(page: Page, path: string): Promise<void> {
  await page.reload();
  const openButton = page.getByTestId("open-button");
  await expect(openButton).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("export-button")).toBeDisabled();
  const chooserPromise = page.waitForEvent("filechooser");
  await openButton.click();
  await (await chooserPromise).setFiles(path);
  await expect(page.getByTestId("layer-row")).toHaveCount(1, { timeout: CONVERSION_TIMEOUT_MS });
}

test("カットで作ったレイヤーを書き出すと、開いているファイルと同じ中身が落ち、開き直すと点数が同じ", async ({ page }) => {
  const before = await convertedFileHashes(page);
  await page.getByTestId("cut-button").click();
  await drawPolygonUntilTheCameraIsStill(page, [
    [0.45, 0.4],
    [0.55, 0.4],
    [0.5, 0.6],
  ]);
  await expectNewSelectedLayer(page, "カット - ", 2);
  const cutCount = await selectedPointCount(page);
  const made = Object.entries(await convertedFileHashes(page)).filter(([name]) => !(name in before));
  expect(made).toHaveLength(1);

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-button").click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe("カット - synthetic.copc.laz");
  const saved = join(tmpDir, download.suggestedFilename());
  await download.saveAs(saved);
  expect(createHash("sha256").update(readFileSync(saved)).digest("hex")).toBe(made[0][1]);

  await openCopcFile(page, saved);
  expect(await selectedPointCount(page)).toBe(cutCount);
  expect(cutCount).toBeLessThan(SOURCE_POINT_COUNT);

  const againPromise = page.waitForEvent("download");
  await page.getByTestId("export-button").click();
  const again = join(tmpDir, "again.copc.laz");
  await (await againPromise).saveAs(again);
  expect(readFileSync(again).equals(readFileSync(saved))).toBe(true);
});

test("間引くと、点が減った新しいレイヤーができる", async ({ page }) => {
  await thin(page, "5");
  await expectFewerPointsThanTheSource(page);
});

test("フィルタをかけると、近くの点が少ない点を除いた新しいレイヤーができる", async ({ page }) => {
  await page.getByTestId("filter-button").click();
  await page.getByTestId("filter-radius").fill("5");
  await page.getByTestId("filter-min-neighbors").fill("40");
  await page.getByTestId("filter-confirm").click();
  await expectNewSelectedLayer(page, "フィルタ - ", 2);
  await expectFewerPointsThanTheSource(page);
});

test("2つのレイヤーを合成すると、点数が合計と同じ新しいレイヤーができる", async ({ page }) => {
  await thin(page, "5");
  const thinnedCount = await selectedPointCount(page);
  await page.getByTestId("layer-row").first().click({ modifiers: ["Control"] });
  await page.getByTestId("merge-button").click();
  await expectNewSelectedLayer(page, "合成 (2)", 3);
  expect(await selectedPointCount(page)).toBe(SOURCE_POINT_COUNT + thinnedCount);
});

test("多角形でカットすると、囲んだ中の点だけの新しいレイヤーができる", async ({ page }) => {
  await page.getByTestId("cut-button").click();
  await drawPolygonUntilTheCameraIsStill(page, [
    [0.45, 0.4],
    [0.55, 0.4],
    [0.5, 0.6],
  ]);
  await expectNewSelectedLayer(page, "カット - ", 2);
  await expectFewerPointsThanTheSource(page);
});

test("DTM を作ると、地表のレイヤーとダウンロードできるファイルができる", async ({ page }) => {
  await page.getByTestId("dtm-button").click();
  await page.getByTestId("dtm-confirm").click();
  await expectNewSelectedLayer(page, "地表 - ", 2);
  expect(await selectedPointCount(page)).toBeGreaterThan(0);
  await expect(page.getByTestId("dtm-info")).toBeVisible();
});

test("ラスタ化のウィンドウで書き出すと、GeoTIFF をダウンロードできる", async ({ page }) => {
  await page.getByTestId("raster-button").click();
  await expect(page.getByTestId("raster-canvas")).toBeVisible({ timeout: TOOL_TIMEOUT_MS });
  await expect(page.getByTestId("raster-preview-error")).toHaveCount(0);
  await page.getByTestId("raster-export").click();
  await expect(page.getByTestId("raster-download-link")).toBeVisible({ timeout: TOOL_TIMEOUT_MS });
});

test("断面を作ると、板の中の点の新しいレイヤーと、断面線の入った断面のパネルができる", async ({ page }) => {
  await page.getByTestId("section-button").click();
  await clickUntilAPointIsPicked(page, [0.42, 0.5], page.getByTestId("layer-tool-overlay").locator("circle"));
  await clickUntilAPointIsPicked(page, [0.58, 0.5], page.getByTestId("section-confirm"));
  await page.getByTestId("section-thickness").fill("5");
  await page.getByTestId("section-confirm").click();
  await expectNewSelectedLayer(page, "断面 - ", 2);
  await expectFewerPointsThanTheSource(page);
  await expect(page.getByTestId("section-panel")).toBeVisible();
  await expect(page.getByTestId("section-export-csv")).toBeVisible({ timeout: TOOL_TIMEOUT_MS });
});

test("距離を測った直後にカットすると、測った点群が切り出される", async ({ page }) => {
  await page.getByRole("button", { name: "距離" }).click();
  const measurement = page.getByTestId("layer-row").filter({ hasText: "距離 1" });
  await expect(async () => {
    await clickCanvasAt(page, [
      [0.48, 0.5],
      [0.52, 0.5],
    ]);
    await expect(measurement).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: TOOL_TIMEOUT_MS });

  await page.getByTestId("cut-button").click();
  await drawPolygonUntilTheCameraIsStill(page, [
    [0.45, 0.4],
    [0.55, 0.4],
    [0.5, 0.6],
  ]);

  await expect(page.getByTestId("layer-row").filter({ hasText: "カット - synthetic" })).toHaveAttribute("aria-selected", "true", {
    timeout: TOOL_TIMEOUT_MS,
  });
  await expectFewerPointsThanTheSource(page);
});

test.describe("タッチの入力", () => {
  test.use({ hasTouch: true });

  const FINGER_JITTER_PX = { x: 6, y: 4 };
  const BETWEEN_TAPS_MS = 500;
  const WITHIN_DOUBLE_TAP_MS = 80;

  async function touchCanvas(page: Page): Promise<(corner: [number, number]) => Promise<void>> {
    const session = await page.context().newCDPSession(page);
    const box = await page.locator("canvas").first().boundingBox();
    if (!box) throw new Error("the viewer canvas has no box");
    return async ([fx, fy]) => {
      const x = box.x + box.width * fx;
      const y = box.y + box.height * fy;
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + FINGER_JITTER_PX.x, y: y + FINGER_JITTER_PX.y }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
  }

  async function recordCanvasClicks(page: Page): Promise<() => Promise<string[]>> {
    await page.evaluate(() => {
      const seen: string[] = [];
      for (const type of ["click", "dblclick"]) window.addEventListener(type, (e) => seen.push(`${type} ${(e as MouseEvent).detail}`), true);
      Object.assign(window, { seenCanvasClicks: seen });
    });
    return () => page.evaluate(() => (window as unknown as { seenCanvasClicks: string[] }).seenCanvasClicks);
  }

  async function startCutWithCorners(page: Page, tap: (corner: [number, number]) => Promise<void>, corners: Array<[number, number]>): Promise<void> {
    const drawnCorners = page.getByTestId("layer-tool-overlay").locator("circle");
    await expect(async () => {
      if ((await page.getByTestId("layer-tool-overlay").count()) > 0) await page.keyboard.press("Escape");
      await page.getByTestId("cut-button").tap();
      for (const corner of corners) {
        await tap(corner);
        await page.waitForTimeout(BETWEEN_TAPS_MS);
      }
      await expect(drawnCorners).toHaveCount(corners.length, { timeout: 1_000 });
    }).toPass({ timeout: TOOL_TIMEOUT_MS });
  }

  test("指が少し動くタップで角を選び、「切り出す」でカットできる", async ({ page }) => {
    const tap = await touchCanvas(page);
    await startCutWithCorners(page, tap, [
      [0.45, 0.4],
      [0.55, 0.4],
      [0.55, 0.6],
      [0.45, 0.6],
    ]);
    await page.getByRole("button", { name: "切り出す" }).tap();
    await expectNewSelectedLayer(page, "カット - ", 2);
    await expectFewerPointsThanTheSource(page);
  });

  test("ダブルタップで、角を増やしすぎずにカットを確定できる", async ({ page }) => {
    const tap = await touchCanvas(page);
    await startCutWithCorners(page, tap, [
      [0.45, 0.4],
      [0.55, 0.4],
      [0.55, 0.6],
    ]);
    const seenClicks = await recordCanvasClicks(page);
    await tap([0.45, 0.6]);
    await page.waitForTimeout(WITHIN_DOUBLE_TAP_MS);
    await tap([0.45, 0.6]);
    await expectNewSelectedLayer(page, "カット - ", 2);
    expect(await seenClicks()).toEqual(["click 1", "click 2", "dblclick 2"]);
    await expectFewerPointsThanTheSource(page);
  });

  test("ツールを使っているあいだのダブルタップではカメラが動かず、角が残る", async ({ page }) => {
    const tap = await touchCanvas(page);
    await startCutWithCorners(page, tap, [[0.45, 0.45]]);
    await tap([0.5, 0.5]);
    await page.waitForTimeout(WITHIN_DOUBLE_TAP_MS);
    await tap([0.5, 0.5]);
    await page.waitForTimeout(BETWEEN_TAPS_MS * 2);
    await expect(page.getByTestId("layer-tool-overlay").locator("circle")).toHaveCount(2);
  });
});
