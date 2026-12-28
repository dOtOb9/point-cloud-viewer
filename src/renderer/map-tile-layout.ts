import { areaOfCorners, overlaps, type MapPlane } from "./map-ground";
import { transformPoint, type Mat4 } from "./mat4";

export const MAX_MAP_TILE_IMAGES = 256;

export interface MapTileQuad {
  key: string;
  zoom: number;
  corners: readonly number[];
}

export const VERTICES_PER_TILE = 6;
export const FLOATS_PER_VERTEX = 6;

const DEPTH_NEVER_CLIPPED = 0.5;

const CORNER_UV: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const TRIANGLE_CORNERS = [0, 1, 2, 0, 2, 3];

export function tileVertices(corners: readonly number[], height: number, viewProj: Mat4): number[] {
  return TRIANGLE_CORNERS.flatMap((corner) => {
    const [x, y, , w] = transformPoint(viewProj, [corners[corner * 2], corners[corner * 2 + 1], height]);
    return [x, y, w * DEPTH_NEVER_CLIPPED, w, ...CORNER_UV[corner]];
  });
}

export function tilesToDraw<T extends MapTileQuad>(stored: readonly T[], current: ReadonlySet<string>, within: MapPlane["within"]): T[] {
  const byZoom = (a: T, b: T) => a.zoom - b.zoom;
  const others = stored.filter((tile) => !current.has(tile.key) && (within === null || overlaps(areaOfCorners(tile.corners), within)));
  const wanted = stored.filter((tile) => current.has(tile.key));
  return [...others.sort(byZoom), ...wanted.sort(byZoom)];
}

export function keysToDrop(storedOldestFirst: readonly string[], current: ReadonlySet<string>, limit: number): string[] {
  const excess = storedOldestFirst.length - limit;
  return excess <= 0 ? [] : storedOldestFirst.filter((key) => !current.has(key)).slice(0, excess);
}

export function mipLevelCount(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(width, height, 1))) + 1;
}
