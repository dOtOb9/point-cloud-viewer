import { expect, test } from "@playwright/test";

const BARS = { top: 100, bottom: 60 };

test("端末の上下の帯の大きさが後から届いても、部品は帯に重ならず、点群の絵もゆがまない", async ({ page }) => {
  await page.goto("./");
  const openButton = page.getByTestId("open-button");
  await expect(openButton).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/fps:[1-9]/)).toBeVisible({ timeout: 30_000 });
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("the page has no viewport");

  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setSafeAreaInsetsOverride", { insets: BARS });

  await expect.poll(async () => (await openButton.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual(BARS.top);
  const canvas = page.locator("canvas").first();
  await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.clientHeight)).toBe(viewport.height - BARS.top - BARS.bottom);
  const stretch = () => canvas.evaluate((c: HTMLCanvasElement) => c.width / c.height / (c.clientWidth / c.clientHeight));
  await expect.poll(stretch).toBeCloseTo(1, 2);
});

test("ブラウザに翻訳を勧めさせない", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator('meta[name="google"]')).toHaveAttribute("content", "notranslate");
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
});
