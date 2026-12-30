import { expect, type Locator, type Page } from "@playwright/test";

const PICK_TIMEOUT_MS = 30_000;

export async function clickUntilAPointIsPicked(page: Page, [x, y]: [number, number], picked: Locator): Promise<void> {
  const nothingPicked = page.getByTestId("layer-tool-hud").getByText("点がありません");
  await expect(async () => {
    await expect(nothingPicked).toHaveCount(0);
    const box = await page.locator("canvas").first().boundingBox();
    if (!box) throw new Error("the viewer canvas has no box");
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    await expect(picked.or(nothingPicked)).toBeVisible({ timeout: PICK_TIMEOUT_MS });
    expect(await picked.isVisible()).toBe(true);
  }).toPass({ timeout: PICK_TIMEOUT_MS });
}
