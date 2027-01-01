const PIXEL_MODE = 0;
const LINE_MODE = 1;
const FIREFOX_PIXELS_PER_LINE = 16;

export function asFirefoxWheel<T extends object>(event: T, lines: number): T {
  let modeFixedByFirstRead: number | null = null;
  return Object.defineProperties(event, {
    deltaMode: { get: () => (modeFixedByFirstRead ??= LINE_MODE) },
    deltaY: {
      get: () => ((modeFixedByFirstRead ??= PIXEL_MODE) === LINE_MODE ? lines : lines * FIREFOX_PIXELS_PER_LINE),
    },
  });
}
