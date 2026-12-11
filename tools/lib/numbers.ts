// Small statistics for the test tools. Reports only: nothing here is used by the game's rules.

export const sum = (list: ReadonlyArray<number>) => list.reduce((n, x) => n + x, 0);
export const mean = (list: ReadonlyArray<number>) => (list.length === 0 ? 0 : sum(list) / list.length);

/** The value below which `p` (0 to 1) of the list falls, reading between neighbours. */
export function percentile(list: ReadonlyArray<number>, p: number): number {
  if (list.length === 0) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  const at = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const low = Math.floor(at), high = Math.ceil(at);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low);
}

export const median = (list: ReadonlyArray<number>) => percentile(list, 0.5);

export function spread(list: ReadonlyArray<number>): number {
  if (list.length < 2) return 0;
  const m = mean(list);
  return Math.sqrt(sum(list.map((x) => (x - m) * (x - m))) / (list.length - 1));
}

/**
 * The range a true share most likely lies in (19 times in 20) after seeing `hits` in `tries`:
 * the Wilson score interval, which stays sensible with few tries and at 0% or 100%.
 */
export function shareRange(hits: number, tries: number): { low: number; high: number } {
  if (tries === 0) return { low: 0, high: 1 };
  const z = 1.96;
  const p = hits / tries;
  const denominator = 1 + (z * z) / tries;
  const centre = p + (z * z) / (2 * tries);
  const margin = z * Math.sqrt((p * (1 - p)) / tries + (z * z) / (4 * tries * tries));
  return { low: Math.max(0, (centre - margin) / denominator), high: Math.min(1, (centre + margin) / denominator) };
}

/** The range the true average most likely lies in (19 times in 20). */
export function meanRange(list: ReadonlyArray<number>): { low: number; high: number } {
  const m = mean(list);
  const half = list.length < 2 ? 0 : (1.96 * spread(list)) / Math.sqrt(list.length);
  return { low: m - half, high: m + half };
}

export const percent = (share: number, digits = 0) => `${(share * 100).toFixed(digits)}%`;

/** A list of records as CSV text. Columns are the keys of the first record, in order. */
export function toCsv(rows: ReadonlyArray<Record<string, string | number | boolean | null | undefined>>, columns?: string[]): string {
  if (rows.length === 0) return '';
  const keys = columns ?? Object.keys(rows[0]!);
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [keys.join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\n') + '\n';
}
