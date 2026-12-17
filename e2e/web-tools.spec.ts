import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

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

async function clickUntilAPointIsPicked(page: Page, at: [number, number], picked: Locator): Promise<void> {
  const nothingPicked = page.getByTestId("layer-tool-hud").getByText("点がありません");
  await expect(async () => {
    await expect(nothingPicked).toHaveCount(0);
    await clickCanvasAt(page, [at]);
    await expect(picked.or(nothingPicked)).toBeVisible();
    expect(await picked.isVisible()).toBe(true);
  }).toPass({ timeout: TOOL_TIMEOUT_MS });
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
