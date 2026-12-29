const POINT_CLOUD_EXTENSION = /\.(copc|laz|las|pcd|ply|e57)$/i;
const CHARACTERS_WINDOWS_REFUSES = /[<>:"/\\|?*\p{Cc}]/gu;
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/i;
const MAX_STEM_LENGTH = 200;
const FALLBACK_STEM = "点群";
const EXPORTED_EXTENSION = ".copc.laz";

function withoutPointCloudExtensions(name: string): string {
  let stem = name;
  while (POINT_CLOUD_EXTENSION.test(stem)) stem = stem.replace(POINT_CLOUD_EXTENSION, "");
  return stem;
}

function withoutTrailingDotsAndSpaces(name: string): string {
  return name.replace(/[. ]+$/, "");
}

function cutToLength(name: string): string {
  if (name.length <= MAX_STEM_LENGTH) return name;
  const cut = name.slice(0, MAX_STEM_LENGTH);
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
}

function isWindowsDeviceName(stem: string): boolean {
  const beforeFirstDot = stem.split(".")[0];
  return WINDOWS_DEVICE_NAME.test(withoutTrailingDotsAndSpaces(beforeFirstDot));
}

export function pointCloudFileName(layerName: string): string {
  const usable = withoutPointCloudExtensions(layerName.trim()).replace(CHARACTERS_WINDOWS_REFUSES, "_");
  const stem = withoutTrailingDotsAndSpaces(cutToLength(usable).trimStart());
  if (stem === "") return `${FALLBACK_STEM}${EXPORTED_EXTENSION}`;
  return `${isWindowsDeviceName(stem) ? "_" : ""}${stem}${EXPORTED_EXTENSION}`;
}
