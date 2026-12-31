import { useEffect, useState } from "react";
import { createStore, type Store } from "../app/store";
import { pickTempDirectory, supportsCustomTempDir as fetchSupportsCustomTempDir } from "../datasource/tauri/tauri";
import { isTauriEnvironment } from "../datasource/api/environment";
import { saveSettingIfStorageAllows } from "./setting-storage";
import { useStore } from "./useStore";

const TEMP_DIR_STORAGE_KEY = "pcv-conversion-temp-dir";

function readStoredTempDir(): string | null {
  try {
    return localStorage.getItem(TEMP_DIR_STORAGE_KEY);
  } catch {
    return null;
  }
}

export interface TempDirSetting {
  tempDir: string | null;
  getTempDir: () => string | null;
  supportsCustomTempDir: boolean;
  pickAndSetTempDir: () => Promise<void>;
  clearTempDir: () => void;
}

interface TempDirActions {
  getTempDir: () => string | null;
  pickAndSetTempDir: () => Promise<void>;
  clearTempDir: () => void;
}

function createTempDirActions(store: Store<string | null>): TempDirActions {
  const setTempDir = (dir: string | null) => {
    store.set(dir);
    saveSettingIfStorageAllows(() => {
      if (dir === null) {
        localStorage.removeItem(TEMP_DIR_STORAGE_KEY);
      } else {
        localStorage.setItem(TEMP_DIR_STORAGE_KEY, dir);
      }
    });
  };
  return {
    getTempDir: store.get,
    pickAndSetTempDir: async () => {
      const picked = await pickTempDirectory();
      if (picked) setTempDir(picked);
    },
    clearTempDir: () => setTempDir(null),
  };
}

export function useTempDir(): TempDirSetting {
  const [store] = useState(() => createStore<string | null>(readStoredTempDir()));
  const [actions] = useState(() => createTempDirActions(store));
  const tempDir = useStore(store);
  const [supportsCustomTempDir, setSupportsCustomTempDir] = useState(true);

  useEffect(() => {
    if (!isTauriEnvironment()) return;
    fetchSupportsCustomTempDir()
      .then(setSupportsCustomTempDir)
      .catch((e: unknown) => console.error("supportsCustomTempDir failed", e));
  }, []);

  return { tempDir, supportsCustomTempDir, ...actions };
}
