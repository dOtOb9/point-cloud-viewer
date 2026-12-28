export function MapSketch() {
  return (
    <svg viewBox="0 0 72 72" className="h-full w-full" aria-hidden="true" data-testid="map-sketch">
      <rect width="72" height="72" fill="#eef0e4" />
      <path d="M0 0H34C30 12 20 16 18 28C16 38 6 40 0 42Z" fill="#b9d9a4" />
      <path d="M72 46C62 44 54 50 50 58C48 64 48 68 48 72H72Z" fill="#b9d9a4" />
      <g fill="none" stroke="#8db878" strokeWidth="1.2">
        <path d="M0 30C8 28 10 22 12 16C14 10 20 8 22 0" />
        <path d="M0 18C6 16 8 8 10 0" />
        <path d="M72 58C66 56 62 62 60 72" />
      </g>
      <path d="M46 0C44 14 56 20 52 32C48 44 34 44 32 56C31 62 32 68 30 72" fill="none" stroke="#8fc3e8" strokeWidth="6" />
      <g fill="none" strokeLinecap="round">
        <path d="M0 58C16 54 30 36 72 22" stroke="#d99a3d" strokeWidth="6" />
        <path d="M0 58C16 54 30 36 72 22" stroke="#ffd98a" strokeWidth="4" />
        <path d="M24 46L14 72M60 26L66 46" stroke="#ffffff" strokeWidth="3" />
      </g>
    </svg>
  );
}
