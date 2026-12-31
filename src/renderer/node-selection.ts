import type { HierarchyNodeInfo } from "../datasource/api/DataSource";
import type { Mat4 } from "./mat4";
import { aabbIntersectsFrustum, type Plane } from "./frustum";
import type { NodePortion, PointRun } from "./draw-options";
import type { PointCell } from "./point-cells";
import { densityWithinBudget, pixelsPerUnitAtUnitDepth, shownPointsOf, type PointGroup } from "./point-density";
import { centerPriorityWeight, DEFAULT_MIN_CENTER_PRIORITY_WEIGHT } from "./center-priority";
import type { CachedNode } from "./node-cache";

export const MIN_NODE_SPACING_PIXELS = 0.5;

export function parentKey(key: string): string | null {
  const parts = key.split("-");
  if (parts.length !== 4) return null;
  const [d, x, y, z] = parts.map(Number);
  if (![d, x, y, z].every(Number.isInteger) || d <= 0) return null;
  return `${d - 1}-${x >> 1}-${y >> 1}-${z >> 1}`;
}

interface HierarchyTree {
  roots: number[];
  children: number[][];
}

export interface LayerHierarchyNode extends HierarchyNodeInfo {
  positionKey?: string;
}

function positionKeyOf(node: LayerHierarchyNode): string {
  return node.positionKey ?? node.key;
}

const treeCache = new WeakMap<readonly LayerHierarchyNode[], HierarchyTree>();

function treeOf(hierarchy: readonly LayerHierarchyNode[]): HierarchyTree {
  let tree = treeCache.get(hierarchy);
  if (tree) return tree;

  const indexByKey = new Map<string, number>();
  hierarchy.forEach((n, i) => indexByKey.set(positionKeyOf(n), i));

  const roots: number[] = [];
  const children: number[][] = hierarchy.map(() => []);
  hierarchy.forEach((n, i) => {
    let ancestor = parentKey(positionKeyOf(n));
    while (ancestor !== null) {
      const p = indexByKey.get(ancestor);
      if (p !== undefined) {
        children[p].push(i);
        return;
      }
      ancestor = parentKey(ancestor);
    }
    roots.push(i);
  });
  tree = { roots, children };
  treeCache.set(hierarchy, tree);
  return tree;
}

export interface NodeSelectionCache {
  get(key: string): CachedNode | undefined;
  peek(key: string): CachedNode | undefined;
}

export interface WantedNode {
  key: string;
  priority: number;
}

export interface SelectionLayer {
  keyPrefix: string;
  hierarchy: readonly LayerHierarchyNode[];
}

export interface NodeSelectionResult {
  toDraw: CachedNode[];
  wanted: WantedNode[];
  portions: ReadonlyMap<string, NodePortion>;
}

export function selectNodesForFrame(
  hierarchy: readonly LayerHierarchyNode[],
  planes: Plane[],
  viewProj: Mat4,
  canvasWidth: number,
  canvasHeight: number,
  pointBudget: number,
  loadBudget: number,
  cache: NodeSelectionCache,
  centerPriorityStrength: number = 0,
  minCenterPriorityWeight: number = DEFAULT_MIN_CENTER_PRIORITY_WEIGHT,
  minSpacingPixels: number = MIN_NODE_SPACING_PIXELS,
): NodeSelectionResult {
  return selectNodesForLayers(
    [{ keyPrefix: "", hierarchy }],
    planes,
    viewProj,
    canvasWidth,
    canvasHeight,
    pointBudget,
    loadBudget,
    cache,
    centerPriorityStrength,
    minCenterPriorityWeight,
    minSpacingPixels,
  );
}

