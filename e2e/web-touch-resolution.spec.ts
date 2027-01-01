import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

const DEVICE_PIXEL_RATIO = 2;
const PICK_TOLERANCE_PX = 10;

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: DEVICE_PIXEL_RATIO, viewport: { width: 700, height: 900 } });

let tmpDir: string;

test.beforeEach(async ({ page }) => {
  tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-touch-"));
  const lasPath = join(tmpDir, "synthetic.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: 20_000, seed: 11 }));
  await page.goto("./");
  const openButton = page.getByTestId("open-button");
  await expect(openButton).toBeVisible({ timeout: 30_000 });
  const chooserPromise = page.waitForEvent("filechooser");
  await openButton.click();
  await (await chooserPromise).setFiles(lasPath);
  await page.getByRole("dialog", { name: "変換が完了しました" }).getByRole("button", { name: "閉じる" }).click({ timeout: 45_000 });
});

test.afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

function canvasPixelsPerCssPixel(page: Page): Promise<number> {
  return page
    .locator("canvas")
    .first()
    .evaluate((canvas: HTMLCanvasElement) => Math.round((canvas.width / canvas.clientWidth) * 100) / 100);
}

async function canvasBox(page: Page) {
  const box = await page.locator("canvas").first().boundingBox();
  if (!box) throw new Error("the viewer canvas has no box");
  return box;
}

test("タッチの端末では、止まっている間は画面の画素で描き、視点を回している間は半分の大きさで描く", async ({ page }) => {
  await expect.poll(() => canvasPixelsPerCssPixel(page)).toBe(DEVICE_PIXEL_RATIO);

  const box = await canvasBox(page);
  let x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  await expect
    .poll(async () => {
      x += 5;
      await page.mouse.move(x, box.y + box.height / 2);
      return canvasPixelsPerCssPixel(page);
    })
    .toBe(DEVICE_PIXEL_RATIO / 2);
  await page.mouse.up();

  await expect.poll(() => canvasPixelsPerCssPixel(page)).toBe(DEVICE_PIXEL_RATIO);
});

test("画面の画素で描いていても、距離の計測の点はクリックした所に出る", async ({ page }) => {
  await expect.poll(() => canvasPixelsPerCssPixel(page)).toBe(DEVICE_PIXEL_RATIO);
  await page.getByRole("button", { name: "距離" }).click();
  const box = await canvasBox(page);
  const clicks = [
    { x: box.width * 0.4, y: box.height * 0.5 },
    { x: box.width * 0.6, y: box.height * 0.5 },
  ];
  const dots = page.getByTestId("measure-overlay").locator("circle");

  for (const [index, click] of clicks.entries()) {
    await expect(async () => {
      if ((await dots.count()) <= index) await page.mouse.click(box.x + click.x, box.y + click.y);
      await expect(dots).toHaveCount(index + 1, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  }

  for (const [index, click] of clicks.entries()) {
    const dot = dots.nth(index);
    const offset = Math.hypot(Number(await dot.getAttribute("cx")) - click.x, Number(await dot.getAttribute("cy")) - click.y);
    expect(offset).toBeLessThan(PICK_TOLERANCE_PX);
  }
});
