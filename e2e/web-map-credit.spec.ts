import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

const PLANE_RECTANGULAR_9 = 6677;
const NEAR_SHIBUYA = { offsetX: -12_000, offsetY: -37_000 };
const MAGENTA_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z/AfAAQAAf8iCjrwAAAAAElFTkSuQmCC";
const TOOL_TIMEOUT_MS = 30_000;

async function pickAt(page: Page, x: number, y: number, picked: Locator): Promise<void> {
  const nothingPicked = page.getByTestId("layer-tool-hud").getByText("点がありません");
  await expect(async () => {
    await expect(nothingPicked).toHaveCount(0);
    const box = (await page.locator("canvas").first().boundingBox())!;
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    await expect(picked.or(nothingPicked)).toBeVisible();
    expect(await picked.isVisible()).toBe(true);
  }).toPass({ timeout: TOOL_TIMEOUT_MS });
}

test("断面のパネルが出ていても、地理院地図の出典のリンクが隠れない", async ({ page }) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-credit-"));
  const lasPath = join(tmpDir, "shibuya.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: 2000, seed: 11, epsg: PLANE_RECTANGULAR_9, ...NEAR_SHIBUYA }));
  await page.route("https://cyberjapandata.gsi.go.jp/**", (route) =>
    route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: Buffer.from(MAGENTA_PNG, "base64") }),
  );

  try {
    await page.goto("./");
    const chooserPromise = page.waitForEvent("filechooser");
    await page.getByTestId("open-button").click();
    await (await chooserPromise).setFiles(lasPath);
    await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: 45_000 });
    await page.getByRole("dialog", { name: "変換が完了しました" }).getByRole("button", { name: "閉じる" }).click();
    await page.getByTestId("map-permission-allow").click();
    const link = page.getByTestId("map-credit").getByRole("link", { name: "地理院タイル" });
    await link.click({ trial: true });

    await page.getByTestId("section-button").click();
    await pickAt(page, 0.42, 0.5, page.getByTestId("layer-tool-overlay").locator("circle"));
    await pickAt(page, 0.58, 0.5, page.getByTestId("section-confirm"));
    await page.getByTestId("section-thickness").fill("5");
    await page.getByTestId("section-confirm").click();
    await expect(page.getByTestId("section-panel")).toBeVisible({ timeout: TOOL_TIMEOUT_MS });

    await expect(link).toBeVisible();
    await link.click({ trial: true, timeout: 5_000 });
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
