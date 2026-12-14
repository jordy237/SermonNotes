// Calculs sur les intervalles de temps, partagés entre le navigateur et le Worker.
export interface TimedRange {
  start: number;
  end: number;
}

/**
 * Trouve les intervalles non couverts entre 0 et `upTo` (passages jamais reçus par le serveur,
 * par exemple après une coupure réseau). Tolérance : `tolerance` secondes.
 */
export function findGaps(segments: TimedRange[], upTo: number, tolerance = 0.5): TimedRange[] {
  const sorted = [...segments].sort((a, b) => a.start - b.start);
  const gaps: TimedRange[] = [];
  let cursor = 0;
  for (const s of sorted) {
    if (s.start - cursor > tolerance) gaps.push({ start: cursor, end: s.start });
    cursor = Math.max(cursor, s.end);
  }
  if (upTo - cursor > tolerance) gaps.push({ start: cursor, end: upTo });
  return gaps;
}

/** Découpe un intervalle en parts égales d'au plus `maxSeconds`. */
export function splitRange(range: TimedRange, maxSeconds = 30): TimedRange[] {
  const n = Math.max(1, Math.ceil((range.end - range.start) / maxSeconds));
  const step = (range.end - range.start) / n;
  return Array.from({ length: n }, (_, i) => ({
    start: range.start + i * step,
    end: i === n - 1 ? range.end : range.start + (i + 1) * step,
  }));
}
