import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

const CONVERSION_TIMEOUT_MS = 45_000;
const DRAW_TIMEOUT_MS = 30_000;
const GROUND = 2;
const BUILDING = 6;
const WEST_HALF_ENDS_AT_X = 25;
const TOUCH_TARGET_PX = 44;
const NARROW_AND_SHORT = { width: 375, height: 500 };

const LEFT_OF_CENTRE: [number, number] = [0.47, 0.5];
const RIGHT_OF_CENTRE: [number, number] = [0.53, 0.5];

let tmpDir: string;

test.beforeEach(async ({ page }) => {
  tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-classes-"));
  const lasPath = join(tmpDir, "two-classes.las");
  writeFileSync(
    lasPath,
    buildSyntheticLas({ pointCount: 20_000, seed: 3, classificationOf: (x) => (x < WEST_HALF_ENDS_AT_X ? GROUND : BUILDING) }),
  );
  await page.goto("./");
  const openButton = page.getByTestId("open-button");
  await expect(openButton).toBeVisible({ timeout: 30_000 });
  const chooserPromise = page.waitForEvent("filechooser");
  await openButton.click();
  await (await chooserPromise).setFiles(lasPath);
  const conversionDoneDialog = page.getByRole("dialog", { name: "変換が完了しました" });
  await conversionDoneDialog.getByRole("button", { name: "閉じる" }).click({ timeout: CONVERSION_TIMEOUT_MS });
  await expect(conversionDoneDialog).toHaveCount(0);
  await page.getByTestId("view-button").click();
  await page.getByTestId("view-preset-top").click();
  await page.keyboard.press("Escape");
});

test.afterEach(async ({ page }) => {
  rmSync(tmpDir, { recursive: true, force: true });
  await expect(page.getByTestId("viewer-error")).toHaveCount(0);
});

function classCheckbox(page: Page, name: string) {
  return page.getByTestId("layer-class-row").filter({ hasText: name }).getByRole("checkbox");
}

function layerCheckbox(page: Page) {
  return page.getByTestId("layer-row").first().getByRole("checkbox");
}

