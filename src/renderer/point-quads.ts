import type { PointRun } from "./draw-options";

export const CORNERS_PER_POINT = 4;
export const INDICES_PER_POINT = 6;
export const POINTS_PER_BLOCK = 65536 / CORNERS_PER_POINT;

export interface PointBlock {
  indexCount: number;
  baseVertex: number;
}

export function buildPointQuadIndices(): Uint16Array<ArrayBuffer> {
  const indices = new Uint16Array(POINTS_PER_BLOCK * INDICES_PER_POINT);
  for (let point = 0; point < POINTS_PER_BLOCK; point++) {
    const c = point * CORNERS_PER_POINT;
    indices.set([c, c + 1, c + 3, c, c + 3, c + 2], point * INDICES_PER_POINT);
  }
  return indices;
}

export function pointBlocksOf({ firstPoint, pointCount }: PointRun): PointBlock[] {
  const blocks: PointBlock[] = [];
  for (let done = 0; done < pointCount; done += POINTS_PER_BLOCK) {
    const points = Math.min(POINTS_PER_BLOCK, pointCount - done);
    blocks.push({ indexCount: points * INDICES_PER_POINT, baseVertex: (firstPoint + done) * CORNERS_PER_POINT });
  }
  return blocks;
}
