export function getLocalStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function saveSettingIfStorageAllows(save: () => void): void {
  try {
    save();
  } catch {
    return;
  }
}
