import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

test("左下のボタンで地図モードに入り、もう一度押すと前の視点に戻る", async ({ page }) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-map-"));
  const lasPath = join(tmpDir, "synthetic.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: 2000, seed: 12 }));

  try {
    await page.goto("./");
    const mapButton = page.getByTestId("map-mode-button");
    await expect(mapButton).toBeDisabled({ timeout: 30_000 });

    const chooserPromise = page.waitForEvent("filechooser");
    await page.getByTestId("open-button").click();
    await (await chooserPromise).setFiles(lasPath);
    await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: 45_000 });
    const conversionDoneDialog = page.getByRole("dialog", { name: "変換が完了しました" });
    await conversionDoneDialog.getByRole("button", { name: "閉じる" }).click();
    await expect(mapButton).toBeEnabled({ timeout: 15_000 });

    const viewStatus = page.getByTestId("view-status");
    await expect(viewStatus).toBeVisible({ timeout: 15_000 });
    const statusBefore = await viewStatus.innerText();

    await mapButton.click();
    await expect(viewStatus).toContainText("平行投影");
    await expect(viewStatus).toContainText("上");
    await expect(mapButton).toHaveAccessibleName("3D");
    await expect(mapButton.getByTestId("terrain-sketch")).toBeVisible();

    await mapButton.click();
    await expect(viewStatus).toHaveText(statusBefore, { useInnerText: true });
    await expect(mapButton).toHaveAccessibleName("地図");
    await expect(mapButton.getByTestId("map-sketch")).toBeVisible();
    await expect(page.getByTestId("viewer-error")).toHaveCount(0);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
