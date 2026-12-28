interface SketchPoint {
  x: number;
  y: number;
  depth: number;
  color: string;
}

export interface DotGroup {
  color: string;
  path: string;
}

interface Tree {
  east: number;
  north: number;
  height: number;
  radius: number;
}

const GROUND_COLORS = ["#7a5a3a", "#a37c4c", "#cda66a"];
const TREE_COLORS = ["#1f7a4d", "#38a85c", "#7ed957", "#d8f36a"];
const GROUND_STEPS = 28;
const POINTS_PER_TREE = 170;
const DEPTH_BANDS = 14;

const TREES: readonly Tree[] = [
  { east: -0.62, north: 0.5, height: 31, radius: 0.34 },
  { east: -0.1, north: 0.62, height: 35, radius: 0.36 },
  { east: 0.55, north: 0.55, height: 30, radius: 0.33 },
  { east: -0.5, north: -0.25, height: 32, radius: 0.35 },
  { east: 0.45, north: -0.1, height: 36, radius: 0.37 },
  { east: 0.02, north: -0.68, height: 29, radius: 0.33 },
];

function scatter(index: number, salt: number): number {
  const wave = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return wave - Math.floor(wave);
}

function groundHeight(east: number, north: number): number {
  return 5 * Math.exp(-((east + 0.3) ** 2 + (north - 0.3) ** 2) * 2) + 1.5 * Math.sin(east * 3 + north * 2);
}

function project(east: number, north: number, height: number): Omit<SketchPoint, "color"> {
  return { x: 56 + (east - north) * 26, y: 53 - (east + north) * 12 - height, depth: east + north };
}

function shade(colors: readonly string[], share: number): string {
  return colors[Math.max(0, Math.min(colors.length - 1, Math.floor(share * colors.length)))];
}

function groundPoints(): SketchPoint[] {
  return Array.from({ length: GROUND_STEPS * GROUND_STEPS }, (_, index) => {
    const column = index % GROUND_STEPS;
    const row = Math.floor(index / GROUND_STEPS);
    const east = ((column + scatter(index, 1)) / GROUND_STEPS) * 2 - 1;
    const north = ((row + scatter(index, 2)) / GROUND_STEPS) * 2 - 1;
    const height = groundHeight(east, north);
    return { ...project(east, north, height), color: shade(GROUND_COLORS, (height + 1.5) / 8 + scatter(index, 3) * 0.3) };
  });
}

function treePoints(tree: Tree, treeIndex: number): SketchPoint[] {
  return Array.from({ length: POINTS_PER_TREE }, (_, index) => {
    const seed = treeIndex * POINTS_PER_TREE + index;
    const rise = 1 - Math.sqrt(scatter(seed, 4));
    const angle = scatter(seed, 5) * Math.PI * 2;
    const reach = tree.radius * (1 - rise) * (0.7 + 0.3 * scatter(seed, 6));
    const east = tree.east + Math.cos(angle) * reach;
    const north = tree.north + Math.sin(angle) * reach;
    const height = groundHeight(tree.east, tree.north) + tree.height * (0.15 + 0.85 * rise);
    return { ...project(east, north, height), color: shade(TREE_COLORS, rise * 0.9 + scatter(seed, 7) * 0.25) };
  });
}

function groupDots(points: readonly SketchPoint[]): DotGroup[] {
  const groups = new Map<string, DotGroup>();
  const band = (point: SketchPoint) => Math.floor(((point.depth + 2.6) / 5.2) * DEPTH_BANDS);
  for (const point of [...points].sort((a, b) => band(b) - band(a))) {
    const key = `${band(point)} ${point.color}`;
    const group = groups.get(key) ?? { color: point.color, path: "" };
    group.path += `M${point.x.toFixed(1)} ${point.y.toFixed(1)}h0`;
    groups.set(key, group);
  }
  return [...groups.values()];
}

export const TERRAIN_DOTS: readonly DotGroup[] = groupDots([...groundPoints(), ...TREES.flatMap(treePoints)]);
