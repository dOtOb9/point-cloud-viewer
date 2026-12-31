export function keepSystemBarsInDeviceSchemeAtStart(): void {
  const deviceIsDark = matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.systemBars = deviceIsDark ? "dark" : "light";
}
