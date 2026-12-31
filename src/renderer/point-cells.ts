import { NODE_POINT_STRIDE } from "../datasource/api/node-format";

export const CELLS_PER_AXIS = 3;
export const RANK_LEVELS = 256;

const WORDS_PER_POINT = NODE_POINT_STRIDE / 4;
const RANK_WORD = 4;
const RANK_SHIFT = 24;
const MAX_AREA_SQUARES_PER_AXIS = 32;
const POINTS_PER_AREA_SQUARE = 4;
const SMALLEST_CELL_SIZE = 1e-6;
const GOLDEN_RATIO_FRACTION = 0.6180339887498949;

type Vec3 = [number, number, number];

export interface PointCell {
  firstPoint: number;
  pointCount: number;
  boundsMin: Vec3;
  boundsMax: Vec3;
}

export interface PointsInCells {
  words: Uint32Array<ArrayBuffer>;
  cells: PointCell[];
  occupiedArea: number;
}

export function arrangePointsInCells(pointsBytes: Uint8Array, origin: readonly [number, number, number]): PointsInCells {
  const wordCount = pointsBytes.byteLength / 4;
  const sourceWords = new Uint32Array(pointsBytes.buffer, pointsBytes.byteOffset, wordCount);
  const positions = new Float32Array(pointsBytes.buffer, pointsBytes.byteOffset, wordCount);
  const pointCount = wordCount / WORDS_PER_POINT;
  const grid = gridAround(positions, pointCount);
  const cellOfPoint = cellIndices(positions, pointCount, grid);
  const { firstOfCell, pointsByCell } = groupPointsByCell(cellOfPoint);

  const words = new Uint32Array(wordCount);
  const cells: PointCell[] = [];
  for (let cell = 0; cell < firstOfCell.length - 1; cell++) {
    const firstPoint = firstOfCell[cell];
    const count = firstOfCell[cell + 1] - firstPoint;
    if (count === 0) continue;
    const members = pointsByCell.subarray(firstPoint, firstPoint + count);
    copyEvenlySpread(sourceWords, members, words, firstPoint);
    cells.push({ firstPoint, pointCount: count, ...worldBoundsOfCell(cell, grid, origin) });
  }
  return { words, cells, occupiedArea: occupiedArea(positions, pointCount, grid) };
}

interface CellGrid {
  min: Vec3;
  cellSize: number;
}

