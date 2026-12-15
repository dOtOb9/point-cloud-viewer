export function roundedText(value: number, decimals = 3): string {
  const factor = 10 ** decimals;
  return String(Math.round(value * factor) / factor);
}

function parseFinite(text: string): number | null {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) ? value : null;
}

export function parsePositive(text: string): number | null {
  const value = parseFinite(text);
  return value !== null && value > 0 ? value : null;
}

export function parseNotNegative(text: string): number | null {
  const value = parseFinite(text);
  return value !== null && value >= 0 ? value : null;
}

export function parseWholeAtLeast(text: string, min: number): number | null {
  const value = parseFinite(text);
  return value !== null && Number.isInteger(value) && value >= min ? value : null;
}
