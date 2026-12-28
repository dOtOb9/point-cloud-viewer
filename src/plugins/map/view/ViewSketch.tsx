import { FOREST_FROM_ABOVE, FOREST_FROM_THE_SIDE, type DotGroup } from "./terrain-points";

const LABEL_CLASS = "absolute left-1.5 top-0.5 text-xl font-extrabold leading-tight text-white [text-shadow:0_0_4px_#0d1420,0_0_4px_#0d1420] md:left-2.5 md:top-1 md:text-3xl";

function ViewSketch({ label, dots, testId }: { label: string; dots: readonly DotGroup[]; testId: string }) {
  return (
    <span className="relative block h-full w-full" aria-hidden="true" data-testid={testId}>
      <svg viewBox="0 0 112 72" preserveAspectRatio="xMaxYMid slice" className="h-full w-full">
        <rect width="112" height="72" fill="#0d1420" />
        <g fill="none" strokeWidth="1.25" strokeLinecap="round">
          {dots.map(({ color, path }, index) => (
            <path key={index} d={path} stroke={color} />
          ))}
        </g>
      </svg>
      <span className={LABEL_CLASS}>{label}</span>
    </span>
  );
}

export function Sketch2d() {
  return <ViewSketch label="2D" dots={FOREST_FROM_ABOVE} testId="sketch-2d" />;
}

export function Sketch3d() {
  return <ViewSketch label="3D" dots={FOREST_FROM_THE_SIDE} testId="sketch-3d" />;
}
