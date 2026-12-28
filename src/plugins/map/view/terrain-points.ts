interface ScenePoint {
  east: number;
  north: number;
  height: number;
  color: string;
}

interface Drawn {
  x: number;
  y: number;
  farness: number;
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

function seenFromTheSide({ east, north, height }: ScenePoint): Drawn {
  return { x: 72 + (east - north) * 20, y: 55 - (east + north) * 10 - height * 0.95, farness: east + north };
}

function seenFromAbove({ east, north, height }: ScenePoint): Drawn {
  return { x: 78 + east * 28, y: 36 - north * 28, farness: -height };
}

function shade(colors: readonly string[], share: number): string {
  return colors[Math.max(0, Math.min(colors.length - 1, Math.floor(share * colors.length)))];
}

function groundPoints(): ScenePoint[] {
  return Array.from({ length: GROUND_STEPS * GROUND_STEPS }, (_, index) => {
    const column = index % GROUND_STEPS;
    const row = Math.floor(index / GROUND_STEPS);
    const east = ((column + scatter(index, 1)) / GROUND_STEPS) * 2 - 1;
    const north = ((row + scatter(index, 2)) / GROUND_STEPS) * 2 - 1;
    const height = groundHeight(east, north);
    return { east, north, height, color: shade(GROUND_COLORS, (height + 1.5) / 8 + scatter(index, 3) * 0.3) };
  });
}

function treePoints(tree: Tree, treeIndex: number): ScenePoint[] {
  return Array.from({ length: POINTS_PER_TREE }, (_, index) => {
    const seed = treeIndex * POINTS_PER_TREE + index;
    const rise = 1 - Math.sqrt(scatter(seed, 4));
    const angle = scatter(seed, 5) * Math.PI * 2;
    const reach = tree.radius * (1 - rise) * (0.7 + 0.3 * scatter(seed, 6));
    const east = tree.east + Math.cos(angle) * reach;
    const north = tree.north + Math.sin(angle) * reach;
    const height = groundHeight(tree.east, tree.north) + tree.height * (0.15 + 0.85 * rise);
    return { east, north, height, color: shade(TREE_COLORS, rise * 0.9 + scatter(seed, 7) * 0.25) };
  });
}

function groupDots(points: readonly ScenePoint[], draw: (point: ScenePoint) => Drawn): DotGroup[] {
  const drawn = points.map((point) => ({ ...draw(point), color: point.color })).sort((a, b) => b.farness - a.farness);
  const pointsPerBand = Math.ceil(drawn.length / DEPTH_BANDS);
  const groups = new Map<string, DotGroup>();
  drawn.forEach(({ x, y, color }, index) => {
    const key = `${Math.floor(index / pointsPerBand)} ${color}`;
    const group = groups.get(key) ?? { color, path: "" };
    group.path += `M${x.toFixed(1)} ${y.toFixed(1)}h0`;
    groups.set(key, group);
  });
  return [...groups.values()];
}

const FOREST: readonly ScenePoint[] = [...groundPoints(), ...TREES.flatMap(treePoints)];

export const FOREST_FROM_THE_SIDE: readonly DotGroup[] = groupDots(FOREST, seenFromTheSide);
export const FOREST_FROM_ABOVE: readonly DotGroup[] = groupDots(FOREST, seenFromAbove);
