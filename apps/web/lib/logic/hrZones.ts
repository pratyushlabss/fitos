// Five heart-rate training zones as % of max heart rate. A measured max (from a test) is used when the user has one;
// otherwise the Tanaka estimate (208 - 0.7 x age) is used and labelled as an estimate, because age formulas can be
// off by 10+ bpm for an individual.
export type HrZone = { zone: 1 | 2 | 3 | 4 | 5; name: string; low: number; high: number };
export type HrZones = { max: number; basis: "measured" | "estimated"; zones: HrZone[] } | null;

const BANDS: Array<[HrZone["zone"], string, number, number]> = [
  [1, "Recovery", 0.5, 0.6],
  [2, "Aerobic endurance", 0.6, 0.7],
  [3, "Tempo", 0.7, 0.8],
  [4, "Threshold", 0.8, 0.9],
  [5, "Maximum effort", 0.9, 1],
];

export function hrZones(maxHr: number | null | undefined, measured: boolean, birthYear: number | null | undefined, now = new Date()): HrZones {
  const basis = maxHr ? (measured ? "measured" : "estimated") : "estimated";
  const age = birthYear ? now.getFullYear() - birthYear : null;
  const max = maxHr ?? (age && age >= 10 && age <= 100 ? Math.round(208 - 0.7 * age) : null);
  if (!max) return null;
  return { max, basis, zones: BANDS.map(([zone, name, lo, hi]) => ({ zone, name, low: Math.round(max * lo), high: Math.round(max * hi) })) };
}
