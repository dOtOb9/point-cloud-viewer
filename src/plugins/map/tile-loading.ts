import type { MapApi, MapTile, MapTileCover, MapViewport } from "../../plugin-api";
import type { Coverage } from "./model";

export const MAX_PARALLEL_REQUESTS = 8;
export const RETRY_AFTER_MS = 10_000;

const MAX_REMEMBERED_MISSING = 5000;

export interface TileLoading {
  readonly map: MapApi;
  readonly fetchTile: (tile: MapTile) => Promise<ImageBitmap | null>;
  readonly mayRequest: () => boolean;
  readonly now: () => number;
  readonly onCoverage: (coverage: Coverage) => void;
  readonly onRequestEnd: (error: string | null) => void;
  readonly loading: Set<string>;
  readonly missing: Set<string>;
  shownView: string;
  findingTiles: boolean;
  wanted: readonly MapTile[];
  retryAt: number;
  stopped: boolean;
}

export type TileLoadingInput = Pick<TileLoading, "map" | "fetchTile" | "mayRequest" | "now" | "onCoverage" | "onRequestEnd">;

export function createTileLoading(input: TileLoadingInput): TileLoading {
  return { ...input, loading: new Set(), missing: new Set(), shownView: "", findingTiles: false, wanted: [], retryAt: 0, stopped: false };
}

function keyOf(tile: MapTile): string {
  return `${tile.zoom}/${tile.x}/${tile.y}`;
}

function coverageOf(viewport: MapViewport, cover: MapTileCover): Coverage {
  if (viewport.epsg === null) return "noCrs";
  return cover.supported ? "ok" : "unsupportedCrs";
}

export async function followView(loading: TileLoading): Promise<void> {
  const viewport = loading.map.viewport();
  if (!viewport || loading.findingTiles || loading.stopped) return;
  const view = JSON.stringify(viewport);
  if (view !== loading.shownView) {
    loading.findingTiles = true;
    try {
      const cover = await loading.map.tilesCovering(viewport);
      if (loading.stopped) return;
      loading.shownView = view;
      loading.wanted = cover.tiles;
      loading.map.showTiles(cover.tiles);
      loading.onCoverage(coverageOf(viewport, cover));
    } finally {
      loading.findingTiles = false;
    }
  }
  requestMissingTiles(loading);
}

export function retryNow(loading: TileLoading): void {
  loading.retryAt = 0;
  requestMissingTiles(loading);
}

function requestMissingTiles(loading: TileLoading): void {
  if (loading.stopped || !loading.mayRequest() || loading.now() < loading.retryAt) return;
  for (const tile of loading.wanted) {
    if (loading.loading.size >= MAX_PARALLEL_REQUESTS) return;
    const key = keyOf(tile);
    if (loading.loading.has(key) || loading.missing.has(key) || loading.map.hasImage(tile)) continue;
    void requestTile(loading, tile, key);
  }
}

async function requestTile(loading: TileLoading, tile: MapTile, key: string): Promise<void> {
  loading.loading.add(key);
  try {
    const image = await loading.fetchTile(tile);
    if (image) {
      if (!loading.stopped && loading.mayRequest()) loading.map.addImage(tile, image);
      image.close();
    } else {
      if (loading.missing.size >= MAX_REMEMBERED_MISSING) loading.missing.clear();
      loading.missing.add(key);
    }
    if (!loading.stopped) loading.onRequestEnd(null);
  } catch (error) {
    loading.retryAt = loading.now() + RETRY_AFTER_MS;
    if (!loading.stopped) loading.onRequestEnd(error instanceof Error ? error.message : String(error));
  } finally {
    loading.loading.delete(key);
  }
  requestMissingTiles(loading);
}
