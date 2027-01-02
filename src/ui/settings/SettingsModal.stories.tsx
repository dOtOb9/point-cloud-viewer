import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { createConvertedFilesContext } from "../../app/converted-files";
import { createDisplayContext } from "../../app/display-settings";
import { createBlockedCleanupStore } from "../../app/storage-cleanup";
import { defaultRenderSettings } from "../../renderer/device-profile";
import { SettingsModal } from "./SettingsModal";

type ModalProps = ComponentProps<typeof SettingsModal>;

function SettingsModalWithFakes({ isBrowser }: { isBrowser: boolean }) {
  const [display] = useState(() =>
    createDisplayContext(defaultRenderSettings({ deviceMemoryGiB: undefined, pointerCoarse: false }), () => null),
  );
  const [convertedFiles] = useState(() =>
    createConvertedFilesContext({ list: async () => [], remove: async () => {}, reportError: () => {} }),
  );
  const props: ModalProps = {
    open: true,
    onClose: () => {},
    theme: { preference: "system", theme: "light", setPreference: () => {} },
    update: {
      status: "none",
      latest: null,
      currentVersion: "9.8.6",
      enabled: true,
      setEnabled: () => {},
      dismiss: () => {},
      openRelease: async () => {},
      canInstallInApp: true,
      install: { phase: "idle" },
      downloadLatest: async () => {},
      installDownloaded: async () => {},
    },
    display,
    opfs: {
      opfsStorageInfo: null,
      refreshOpfsStorageInfo: async () => {},
      requestOpfsPersistentStorage: async () => {},
      storageCleanupContext: {
        lockManager: { request: async (_name, _options, callback) => callback(null) },
        removeAllScratchDirs: async () => {},
        removeScratchDir: async () => {},
        removeAllCachedConversions: async () => {},
        removeCachedConversion: async () => {},
        refreshStorageInfo: async () => {},
        reportError: () => {},
        blockedByConversion: createBlockedCleanupStore(),
      },
    },
    convertedFiles,
    tempDirSetting: {
      tempDir: null,
      getTempDir: () => null,
      supportsCustomTempDir: !isBrowser,
      pickAndSetTempDir: async () => {},
      clearTempDir: () => {},
    },
    isBrowser,
  };
  return <SettingsModal {...props} />;
}

const meta = {
  component: SettingsModalWithFakes,
  parameters: { controls: { include: ["isBrowser"] } },
} satisfies Meta<typeof SettingsModalWithFakes>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Web: Story = { name: "設定の一覧（Web）", args: { isBrowser: true } };
export const Desktop: Story = { name: "設定の一覧（デスクトップ）", args: { isBrowser: false } };
