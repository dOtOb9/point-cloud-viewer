export function isTauriEnvironment(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function isAndroidApp(): boolean {
  return isTauriEnvironment() && /android/i.test(navigator.userAgent);
}

export function canExportPointClouds(): boolean {
  return !isAndroidApp();
}
