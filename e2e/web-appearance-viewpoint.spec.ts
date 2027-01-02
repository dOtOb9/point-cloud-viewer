import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { buildSyntheticLas } from "../scripts/make-test-las";

test("見た目のボタンは点群を開くまで押せず、開いた後に押すと視点の節が出て、上を選ぶとステータスの視点が変わる", async ({ page }) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "pcv-e2e-view-"));
  const lasPath = join(tmpDir, "synthetic.las");
  writeFileSync(lasPath, buildSyntheticLas({ pointCount: 2000, seed: 11 }));

  try {
    await page.goto("./");

    const openButton = page.getByTestId("open-button");
    await expect(openButton).toBeVisible({ timeout: 30_000 });
    const viewButton = page.getByTestId("appearance-button");
    await expect(viewButton).toBeVisible();
    await expect(viewButton).toBeDisabled();

    const chooserPromise = page.waitForEvent("filechooser");
    await openButton.click();
    const chooser = await chooserPromise;
    await chooser.setFiles(lasPath);

    await expect(page.getByTestId("conversion-breakdown")).toBeVisible({ timeout: 45_000 });
    const conversionDoneDialog = page.getByRole("dialog", { name: "変換が完了しました" });
    await conversionDoneDialog.getByRole("button", { name: "閉じる" }).click();
    await expect(conversionDoneDialog).toHaveCount(0);
    await expect(viewButton).toBeEnabled({ timeout: 15_000 });

    const viewStatus = page.getByTestId("view-status");
    await expect(viewStatus).toBeVisible({ timeout: 15_000 });
    const statusBefore = await viewStatus.innerText();
    await expect(viewStatus).toHaveText(statusBefore, { useInnerText: true });
    await expect(viewStatus).not.toContainText("上");

    await viewButton.click();
    await expect(page.getByTestId("view-presets")).toBeVisible();

    const topPreset = page.getByTestId("view-preset-top");
    await topPreset.click();
    await expect(topPreset).toHaveAttribute("aria-pressed", "true");
    await expect(viewStatus).not.toHaveText(statusBefore, { useInnerText: true });
    await expect(viewStatus).toContainText("上");
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
