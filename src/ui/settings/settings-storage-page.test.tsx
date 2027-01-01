// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createConvertedFilesContext } from "../../app/converted-files";
import { createDisplayContext } from "../../app/display-settings";
import { createBlockedCleanupStore } from "../../app/storage-cleanup";
import { SettingsModal } from "./SettingsModal";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

type ModalProps = ComponentProps<typeof SettingsModal>;

async function openStoragePage(isBrowser: boolean) {
  const list = vi.fn(async () => []);
  const refreshStorageInfo = vi.fn(async () => {});
  const defaults = { isMobile: false, renderScale: 1, movingRenderScale: null, pixelRatio: 1, pickReachCssPx: 4, pointShape: "round", edlEnabled: true, glassEnabled: true, pointBudgetMax: 1, pointBudgetStart: 1, movingFrameTargetMs: null, loadMultipliers: { stillLoad: 2, retained: 2 } } as const;
  const props: ModalProps = {
    open: true,
    onClose: () => {},
    theme: { preference: "system", setPreference: () => {} } as unknown as ModalProps["theme"],
    update: { enabled: false, setEnabled: () => {} } as unknown as ModalProps["update"],
    display: createDisplayContext(defaults, true, () => null),
    opfs: {
      opfsStorageInfo: null,
      storageCleanupContext: { blockedByConversion: createBlockedCleanupStore(), refreshStorageInfo },
    } as unknown as ModalProps["opfs"],
    convertedFiles: createConvertedFilesContext({ list, remove: async () => {}, reportError: () => {} }),
    tempDirSetting: { tempDir: null, supportsCustomTempDir: false } as ModalProps["tempDirSetting"],
    isBrowser,
  };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<SettingsModal {...props} />));
  const readsBeforeOpeningThePage = list.mock.calls.length + refreshStorageInfo.mock.calls.length;
  await act(async () => document.querySelector<HTMLElement>('[data-testid="settings-storage"]')?.click());
  const text = document.body.textContent ?? "";
  act(() => root.unmount());
  container.remove();
  return { list, refreshStorageInfo, readsBeforeOpeningThePage, text };
}

it("lists the converted files only when the storage page opens on the desktop", async () => {
  const { list, refreshStorageInfo, readsBeforeOpeningThePage, text } = await openStoragePage(false);

  expect(readsBeforeOpeningThePage).toBe(0);
  expect(list).toHaveBeenCalledTimes(1);
  expect(refreshStorageInfo).not.toHaveBeenCalled();
  expect(text).toContain("変換結果の保存領域");
});

it("reads the browser storage instead on the web", async () => {
  const { list, refreshStorageInfo, readsBeforeOpeningThePage, text } = await openStoragePage(true);

  expect(readsBeforeOpeningThePage).toBe(0);
  expect(list).not.toHaveBeenCalled();
  expect(refreshStorageInfo).toHaveBeenCalledTimes(1);
  expect(text).toContain("ブラウザの保存領域");
});
