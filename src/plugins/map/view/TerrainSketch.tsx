import { TERRAIN_DOTS } from "./terrain-points";

export function TerrainSketch() {
  return (
    <svg viewBox="0 0 112 72" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true" data-testid="terrain-sketch">
      <rect width="112" height="72" fill="#0d1420" />
      <g fill="none" strokeWidth="1.25" strokeLinecap="round">
        {TERRAIN_DOTS.map(({ color, path }, index) => (
          <path key={index} d={path} stroke={color} />
        ))}
      </g>
    </svg>
  );
}
