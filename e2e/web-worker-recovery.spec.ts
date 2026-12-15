import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

test("点群を処理する Worker の読み込みに失敗しても、開く操作でもう一度読み込まれて点群が開く", async ({ page }) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-recovery-"));
  const lasPath = join(tmpDir, "synthetic.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: 2000, seed: 11 }));
  let workerRequests = 0;
  await page.route(/copc\.worker.*\.js/, async (route) => {
    workerRequests++;
    if (workerRequests === 1) await route.abort();
    else await route.continue();
  });

  try {
    await page.goto("./");
    const openButton = page.getByTestId("open-button");
    await expect(openButton).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => workerRequests).toBe(1);
    const chooserPromise = page.waitForEvent("filechooser");
    await openButton.click();
    await (await chooserPromise).setFiles(lasPath);

    await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("viewer-error")).toHaveCount(0);
    expect(workerRequests).toBe(2);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
