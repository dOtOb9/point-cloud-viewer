import { useEffect, useState } from "react";
import {
  checkForUpdateIfEnabled,
  createUpdateCheckContext,
  dismissUpdate,
  downloadLatestUpdate,
  installDownloadedUpdate as installDownloadedUpdateStep,
  openLatestRelease,
  setUpdateCheckEnabled,
  stopUpdateChecks,
  updateStatus,
  type UpdateInstall,
  type UpdateStatus,
} from "../app/update-check";
import { fetchLatestRelease, type LatestRelease } from "../datasource/api/update-check";
import { canInstallUpdateInApp, downloadUpdate, getAppVersion, installDownloadedUpdate, openReleasePage } from "../datasource/tauri/tauri";
import { saveSettingIfStorageAllows } from "./setting-storage";
import { useStore } from "./useStore";

const STORAGE_KEY = "pcv-update-check-enabled";

function readStoredEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export interface UpdateCheckState {
  status: UpdateStatus;
  latest: LatestRelease | null;
  currentVersion: string | null;
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  dismiss: () => void;
  openRelease: () => Promise<void>;
  canInstallInApp: boolean;
  install: UpdateInstall;
  downloadLatest: () => Promise<void>;
  installDownloaded: () => Promise<void>;
}

export function useUpdateCheck(): UpdateCheckState {
  const [ctx] = useState(() =>
    createUpdateCheckContext(
      {
        checkingAllowed: !import.meta.env.DEV,
        getAppVersion,
        fetchLatestRelease,
        openReleasePage,
        downloadUpdate,
        installDownloadedUpdate,
        saveEnabled: (enabled) => saveSettingIfStorageAllows(() => localStorage.setItem(STORAGE_KEY, String(enabled))),
      },
      readStoredEnabled(),
    ),
  );
  useEffect(() => {
    void checkForUpdateIfEnabled(ctx);
    return () => stopUpdateChecks(ctx);
  }, [ctx]);
  const model = useStore(ctx.state);

  return {
    status: updateStatus(model, ctx.checkingAllowed),
    latest: model.latest,
    currentVersion: model.currentVersion,
    enabled: model.enabled,
    setEnabled: (enabled) => setUpdateCheckEnabled(ctx, enabled),
    dismiss: () => dismissUpdate(ctx),
    openRelease: () => openLatestRelease(ctx),
    canInstallInApp: canInstallUpdateInApp(),
    install: model.install,
    downloadLatest: () => downloadLatestUpdate(ctx),
    installDownloaded: () => installDownloadedUpdateStep(ctx),
  };
}
