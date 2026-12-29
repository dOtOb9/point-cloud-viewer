import type { MapTile } from "../../plugin-api";

export const GSI_TILE_LIST_URL = "https://maps.gsi.go.jp/development/ichiran.html";

const REQUEST_TIMEOUT_MS = 15_000;

export function standardMapUrl({ zoom, x, y }: MapTile): string {
  return `https://cyberjapandata.gsi.go.jp/xyz/std/${zoom}/${x}/${y}.png`;
}

export async function fetchStandardMap(tile: MapTile): Promise<ImageBitmap | null> {
  const response = await fetch(standardMapUrl(tile), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`地理院地図のサーバーが ${response.status} を返しました`);
  return await createImageBitmap(await response.blob());
}
