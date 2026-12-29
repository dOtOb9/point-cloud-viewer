import type { MapApi, MapTile, MapTileCover, MapViewport } from "../../plugin-api";
import type { Coverage } from "./model";

export const MAX_PARALLEL_REQUESTS = 8;
export const RETRY_AFTER_MS = 10_000;

const MAX_REMEMBERED_MISSING = 5000;

export interface TileLoading {
  readonly map: MapApi;
  readonly fetchTile: (tile: MapTile) => Promise<ImageBitmap | null>;
  readonly isRequestAllowed: () => boolean;
  readonly now: () => number;
  readonly onCoverage: (coverage: Coverage) => void;
  readonly onRequestEnd: (error: string | null) => void;
  readonly requesting: Set<string>;
  readonly missing: Set<string>;
  shownView: string;
  shownEpsg: number | null;
  findingTiles: boolean;
  wanted: readonly MapTile[];
  retryAt: number;
  stopped: boolean;
}

export type TileLoadingInput = Pick<TileLoading, "map" | "fetchTile" | "isRequestAllowed" | "now" | "onCoverage" | "onRequestEnd">;

export function createTileLoading(input: TileLoadingInput): TileLoading {
  return { ...input, requesting: new Set(), missing: new Set(), shownView: "", shownEpsg: null, findingTiles: false, wanted: [], retryAt: 0, stopped: false };
}

function keyOf(tile: MapTile): string {
  return `${tile.zoom}/${tile.x}/${tile.y}`;
}

function withoutDuplicates(tiles: readonly MapTile[]): MapTile[] {
  return [...new Map(tiles.map((tile) => [keyOf(tile), tile])).values()];
}

function coverageOf(epsg: number | null, cover: MapTileCover): Coverage {
  if (epsg === null) return "noCrs";
  return cover.supported ? "ok" : "unsupportedCrs";
}

function viewKeyOf(viewports: readonly MapViewport[]): string {
  return JSON.stringify(viewports);
}

export async function followView(loading: TileLoading): Promise<void> {
  const viewports = loading.map.viewports();
  if (viewports.length === 0 || loading.findingTiles || loading.stopped) return;
  if (viewKeyOf(viewports) !== loading.shownView) await findWantedTiles(loading, viewports);
  requestMissingTiles(loading);
}

async function findWantedTiles(loading: TileLoading, viewports: readonly MapViewport[]): Promise<void> {
  loading.findingTiles = true;
  loading.shownView = viewKeyOf(viewports);
  try {
    const covers = await Promise.all(viewports.map((viewport) => loading.map.tilesCovering(viewport)));
    if (!loading.stopped) showWantedTiles(loading, viewports[0].epsg, covers);
  } catch (error) {
    loading.shownView = "";
    throw error;
  } finally {
    loading.findingTiles = false;
  }
}

function showWantedTiles(loading: TileLoading, epsg: number | null, covers: readonly MapTileCover[]): void {
  if (epsg !== loading.shownEpsg) loading.map.clearTiles();
  loading.shownEpsg = epsg;
  loading.wanted = withoutDuplicates(covers.flatMap((cover) => cover.tiles));
  loading.map.showTiles(loading.wanted);
  loading.onCoverage(coverageOf(epsg, covers[0]));
}

export function hideTiles(loading: TileLoading): void {
  loading.shownView = "";
  loading.map.clearTiles();
}

export function retryNow(loading: TileLoading): void {
  loading.retryAt = 0;
  requestMissingTiles(loading);
}

function requestMissingTiles(loading: TileLoading): void {
  if (loading.stopped || !loading.isRequestAllowed() || loading.now() < loading.retryAt) return;
  for (const tile of loading.wanted) {
    if (loading.requesting.size >= MAX_PARALLEL_REQUESTS) return;
    const key = keyOf(tile);
    if (loading.requesting.has(key) || loading.missing.has(key) || loading.map.hasImage(tile)) continue;
    void requestTile(loading, tile, key);
  }
}

async function requestTile(loading: TileLoading, tile: MapTile, key: string): Promise<void> {
  loading.requesting.add(key);
  const epsg = loading.shownEpsg;
  try {
    const image = await loading.fetchTile(tile);
    if (image) {
      if (!loading.stopped && loading.isRequestAllowed() && epsg === loading.shownEpsg) loading.map.addImage(tile, image);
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
    loading.requesting.delete(key);
  }
  requestMissingTiles(loading);
}
