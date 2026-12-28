export function MapSketch() {
  return (
    <svg viewBox="0 0 112 72" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true" data-testid="map-sketch">
      <rect width="112" height="72" fill="#eef0e4" />
      <path d="M0 0H56C52 12 42 16 38 28C34 40 16 42 0 44Z" fill="#b9d9a4" />
      <path d="M112 40C98 40 82 48 74 58C70 64 70 68 70 72H112Z" fill="#b9d9a4" />
      <g fill="none" stroke="#8db878" strokeWidth="1.2">
        <path d="M0 32C14 31 24 26 28 16C31 9 38 7 42 0" />
        <path d="M0 20C10 19 16 12 20 0" />
        <path d="M112 52C100 52 88 60 84 72" />
      </g>
      <path d="M72 0C70 14 82 20 76 32C70 44 54 44 50 56C48 62 49 68 47 72" fill="none" stroke="#8fc3e8" strokeWidth="7" />
      <g fill="none" strokeLinecap="round">
        <path d="M0 62C24 58 48 36 112 20" stroke="#d99a3d" strokeWidth="7" />
        <path d="M0 62C24 58 48 36 112 20" stroke="#ffd98a" strokeWidth="4.6" />
        <path d="M34 50L24 72M92 25L100 48" stroke="#ffffff" strokeWidth="3.2" />
      </g>
    </svg>
  );
}
