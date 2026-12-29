import { vi } from "vitest";
import type { PlaceBeforeMapView } from "../renderer/point-cloud-renderer";
import type { ShownMapArea } from "../renderer/map-ground";

export const FAKE_PLACE_BEFORE_MAP: PlaceBeforeMapView = { target: [1, 2, 3], distance: 40, focusedLayerId: "layer-1" };

export function fakeViewRenderer() {
  return {
    setViewPreset: vi.fn(() => true),
    fitAll: vi.fn(() => true),
    setProjectionMode: vi.fn(),
    enterMapView: vi.fn(() => FAKE_PLACE_BEFORE_MAP),
    leaveMapView: vi.fn(),
    shownMapAreas: vi.fn((): ShownMapArea[] => []),
    setMapTiles: vi.fn(),
    hasMapTileImage: vi.fn(() => false),
    addMapTileImage: vi.fn(),
    clearMapTiles: vi.fn(),
  };
}
