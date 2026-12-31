import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

const POINT_DATA_OFFSET_AT = 96;

async function open(page: Page, path: string): Promise<void> {
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("open-button").click();
  await (await chooserPromise).setFiles(path);
}

test("壊れた LAS を開くと理由が出て、続けて正しい LAS を開ける", async ({ page }) => {
  const folder = mkdtempSync(join(tmpdir(), "pcv-e2e-"));
  const intact = Buffer.from(buildSyntheticLas({ pointCount: 2000, seed: 7 }));
  const broken = Buffer.from(intact);
  broken.writeUInt32LE(broken.length + 1, POINT_DATA_OFFSET_AT);
  const intactPath = join(folder, "intact.las");
  const brokenPath = join(folder, "broken.las");
  writeFileSync(intactPath, intact);
  writeFileSync(brokenPath, broken);

  try {
    await page.goto("./");
    await expect(page.getByTestId("open-button")).toBeVisible({ timeout: 30_000 });
    await open(page, brokenPath);
    await expect(page.getByText("LAS/LAZ が壊れています").first()).toBeVisible({ timeout: 45_000 });

    await page.getByRole("dialog").filter({ hasText: "LAS/LAZ が壊れています" }).getByRole("button", { name: "閉じる" }).click();

    await open(page, intactPath);
    await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: 45_000 });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