async function canvasPoint(page: Page, [x, y]: [number, number]): Promise<{ x: number; y: number }> {
  const box = await page.locator("canvas").first().boundingBox();
  if (!box) throw new Error("the viewer canvas has no box");
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

async function pixelsAround(page: Page, at: [number, number]): Promise<string> {
  const centre = await canvasPoint(page, at);
  const shot = await page.screenshot({ clip: { x: centre.x - 8, y: centre.y - 8, width: 16, height: 16 } });
  return shot.toString("base64");
}

async function stillPixelsAround(page: Page, at: [number, number]): Promise<string> {
  let still = "";
  await expect(async () => {
    const before = await pixelsAround(page, at);
    await page.waitForTimeout(500);
    still = await pixelsAround(page, at);
    expect(still).toBe(before);
  }).toPass({ timeout: DRAW_TIMEOUT_MS });
  return still;
}

async function clickToMeasure(page: Page, at: [number, number]): Promise<void> {
  const { x, y } = await canvasPoint(page, at);
  await page.mouse.click(x, y);
}

test("分類のチェックを外すと、その分類の点が画面から消えて計測でも選ばれず、戻すと現れる", async ({ page }) => {
  await page.getByTestId("layer-classes-toggle").click();
  await expect(page.getByTestId("layer-class-row")).toHaveCount(2);
  await expect(page.getByTestId("layer-row")).toHaveCount(1);

  const building = await stillPixelsAround(page, RIGHT_OF_CENTRE);
  const ground = await stillPixelsAround(page, LEFT_OF_CENTRE);

  await classCheckbox(page, "建物").uncheck();
  await expect(page.getByTestId("layer-hidden-classes-badge")).toBeVisible();
  await expect.poll(() => pixelsAround(page, RIGHT_OF_CENTRE), { timeout: DRAW_TIMEOUT_MS }).not.toBe(building);
  expect(await pixelsAround(page, LEFT_OF_CENTRE)).toBe(ground);

  await classCheckbox(page, "建物").check();
  await expect(page.getByTestId("layer-hidden-classes-badge")).toHaveCount(0);
  await expect.poll(() => pixelsAround(page, RIGHT_OF_CENTRE), { timeout: DRAW_TIMEOUT_MS }).toBe(building);

  await classCheckbox(page, "建物").uncheck();
  await expect.poll(() => pixelsAround(page, RIGHT_OF_CENTRE), { timeout: DRAW_TIMEOUT_MS }).not.toBe(building);
  await page.getByRole("button", { name: "距離" }).click();
  await clickToMeasure(page, RIGHT_OF_CENTRE);
  await expect(page.getByTestId("measure-hud")).toContainText("点がありません");
  await clickToMeasure(page, LEFT_OF_CENTRE);
  await clickToMeasure(page, [0.45, 0.45]);
  await expect(page.getByTestId("layer-row")).toHaveCount(2);
});

test("「これだけ」を押すとほかの分類の点が消えて親が横線になり、親を押すと全部出る", async ({ page }) => {
  await page.getByTestId("layer-classes-toggle").click();
  const parent = layerCheckbox(page);
  await expect(parent).toBeChecked();
  const building = await stillPixelsAround(page, RIGHT_OF_CENTRE);
  const ground = await stillPixelsAround(page, LEFT_OF_CENTRE);

  await page.getByRole("button", { name: "2 地表 これだけ表示" }).click();

  await expect(parent).toBeChecked({ indeterminate: true });
  await expect(classCheckbox(page, "地表")).toBeChecked();
  await expect(classCheckbox(page, "建物")).not.toBeChecked();
  await expect.poll(() => pixelsAround(page, RIGHT_OF_CENTRE), { timeout: DRAW_TIMEOUT_MS }).not.toBe(building);
  expect(await pixelsAround(page, LEFT_OF_CENTRE)).toBe(ground);

  await parent.focus();
  await page.keyboard.press("Space");

  await expect(parent).toBeFocused();
  await expect(parent).toBeChecked();
  await expect(classCheckbox(page, "建物")).toBeChecked();
  await expect.poll(() => pixelsAround(page, RIGHT_OF_CENTRE), { timeout: DRAW_TIMEOUT_MS }).toBe(building);
});

test("分類を隠してもツールと書き出しが隠した点も対象にすることを、子の行がずれない位置に出す", async ({ page }) => {
  const errorDialog = page.getByRole("dialog", { name: "エラー" });
  const note = page.getByTestId("hidden-classes-note");
  await expect(note).toHaveCount(0);
  await page.getByTestId("layer-classes-toggle").click();
  await expect(note).toHaveText("ツールと書き出しは、隠した分類の点も対象にします");
  const secondRow = page.getByTestId("layer-class-row").nth(1);
  const secondRowTop = (await secondRow.boundingBox())!.y;
  await classCheckbox(page, "地表").uncheck();
  await expect(page.getByTestId("layer-hidden-classes-badge")).toBeVisible();
  expect((await secondRow.boundingBox())!.y).toBe(secondRowTop);
  await classCheckbox(page, "地表").check();
  await classCheckbox(page, "建物").uncheck();

  const download = page.waitForEvent("download");
  await page.getByTestId("export-button").click();
  await download;

  await page.getByTestId("raster-button").click();
  await expect(page.getByTestId("raster-canvas")).toBeVisible({ timeout: CONVERSION_TIMEOUT_MS });
  await page.getByTestId("raster-close").click();
  await expect(errorDialog).toHaveCount(0);

  await page.getByTestId("layer-classes-toggle").click();
  await expect(note).toBeInViewport();
  await layerCheckbox(page).click();
  await expect(note).toHaveCount(0);

  await page.getByTestId("layer-classes-toggle").click();
  await classCheckbox(page, "建物").uncheck();
  await page.getByTestId("thin-button").click();
  await page.getByTestId("thin-confirm").click();
  await expect(page.getByTestId("layer-row")).toHaveCount(2, { timeout: CONVERSION_TIMEOUT_MS });
  await expect(errorDialog).toHaveCount(0);
});

test("幅の狭い画面でも、分類の行は指で押せる高さがあり、一番下までスクロールすると開閉ボタンに重ならない", async ({ page }) => {
  await page.getByTestId("layer-classes-toggle").click();
  await page.setViewportSize(NARROW_AND_SHORT);
  await expect(page.getByRole("button", { name: "レイヤーパネルを閉じる" })).toBeAttached();
  const panel = page.locator("section").filter({ has: page.getByTestId("layer-row") });
  const toggle = page.getByRole("button", { name: "レイヤーパネルを畳む" });

  for (const target of [page.getByTestId("layer-class-row").first().locator("label"), page.getByTestId("layer-class-only").first()]) {
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }

  await expect(async () => {
    await panel.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
    const last = await panel.locator(":scope > *").last().boundingBox();
    expect(last!.y + last!.height).toBeLessThanOrEqual((await toggle.boundingBox())!.y);
  }).toPass();
});
