import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

const PLANE_RECTANGULAR_9 = 6677;
const NEAR_SHIBUYA = { offsetX: -12_000, offsetY: -37_000 };
const MAGENTA_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z/AfAAQAAf8iCjrwAAAAAElFTkSuQmCC";

async function openLas(page: Page, lasPath: string): Promise<void> {
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-button").click();
  await (await chooserPromise).setFiles(lasPath);
  await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: 45_000 });
  await page.getByRole("dialog", { name: "変換が完了しました" }).getByRole("button", { name: "閉じる" }).click();
}

async function shareOfMagenta(page: Page): Promise<number> {
  const screenshot = (await page.locator("canvas").first().screenshot()).toString("base64");
  return await page.evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let magenta = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] > 200) magenta += 1;
    return magenta / (data.length / 4);
  }, screenshot);
}

test("地理院地図は許可するまで取りに行かず、許可すると3Dと地図モードの両方に出典と一緒に出て、背景のスイッチで切り替えられる", async ({ page }) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-gsi-"));
  const lasPath = join(tmpDir, "shibuya.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: 2000, seed: 13, epsg: PLANE_RECTANGULAR_9, ...NEAR_SHIBUYA }));
  const requested: string[] = [];
  await page.route("https://cyberjapandata.gsi.go.jp/**", async (route) => {
    requested.push(route.request().url());
    await route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: Buffer.from(MAGENTA_PNG, "base64") });
  });

  try {
    await page.goto("./");
    await openLas(page, lasPath);
    await expect(page.getByTestId("map-permission-allow")).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1000);
    expect(requested).toEqual([]);

    await page.getByTestId("map-permission-allow").click();
    const credit = page.getByTestId("map-credit");
    await expect(credit.getByRole("link", { name: "地理院タイル" })).toHaveAttribute("href", "https://maps.gsi.go.jp/development/ichiran.html");
    await expect.poll(() => shareOfMagenta(page), { timeout: 15_000 }).toBeGreaterThan(0.1);
    await page.getByTestId("map-mode-button").click();
    await expect.poll(() => shareOfMagenta(page), { timeout: 15_000 }).toBeGreaterThan(0.4);
    expect(requested.every((url) => /\/xyz\/std\/\d+\/\d+\/\d+\.png$/.test(url))).toBe(true);

    await page.getByTestId("map-mode-button").click();
    await expect(page.getByTestId("map-mode-button")).toHaveAccessibleName("2D");
    await expect(credit).toBeVisible();
    await expect.poll(() => shareOfMagenta(page), { timeout: 15_000 }).toBeGreaterThan(0.1);

    const gsiLayer = page.getByRole("switch", { name: "地理院地図を表示" });
    await gsiLayer.uncheck();
    await expect(credit).toHaveCount(0);
    await expect.poll(() => shareOfMagenta(page), { timeout: 15_000 }).toBeLessThan(0.05);
    await gsiLayer.check();
    await expect(page.getByTestId("map-permission-allow")).toHaveCount(0);
    await expect.poll(() => shareOfMagenta(page), { timeout: 15_000 }).toBeGreaterThan(0.1);
    await expect(page.getByTestId("layer-row")).toHaveCount(1);
    await expect(page.getByTestId("viewer-error")).toHaveCount(0);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("左下のボタンで地図モードに入り、もう一度押すと前の視点に戻る", async ({ page }) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-map-"));
  const lasPath = join(tmpDir, "synthetic.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: 2000, seed: 12 }));

  try {
    await page.goto("./");
    const mapButton = page.getByTestId("map-mode-button");
    await expect(mapButton).toBeDisabled({ timeout: 30_000 });

    await openLas(page, lasPath);
    await expect(mapButton).toBeEnabled({ timeout: 15_000 });

    const viewStatus = page.getByTestId("view-status");
    await expect(viewStatus).toBeVisible({ timeout: 15_000 });
    const statusBefore = await viewStatus.innerText();

    await mapButton.click();
    await expect(viewStatus).toContainText("平行投影");
    await expect(viewStatus).toContainText("上");
    await expect(mapButton).toHaveAccessibleName("3D");
    await expect(page.getByTestId("map-notice")).toContainText("座標系が分からない");
    await expect(mapButton.getByTestId("sketch-3d")).toBeVisible();

    await mapButton.click();
    await expect(viewStatus).toHaveText(statusBefore, { useInnerText: true });
    await expect(mapButton).toHaveAccessibleName("2D");
    await expect(mapButton.getByTestId("sketch-2d")).toBeVisible();
    await expect(page.getByTestId("viewer-error")).toHaveCount(0);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
