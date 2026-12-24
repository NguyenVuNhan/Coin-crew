/** A percentage with at most one decimal: `12.5`, `40`. */
export function formatPct(pct: number): string {
  return String(Math.round(pct * 10) / 10);
}
