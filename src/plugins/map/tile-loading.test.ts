import { describe, expect, it, vi } from "vitest";
import type { MapApi, MapTile, MapTileCover, MapViewport } from "../../plugin-api";
import { createTileLoading, followView, hideTiles, MAX_PARALLEL_REQUESTS, RETRY_AFTER_MS, retryNow } from "./tile-loading";

const VIEW: MapViewport = { epsg: 6677, minX: 0, minY: 0, maxX: 100, maxY: 100, unitsPerPixel: 1 };

function tiles(count: number, y = 0): MapTile[] {
  return Array.from({ length: count }, (_, x) => ({ zoom: 18, x, y, corners: [] }));
}

function fakeMap(cover: MapTileCover) {
  const images = new Set<string>();
  const state = { views: [VIEW] as readonly MapViewport[], cover };
  const key = (tile: MapTile) => `${tile.x}/${tile.y}`;
  const map: MapApi = {
    isOpen: () => true,
    subscribe: () => () => {},
    open: () => {},
    close: () => {},
    viewports: () => state.views,
    tilesCovering: vi.fn(async () => state.cover),
    showTiles: vi.fn(),
    hasImage: (tile) => images.has(key(tile)),
    addImage: (tile) => void images.add(key(tile)),
    clearTiles: () => images.clear(),
  };
  return { map, state, images };
}

function setUp({ count = 3, supported = true, allowed = true } = {}) {
  const fake = fakeMap({ supported, tiles: tiles(count) });
  const time = { now: 0 };
  const permission = { allowed };
  const close = vi.fn();
  const fetchTile = vi.fn<(tile: MapTile) => Promise<ImageBitmap | null>>(async () => ({ close }) as unknown as ImageBitmap);
  const onCoverage = vi.fn();
  const onRequestEnd = vi.fn();
  const loading = createTileLoading({ map: fake.map, fetchTile, isRequestAllowed: () => permission.allowed, now: () => time.now, onCoverage, onRequestEnd });
  return { ...fake, loading, time, permission, fetchTile, onCoverage, onRequestEnd, close };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("loading the background map", () => {
  it("sends no request before the permission, and loads once it is given", async () => {
    const { loading, permission, fetchTile, images, onCoverage } = setUp({ allowed: false });
    await followView(loading);
    await settle();
    expect(onCoverage).toHaveBeenCalledWith("ok");
    expect(fetchTile).not.toHaveBeenCalled();
    permission.allowed = true;
    retryNow(loading);
    await settle();
    expect(images.size).toBe(3);
  });

  it("asks for the tiles again only when the view changed", async () => {
    const { loading, map, state } = setUp();
    await followView(loading);
    await followView(loading);
    expect(map.tilesCovering).toHaveBeenCalledTimes(1);
    state.views = [{ ...VIEW, minX: 5 }];
    await followView(loading);
    expect(map.tilesCovering).toHaveBeenCalledTimes(2);
  });

  it("asks for every area in 3D, and shows a tile that two areas share once", async () => {
    const { loading, map, state } = setUp({ count: 3 });
    state.views = [VIEW, { ...VIEW, unitsPerPixel: 0.1 }];
    await followView(loading);
    expect(map.tilesCovering).toHaveBeenCalledTimes(2);
    expect(vi.mocked(map.showTiles).mock.calls[0][0]).toHaveLength(3);
  });

  it("throws the pictures away when the coordinate system changes, because their corners are no longer right", async () => {
    const { loading, state, images, permission } = setUp();
    await followView(loading);
    await settle();
    expect(images.size).toBe(3);
    permission.allowed = false;
    state.views = [{ ...VIEW, epsg: 6678 }];
    await followView(loading);
    expect(images.size).toBe(0);
  });

  it("shows the same view again after the map was hidden", async () => {
    const { loading, images } = setUp();
    await followView(loading);
    await settle();
    hideTiles(loading);
    expect(images.size).toBe(0);
    await followView(loading);
    await settle();
    expect(images.size).toBe(3);
  });

  it("never has more than the allowed number of requests at once, and still loads all", async () => {
    const { loading, fetchTile, images } = setUp({ count: 40 });
    let running = 0;
    let most = 0;
    fetchTile.mockImplementation(async () => {
      running += 1;
      most = Math.max(most, running);
      await settle();
      running -= 1;
      return { close: () => {} } as unknown as ImageBitmap;
    });
    await followView(loading);
    await vi.waitFor(() => expect(images.size).toBe(40));
    expect(most).toBe(MAX_PARALLEL_REQUESTS);
  });

  it("does not ask again for a tile that does not exist", async () => {
    const { loading, fetchTile, onRequestEnd } = setUp({ count: 1 });
    fetchTile.mockResolvedValue(null);
    await followView(loading);
    await settle();
    await followView(loading);
    await settle();
    expect(fetchTile).toHaveBeenCalledTimes(1);
    expect(onRequestEnd).toHaveBeenLastCalledWith(null);
  });

  it("waits after a failure, tells the reason, and tries again later or when asked", async () => {
    const { loading, fetchTile, onRequestEnd, time, images } = setUp({ count: 1 });
    fetchTile.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    await followView(loading);
    await settle();
    expect(onRequestEnd).toHaveBeenLastCalledWith("offline");
    await followView(loading);
    expect(fetchTile).toHaveBeenCalledTimes(1);
    retryNow(loading);
    await settle();
    expect(fetchTile).toHaveBeenCalledTimes(2);
    time.now = RETRY_AFTER_MS + 1;
    await followView(loading);
    await settle();
    expect(images.size).toBe(1);
  });

  it("throws away a picture that arrives after the map was closed or hidden", async () => {
    for (const end of ["closed", "hidden"] as const) {
      const { loading, permission, fetchTile, images, close } = setUp({ count: 1 });
      let arrive: (image: ImageBitmap) => void = () => {};
      fetchTile.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
      await followView(loading);
      if (end === "closed") loading.stopped = true;
      else permission.allowed = false;
      arrive({ close } as unknown as ImageBitmap);
      await settle();
      expect(images.size).toBe(0);
      expect(close).toHaveBeenCalledTimes(1);
    }
  });

  it("asks for the tiles of the same view again after finding them failed", async () => {
    const { loading, map, images, onCoverage } = setUp();
    vi.mocked(map.tilesCovering).mockRejectedValueOnce(new Error("worker failed"));
    await expect(followView(loading)).rejects.toThrow("worker failed");
    await followView(loading);
    await settle();
    expect(onCoverage).toHaveBeenCalledWith("ok");
    expect(images.size).toBe(3);
  });

  it("tells why there is no map: no coordinate system, or one it does not know", async () => {
    const unsupported = setUp({ supported: false, count: 0 });
    await followView(unsupported.loading);
    expect(unsupported.onCoverage).toHaveBeenLastCalledWith("unsupportedCrs");
    unsupported.state.views = [{ ...VIEW, epsg: null }];
    await followView(unsupported.loading);
    expect(unsupported.onCoverage).toHaveBeenLastCalledWith("noCrs");
  });
});
