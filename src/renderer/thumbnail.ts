import { transformPoint, type Mat4 } from "./mat4";

type Point3 = readonly [number, number, number];

export interface Square {
  x: number;
  y: number;
  side: number;
}

export interface Box {
  boundsMin: Point3;
  boundsMax: Point3;
}

const THUMBNAIL_MIME = "image/jpeg";
const THUMBNAIL_QUALITY = 0.8;
const MARGIN_AROUND_CLOUD = 1.1;
const MIN_SIDE_PX = 64;

export function centredSquare(width: number, height: number): Square {
  const side = Math.min(width, height);
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}

function cornersOf({ boundsMin, boundsMax }: Box): Point3[] {
  return [boundsMin[0], boundsMax[0]].flatMap((x) =>
    [boundsMin[1], boundsMax[1]].flatMap((y) => [boundsMin[2], boundsMax[2]].map((z): Point3 => [x, y, z])),
  );
}

export function squareAroundCloud(viewProj: Mat4, cloud: Box, width: number, height: number): Square {
  const corners = cornersOf(cloud).map((corner) => transformPoint(viewProj, corner));
  if (corners.some(([, , , w]) => w <= 0)) return centredSquare(width, height);
  const xs = corners.map(([x, , , w]) => clamp(((x / w + 1) / 2) * width, 0, width));
  const ys = corners.map(([, y, , w]) => clamp(((1 - y / w) / 2) * height, 0, height));
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const wanted = Math.max(right - left, bottom - top, MIN_SIDE_PX) * MARGIN_AROUND_CLOUD;
  const side = Math.min(wanted, width, height);
  return {
    x: clamp((left + right - side) / 2, 0, width - side),
    y: clamp((top + bottom - side) / 2, 0, height - side),
    side,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function canvasThumbnail(source: HTMLCanvasElement, part: Square, sizePx: number): string | null {
  const small = document.createElement("canvas");
  small.width = sizePx;
  small.height = sizePx;
  const context = small.getContext("2d");
  if (!context) return null;
  context.drawImage(source, part.x, part.y, part.side, part.side, 0, 0, sizePx, sizePx);
  return small.toDataURL(THUMBNAIL_MIME, THUMBNAIL_QUALITY);
}