export function selectNodesForLayers(
  layers: readonly SelectionLayer[],
  planes: Plane[],
  viewProj: Mat4,
  canvasWidth: number,
  canvasHeight: number,
  pointBudget: number,
  loadBudget: number,
  cache: NodeSelectionCache,
  centerPriorityStrength: number = 0,
  minCenterPriorityWeight: number = DEFAULT_MIN_CENTER_PRIORITY_WEIGHT,
  minSpacingPixels: number = MIN_NODE_SPACING_PIXELS,
): NodeSelectionResult {
  const highestDensity = (pixelsPerUnitAtUnitDepth(viewProj, canvasHeight) / minSpacingPixels) ** 2;
  const candidates = candidatesInView(layers, planes, viewProj, highestDensity, cache);
  const { loadable, densityLimit } = candidatesWithinLoadBudget(candidates, loadBudget, highestDensity);

  const loaded: { node: CachedNode; candidate: Candidate; cells: CellInView[] }[] = [];
  const missing: Candidate[] = [];
  for (const candidate of loadable) {
    const node = cache.get(candidate.key);
    if (node) loaded.push({ node, candidate, cells: cellsInView(node.cells, candidate, planes, viewProj) });
    else missing.push(candidate);
  }
  const groups: PointGroup[] = [...loaded.flatMap(({ cells }) => cells), ...missing];
  const { affordable: density, tooDense } = densityWithinBudget(groups, densityLimit, pointBudget);

  const toDraw: CachedNode[] = [];
  const portions = new Map<string, NodePortion>();
  for (const { node, candidate, cells } of loaded) {
    const portion = portionOf(cells, candidate, density);
    if (portion.drawnPoints === 0) continue;
    toDraw.push(node);
    portions.set(node.key, portion);
  }

  const wanted = missing
    .filter((candidate) => candidate.startsAtDensity < tooDense)
    .map(({ key, boundsMin, boundsMax, startsAtDensity }) => {
      const centerWeight = centerPriorityWeight(viewProj, boundsMin, boundsMax, canvasWidth, canvasHeight, centerPriorityStrength, minCenterPriorityWeight);
      return { key, priority: centerWeight / Math.sqrt(startsAtDensity + highestDensity * ROOT_DENSITY_FRACTION) };
    });
  return { toDraw, wanted, portions };
}

const ROOT_DENSITY_FRACTION = 1e-12;
const NEAREST_DEPTH_FLOOR = 1e-3;
const SMALLEST_OCCUPIED_FRACTION = 1 / 4;

interface DensityPerArea {
  ancestorsPerArea: number;
  ownPerArea: number;
}

interface Candidate extends PointGroup, DensityPerArea {
  key: string;
  boundsMin: readonly [number, number, number];
  boundsMax: readonly [number, number, number];
  startsAtDensity: number;
  nearestDepth: number;
}

interface CellInView extends PointGroup {
  firstPoint: number;
}

function candidatesInView(
  layers: readonly SelectionLayer[],
  planes: Plane[],
  viewProj: Mat4,
  highestDensity: number,
  cache: NodeSelectionCache,
): Candidate[] {
  const candidates: Candidate[] = [];
  const visit = (layer: SelectionLayer, tree: HierarchyTree, index: number, ancestorsPerArea: number): void => {
    const { key, pointCount, boundsMin, boundsMax } = layer.hierarchy[index];
    if (!aabbIntersectsFrustum(planes, boundsMin, boundsMax)) return;
    const nearestDepth = nearestDepthOfBox(viewProj, boundsMin, boundsMax);
    const startsAtDensity = ancestorsPerArea * nearestDepth ** 2;
    if (startsAtDensity >= highestDensity) return;
    const ownPerArea = pointCount / areaCoveredByPoints(cache.peek(layer.keyPrefix + key), largestFaceArea(boundsMin, boundsMax));
    if (pointCount > 0) {
      const group = pointGroupOf(pointCount, { ancestorsPerArea, ownPerArea }, nearestDepth);
      candidates.push({ key: layer.keyPrefix + key, boundsMin, boundsMax, startsAtDensity, nearestDepth, ancestorsPerArea, ownPerArea, ...group });
    }
    for (const child of tree.children[index]) visit(layer, tree, child, ancestorsPerArea + ownPerArea);
  };
  for (const layer of layers) {
    const tree = treeOf(layer.hierarchy);
    for (const root of tree.roots) visit(layer, tree, root, 0);
  }
  return candidates.sort((a, b) => a.startsAtDensity - b.startsAtDensity || a.nearestDepth - b.nearestDepth);
}

