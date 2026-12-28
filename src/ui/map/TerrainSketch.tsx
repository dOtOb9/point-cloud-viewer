export function TerrainSketch() {
  return (
    <svg viewBox="0 0 72 72" className="h-full w-full" aria-hidden="true" data-testid="terrain-sketch">
      <rect width="72" height="72" fill="#1e2a3a" />
      <path d="M6 40L36 56V66L6 50Z" fill="#6b4f35" />
      <path d="M66 40L36 56V66L66 50Z" fill="#8a6844" />
      <path d="M6 40C14 34 18 14 28 14C38 14 40 30 48 32C56 33 60 36 66 40L36 56Z" fill="#7fb069" />
      <path d="M28 14C38 14 40 30 48 32C56 33 60 36 66 40L36 56C38 42 34 24 28 14Z" fill="#5c8f4c" />
      <g fill="none" stroke="#d5e8c4" strokeWidth="1.2" strokeLinecap="round">
        <path d="M20 22C24 27 32 28 37 23" />
        <path d="M15 31C22 38 36 39 44 31" />
      </g>
      <g fill="#2f6b3a">
        <path d="M50 24L55 37H45Z" />
        <path d="M58 29L62 40H54Z" />
        <path d="M22 34L26 45H18Z" />
      </g>
    </svg>
  );
}
