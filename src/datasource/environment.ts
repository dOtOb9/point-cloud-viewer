export function isTauriEnvironment(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isAndroidApp(): boolean {
  return isTauriEnvironment() && /Android/i.test(navigator.userAgent);
}

export function canExportPointClouds(): boolean {
  return !isAndroidApp();
}
