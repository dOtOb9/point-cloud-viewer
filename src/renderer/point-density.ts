import type { Mat4 } from "./mat4";
import { pointsShownAtShare } from "./point-cells";

export interface PointGroup {
  pointCount: number;
  sharePerDensity: number;
  shareCoveredByAncestors: number;
}

export interface DensityRange {
  affordable: number;
  tooDense: number;
}

const DENSITY_SEARCH_STEPS = 14;
const FIRST_GUESS_DIVISOR = 16;

export function pixelsPerUnitAtUnitDepth(viewProj: Mat4, canvasHeight: number): number {
  return (canvasHeight / 2) * Math.hypot(viewProj[1], viewProj[5], viewProj[9]);
}

export function shownPointsOf(group: PointGroup, densityAtUnitDepth: number): number {
  return pointsShownAtShare(group.pointCount, densityAtUnitDepth * group.sharePerDensity - group.shareCoveredByAncestors);
}

export function densityWithinBudget(groups: readonly PointGroup[], highestDensity: number, pointBudget: number): DensityRange {
  let affordable = 0;
  let tooDense = highestDensity;
  if (totalShownPoints(groups, highestDensity) <= pointBudget) return { affordable: highestDensity, tooDense: highestDensity };
  for (let step = 0; step < DENSITY_SEARCH_STEPS; step++) {
    const guess = affordable > 0 ? Math.sqrt(affordable * tooDense) : tooDense / FIRST_GUESS_DIVISOR;
    if (totalShownPoints(groups, guess) <= pointBudget) affordable = guess;
    else tooDense = guess;
  }
  return { affordable, tooDense };
}

function totalShownPoints(groups: readonly PointGroup[], densityAtUnitDepth: number): number {
  let total = 0;
  for (const group of groups) total += shownPointsOf(group, densityAtUnitDepth);
  return total;
}