function gridAround(positions: Float32Array, pointCount: number): CellGrid {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let at = 0; at < pointCount * WORDS_PER_POINT; at += WORDS_PER_POINT) {
    const x = positions[at];
    const y = positions[at + 1];
    const z = positions[at + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const largestExtent = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  return { min: [minX, minY, minZ], cellSize: Math.max(largestExtent / CELLS_PER_AXIS, SMALLEST_CELL_SIZE) };
}

function occupiedArea(positions: Float32Array, pointCount: number, { min, cellSize }: CellGrid): number {
  const squaresPerAxis = Math.min(MAX_AREA_SQUARES_PER_AXIS, Math.max(1, Math.floor(Math.sqrt(pointCount / POINTS_PER_AREA_SQUARE))));
  const squareSize = (cellSize * CELLS_PER_AXIS) / squaresPerAxis;
  const lastSquare = squaresPerAxis - 1;
  const [minX, minY, minZ] = min;
  const seenAlongZ = new Uint8Array(squaresPerAxis ** 2);
  const seenAlongY = new Uint8Array(squaresPerAxis ** 2);
  const seenAlongX = new Uint8Array(squaresPerAxis ** 2);
  for (let at = 0; at < pointCount * WORDS_PER_POINT; at += WORDS_PER_POINT) {
    const x = Math.min(lastSquare, Math.floor((positions[at] - minX) / squareSize));
    const y = Math.min(lastSquare, Math.floor((positions[at + 1] - minY) / squareSize));
    const z = Math.min(lastSquare, Math.floor((positions[at + 2] - minZ) / squareSize));
    seenAlongZ[y * squaresPerAxis + x] = 1;
    seenAlongY[z * squaresPerAxis + x] = 1;
    seenAlongX[z * squaresPerAxis + y] = 1;
  }
  return Math.max(countSeen(seenAlongZ), countSeen(seenAlongY), countSeen(seenAlongX)) * squareSize ** 2;
}

function countSeen(seen: Uint8Array): number {
  return seen.reduce((count, isSeen) => count + isSeen, 0);
}

function cellIndices(positions: Float32Array, pointCount: number, { min, cellSize }: CellGrid): Uint8Array {
  const [minX, minY, minZ] = min;
  const cellOfPoint = new Uint8Array(pointCount);
  for (let point = 0, at = 0; point < pointCount; point++, at += WORDS_PER_POINT) {
    const x = Math.min(CELLS_PER_AXIS - 1, Math.floor((positions[at] - minX) / cellSize));
    const y = Math.min(CELLS_PER_AXIS - 1, Math.floor((positions[at + 1] - minY) / cellSize));
    const z = Math.min(CELLS_PER_AXIS - 1, Math.floor((positions[at + 2] - minZ) / cellSize));
    cellOfPoint[point] = (z * CELLS_PER_AXIS + y) * CELLS_PER_AXIS + x;
  }
  return cellOfPoint;
}

function worldBoundsOfCell(cell: number, { min, cellSize }: CellGrid, origin: readonly [number, number, number]): { boundsMin: Vec3; boundsMax: Vec3 } {
  const x = cell % CELLS_PER_AXIS;
  const y = Math.floor(cell / CELLS_PER_AXIS) % CELLS_PER_AXIS;
  const z = Math.floor(cell / CELLS_PER_AXIS ** 2);
  const boundsMin: Vec3 = [origin[0] + min[0] + x * cellSize, origin[1] + min[1] + y * cellSize, origin[2] + min[2] + z * cellSize];
  return { boundsMin, boundsMax: [boundsMin[0] + cellSize, boundsMin[1] + cellSize, boundsMin[2] + cellSize] };
}

function groupPointsByCell(cellOfPoint: Uint8Array): { firstOfCell: Uint32Array; pointsByCell: Uint32Array } {
  const firstOfCell = new Uint32Array(CELLS_PER_AXIS ** 3 + 1);
  for (const cell of cellOfPoint) firstOfCell[cell + 1]++;
  for (let cell = 1; cell < firstOfCell.length; cell++) firstOfCell[cell] += firstOfCell[cell - 1];
  const nextOfCell = firstOfCell.slice();
  const pointsByCell = new Uint32Array(cellOfPoint.length);
  for (let point = 0; point < cellOfPoint.length; point++) pointsByCell[nextOfCell[cellOfPoint[point]]++] = point;
  return { firstOfCell, pointsByCell };
}

function copyEvenlySpread(sourceWords: Uint32Array, members: Uint32Array, target: Uint32Array, firstPoint: number): void {
  const step = evenlySpreadStep(members.length);
  let member = 0;
  for (let position = 0; position < members.length; position++) {
    const from = members[member] * WORDS_PER_POINT;
    const to = (firstPoint + position) * WORDS_PER_POINT;
    for (let word = 0; word < WORDS_PER_POINT; word++) target[to + word] = sourceWords[from + word];
    target[to + RANK_WORD] |= rankOf(position, members.length) << RANK_SHIFT;
    member = (member + step) % members.length;
  }
}

function evenlySpreadStep(count: number): number {
  let step = Math.max(1, Math.round(count * GOLDEN_RATIO_FRACTION));
  while (greatestCommonDivisor(count, step) !== 1) step++;
  return step;
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

function rankOf(position: number, count: number): number {
  return Math.floor(((position + 0.5) * RANK_LEVELS) / count);
}

export function pointsShownAtShare(count: number, share: number): number {
  const shownLevels = Math.floor(Math.min(1, Math.max(0, share)) * RANK_LEVELS);
  return Math.max(0, Math.ceil((count * shownLevels) / RANK_LEVELS - 0.5));
}
