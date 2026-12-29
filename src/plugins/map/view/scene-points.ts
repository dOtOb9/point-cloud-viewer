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

interface Building {
  west: number;
  south: number;
  width: number;
  depth: number;
  height: number;
  roof: readonly string[];
}

const GROUND_COLORS = ["#6f6a62", "#8b857a", "#a8a193"];
const WALL_COLORS = ["#8fa3b8", "#b4c3d2", "#dbe4ec"];
const TREE_COLORS = ["#2b8a4b", "#4fb562", "#9bdc6a"];
const ORANGE_ROOF = ["#d9703a", "#f0914f", "#ffb27a"];
const BLUE_ROOF = ["#3f7fc4", "#5b9de0", "#8cc0f2"];

const GROUND_STEPS = 27;
const DOT_SPACING = 0.075;
const HEIGHT_SPACING = 2.4;
const TREE_POINTS = 230;
const DEPTH_BANDS = 14;

const BUILDINGS: readonly Building[] = [
  { west: -0.75, south: 0.05, width: 0.75, depth: 0.7, height: 32, roof: BLUE_ROOF },
  { west: 0.2, south: -0.7, width: 0.62, depth: 0.95, height: 15, roof: ORANGE_ROOF },
];
const TREE = { east: -0.42, north: -0.5, trunk: 5, radius: 0.27, height: 15 };

function scatter(index: number, salt: number): number {
  const wave = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return wave - Math.floor(wave);
}

function pick(colors: readonly string[], share: number): string {
  return colors[Math.max(0, Math.min(colors.length - 1, Math.floor(share * colors.length)))];
}

function steps(length: number, spacing: number): number[] {
  const count = Math.round(length / spacing);
  return Array.from({ length: count + 1 }, (_, i) => (i * length) / count);
}

function groundPoints(): ScenePoint[] {
  return Array.from({ length: GROUND_STEPS * GROUND_STEPS }, (_, index) => ({
    east: (((index % GROUND_STEPS) + scatter(index, 1)) / GROUND_STEPS) * 2 - 1,
    north: ((Math.floor(index / GROUND_STEPS) + scatter(index, 2)) / GROUND_STEPS) * 2 - 1,
    height: 0,
    color: pick(GROUND_COLORS, scatter(index, 3)),
  }));
}

function buildingPoints({ west, south, width, depth, height, roof }: Building): ScenePoint[] {
  const roofPoints = steps(width, DOT_SPACING).flatMap((x) =>
    steps(depth, DOT_SPACING).map((y, i) => ({ east: west + x, north: south + y, height, color: pick(roof, scatter(i + x * 100, 4)) })),
  );
  const levels = steps(height, HEIGHT_SPACING).slice(0, -1);
  const southWall = levels.flatMap((level) =>
    steps(width, DOT_SPACING).map((x, i) => ({ east: west + x, north: south, height: level, color: pick(WALL_COLORS, 0.5 + scatter(i + level, 5) * 0.5) })),
  );
  const westWall = levels.flatMap((level) =>
    steps(depth, DOT_SPACING).map((y, i) => ({ east: west, north: south + y, height: level, color: pick(WALL_COLORS, scatter(i + level, 6) * 0.6) })),
  );
  return [...roofPoints, ...southWall, ...westWall];
}

function treePoints(): ScenePoint[] {
  return Array.from({ length: TREE_POINTS }, (_, index) => {
    const upward = scatter(index, 7) * 2 - 1;
    const angle = scatter(index, 8) * Math.PI * 2;
    const reach = TREE.radius * Math.sqrt(1 - upward * upward);
    return {
      east: TREE.east + Math.cos(angle) * reach,
      north: TREE.north + Math.sin(angle) * reach,
      height: TREE.trunk + ((upward + 1) / 2) * TREE.height,
      color: pick(TREE_COLORS, (upward + 1) / 2.4 + scatter(index, 9) * 0.2),
    };
  });
}

function seenFromTheSide({ east, north, height }: ScenePoint): Drawn {
  return { x: 73 + (east - north) * 19, y: 51 - (east + north) * 9.5 - height * 0.9, farness: east + north };
}

function seenFromAbove({ east, north, height }: ScenePoint): Drawn {
  return { x: 78 + east * 28, y: 36 - north * 28, farness: -height };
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

const SCENE: readonly ScenePoint[] = [...groundPoints(), ...BUILDINGS.flatMap(buildingPoints), ...treePoints()];

export const SCENE_FROM_THE_SIDE: readonly DotGroup[] = groupDots(SCENE, seenFromTheSide);
export const SCENE_FROM_ABOVE: readonly DotGroup[] = groupDots(SCENE, seenFromAbove);
