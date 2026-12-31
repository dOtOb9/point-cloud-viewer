import { useState } from "react";
import {
  cleanupStaleScratchDirs,
  clearAllCachedConversions,
  ensurePersistentStorage,
  estimateQuota,
  getOpfsUsageBreakdown,
  isPersisted,
  removeCachedConversionEntry,
  removeScratchDirByName,
} from "../datasource/web/opfs";
import { isTauriEnvironment } from "../datasource/api/environment";
import { createBlockedCleanupStore, type StorageCleanupContext } from "../app/storage-cleanup";
import { createStorageInfoContext, refreshStorageInfo, requestPersistentStorage, type OpfsStorageInfo } from "../app/storage-info";
import { useStore } from "./useStore";

export interface OpfsStorage {
  opfsStorageInfo: OpfsStorageInfo | null;
  refreshOpfsStorageInfo: () => Promise<void>;
  requestOpfsPersistentStorage: () => Promise<void>;
  storageCleanupContext: StorageCleanupContext;
}

export function useOpfsStorage(reportError: StorageCleanupContext["reportError"]): OpfsStorage {
  const [storage] = useState(() => {
    const info = createStorageInfoContext({
      hasOpfs: !isTauriEnvironment(),
      estimateQuota,
      getUsageBreakdown: getOpfsUsageBreakdown,
      isPersisted,
      askToPersist: () => ensurePersistentStorage(navigator.storage),
    });
    const refreshOpfsStorageInfo = () => refreshStorageInfo(info);
    const storageCleanupContext: StorageCleanupContext = {
      lockManager: navigator.locks,
      removeAllScratchDirs: cleanupStaleScratchDirs,
      removeScratchDir: removeScratchDirByName,
      removeAllCachedConversions: clearAllCachedConversions,
      removeCachedConversion: removeCachedConversionEntry,
      refreshStorageInfo: refreshOpfsStorageInfo,
      reportError,
      blockedByConversion: createBlockedCleanupStore(),
    };
    return {
      info,
      refreshOpfsStorageInfo,
      requestOpfsPersistentStorage: () => requestPersistentStorage(info),
      storageCleanupContext,
    };
  });
  const opfsStorageInfo = useStore(storage.info.state);
  return {
    opfsStorageInfo,
    refreshOpfsStorageInfo: storage.refreshOpfsStorageInfo,
    requestOpfsPersistentStorage: storage.requestOpfsPersistentStorage,
    storageCleanupContext: storage.storageCleanupContext,
  };
}
