export const MAX_MAP_TILE_IMAGES = 256;

export interface MapTileQuad {
  key: string;
  zoom: number;
  corners: readonly number[];
}

export interface MapArea {
  centerX: number;
  centerY: number;
  halfWidth: number;
  halfHeight: number;
}

export const VERTICES_PER_TILE = 6;
export const FLOATS_PER_VERTEX = 4;

const CORNER_UV: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const TRIANGLE_CORNERS = [0, 1, 2, 0, 2, 3];

export function tileVertices(corners: readonly number[], area: MapArea): number[] {
  return TRIANGLE_CORNERS.flatMap((corner) => [
    (corners[corner * 2] - area.centerX) / area.halfWidth,
    (corners[corner * 2 + 1] - area.centerY) / area.halfHeight,
    ...CORNER_UV[corner],
  ]);
}

export function inDrawOrder<T extends MapTileQuad>(stored: readonly T[], current: ReadonlySet<string>): T[] {
  const others = stored.filter((tile) => !current.has(tile.key)).sort((a, b) => a.zoom - b.zoom);
  return [...others, ...stored.filter((tile) => current.has(tile.key))];
}

export function keysToDrop(storedOldestFirst: readonly string[], current: ReadonlySet<string>, limit: number): string[] {
  const excess = storedOldestFirst.length - limit;
  return excess <= 0 ? [] : storedOldestFirst.filter((key) => !current.has(key)).slice(0, excess);
}