function pointGroupOf(pointCount: number, { ancestorsPerArea, ownPerArea }: DensityPerArea, nearestDepth: number): PointGroup {
  return {
    pointCount,
    sharePerDensity: 1 / (ownPerArea * nearestDepth ** 2),
    shareCoveredByAncestors: ancestorsPerArea / ownPerArea,
  };
}

function candidatesWithinLoadBudget(
  coarsestFirst: readonly Candidate[],
  loadBudget: number,
  highestDensity: number,
): { loadable: Candidate[]; densityLimit: number } {
  const loadable: Candidate[] = [];
  let loadedPoints = 0;
  for (const candidate of coarsestFirst) {
    const fits = loadedPoints + candidate.pointCount <= loadBudget;
    if (!fits && candidate.startsAtDensity > 0) return { loadable, densityLimit: candidate.startsAtDensity };
    if (!fits) continue;
    loadedPoints += candidate.pointCount;
    loadable.push(candidate);
  }
  return { loadable, densityLimit: highestDensity };
}

function cellsInView(cells: readonly PointCell[], density: DensityPerArea, planes: Plane[], viewProj: Mat4): CellInView[] {
  const inView: CellInView[] = [];
  for (const { firstPoint, pointCount, boundsMin, boundsMax } of cells) {
    if (!aabbIntersectsFrustum(planes, boundsMin, boundsMax)) continue;
    inView.push({ firstPoint, ...pointGroupOf(pointCount, density, nearestDepthOfBox(viewProj, boundsMin, boundsMax)) });
  }
  return inView;
}

function portionOf(cells: readonly CellInView[], { ancestorsPerArea, ownPerArea }: DensityPerArea, density: number): NodePortion {
  const runs: PointRun[] = [];
  let drawnPoints = 0;
  for (const cell of cells) {
    const pointCount = shownPointsOf(cell, density);
    if (pointCount === 0) continue;
    drawnPoints += pointCount;
    const previous = runs[runs.length - 1];
    if (previous && previous.firstPoint + previous.pointCount === cell.firstPoint) previous.pointCount += pointCount;
    else runs.push({ firstPoint: cell.firstPoint, pointCount });
  }
  return { drawnPoints, runs, shareAtUnitDepth: density / ownPerArea, shareCoveredByAncestors: ancestorsPerArea / ownPerArea };
}

function areaCoveredByPoints(loadedNode: CachedNode | undefined, faceArea: number): number {
  if (!loadedNode) return faceArea;
  return Math.min(faceArea, Math.max(loadedNode.occupiedArea, faceArea * SMALLEST_OCCUPIED_FRACTION));
}

function largestFaceArea(min: readonly [number, number, number], max: readonly [number, number, number]): number {
  const dx = Math.max(max[0] - min[0], 1e-6);
  const dy = Math.max(max[1] - min[1], 1e-6);
  const dz = Math.max(max[2] - min[2], 1e-6);
  return Math.max(dx * dy, dy * dz, dx * dz);
}

function nearestDepthOfBox(viewProj: Mat4, min: readonly [number, number, number], max: readonly [number, number, number]): number {
  const depthAtOrigin = viewProj[15];
  const alongX = Math.min(viewProj[3] * min[0], viewProj[3] * max[0]);
  const alongY = Math.min(viewProj[7] * min[1], viewProj[7] * max[1]);
  const alongZ = Math.min(viewProj[11] * min[2], viewProj[11] * max[2]);
  return Math.max(depthAtOrigin + alongX + alongY + alongZ, NEAREST_DEPTH_FLOOR);
}
