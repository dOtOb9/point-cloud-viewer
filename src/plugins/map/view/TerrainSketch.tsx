export function TerrainSketch() {
  return (
    <svg viewBox="0 0 112 72" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true" data-testid="terrain-sketch">
      <rect width="112" height="72" fill="#1e2a3a" />
      <path d="M22 42L56 57V67L22 52Z" fill="#6b4f35" />
      <path d="M90 42L56 57V67L90 52Z" fill="#8a6844" />
      <path d="M22 42C31 35 35 11 46 11C57 11 59 30 68 33C77 35 83 38 90 42L56 57Z" fill="#7fb069" />
      <path d="M46 11C57 11 59 30 68 33C77 35 83 38 90 42L56 57C58 43 53 22 46 11Z" fill="#5c8f4c" />
      <g fill="none" stroke="#d5e8c4" strokeWidth="1.3" strokeLinecap="round">
        <path d="M37 20C42 25 51 26 56 21" />
        <path d="M32 30C40 38 56 39 64 31" />
      </g>
      <g fill="#2f6b3a">
        <path d="M70 23L76 38H64Z" />
        <path d="M80 29L85 42H75Z" />
        <path d="M39 34L44 47H34Z" />
      </g>
    </svg>
  );
}
