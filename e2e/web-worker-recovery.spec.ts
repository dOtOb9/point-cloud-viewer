import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

const DISPLAY_WORKER_REQUEST = 1;
const PROCESSING_WORKER_REQUEST = 2;

let tmpDir: string;
let lasPath: string;

test.beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-recovery-"));
  lasPath = join(tmpDir, "synthetic.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: 2000, seed: 11 }));
});

test.afterEach(() => rmSync(tmpDir, { recursive: true, force: true }));

async function failOneWorkerRequest(page: Page, failing: number): Promise<{ count: number }> {
  const requests = { count: 0 };
  await page.route(/copc\.worker.*\.js/, async (route) => {
    requests.count++;
    if (requests.count === failing) await route.abort();
    else await route.continue();
  });
  return requests;
}

async function openTheLas(page: Page): Promise<void> {
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-button").click();
  await (await chooserPromise).setFiles(lasPath);
}

test("表示用の Worker の読み込みに失敗しても、開く操作でもう一度読み込まれて点群が開く", async ({ page }) => {
  const requests = await failOneWorkerRequest(page, DISPLAY_WORKER_REQUEST);
  await page.goto("./");
  await expect(page.getByTestId("open-button")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => requests.count).toBe(1);
  await openTheLas(page);

  await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("viewer-error")).toHaveCount(0);
  expect(requests.count).toBe(3);
});

test("処理用の Worker の読み込みに失敗したらエラーが出て、もう一度開くと変換できる", async ({ page }) => {
  const requests = await failOneWorkerRequest(page, PROCESSING_WORKER_REQUEST);
  await page.goto("./");
  await expect(page.getByTestId("open-button")).toBeVisible({ timeout: 30_000 });
  await openTheLas(page);
  await expect(page.getByText("点群を処理する Worker が止まりました").first()).toBeVisible({ timeout: 30_000 });

  await page.keyboard.press("Escape");
  await openTheLas(page);
  await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("viewer-error")).toHaveCount(0);
  expect(requests.count).toBe(3);
});
