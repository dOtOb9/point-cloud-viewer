import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true });

async function pinchOpenButton(page: Page): Promise<number> {
  const box = await page.getByTestId("open-button").boundingBox();
  if (!box) throw new Error("the open button has no box");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const fingers = (spread: number) => [
    { x: x - spread, y, id: 0 },
    { x: x + spread, y, id: 1 },
  ];
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(10) });
  for (let spread = 20; spread <= 100; spread += 10) {
    await devtools.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(spread) });
  }
  await devtools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(500);
  return await page.evaluate(() => window.visualViewport?.scale ?? 0);
}

test("ピンチの wheel は打ち消し、ふつうのスクロールの wheel は打ち消さない", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByTestId("open-button")).toBeVisible({ timeout: 30_000 });
  const cancelled = (ctrlKey: boolean) =>
    page.getByTestId("open-button").evaluate(
      (button, ctrl) => !button.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 3, ctrlKey: ctrl })),
      ctrlKey,
    );
  expect(await cancelled(true)).toBe(true);
  expect(await cancelled(false)).toBe(false);
});

test("画面の部品の上でタッチのピンチをしても拡大されない", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByTestId("open-button")).toBeVisible({ timeout: 30_000 });
  expect(await pinchOpenButton(page)).toBeCloseTo(1, 2);
  await page.evaluate(() => (document.documentElement.style.touchAction = "auto"));
  await expect.poll(() => pinchOpenButton(page)).toBeGreaterThan(1.2);
});
