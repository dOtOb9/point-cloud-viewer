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

const BAR_COLOR = { light: "rgb(241, 245, 249)", dark: "rgb(0, 0, 0)" } as const;

for (const deviceScheme of ["light", "dark"] as const) {
  for (const appTheme of ["light", "dark"] as const) {
    test(`帯の色は、アプリのテーマでなく端末の明るさに合わせる（端末 ${deviceScheme}、アプリ ${appTheme}）`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: deviceScheme });
      await page.addInitScript((theme) => localStorage.setItem("pcv-theme-preference", theme), appTheme);
      await page.goto("./");
      await expect(page.locator("html")).toHaveAttribute("data-theme", appTheme);
      await expect(page.locator("body")).toHaveCSS("background-color", BAR_COLOR[deviceScheme]);
    });
  }
}

test("開いたまま端末の明るさが変わっても、帯の色は変えない（このアプリの Android 版は、時計の色を起動時にだけ決める）", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("./");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", BAR_COLOR.light);
});
