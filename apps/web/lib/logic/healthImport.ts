// Turns Apple Health export records (or CSV rows) into one row per day. Pure: no I/O, unit-tested.
// Double counting: iPhone and Watch often both record steps, energy and distance. For each day and metric we keep
// the single source with the largest total instead of adding sources together.
// Days are the record's own local date (Apple writes "2025-01-02 07:10:00 +0530"), so no timezone shifting.

export type HealthDay = {
  day: string;
  steps: number | null;
  active_calories: number | null;
  distance_m: number | null;
  sleep_hours: number | null;
  resting_hr: number | null;
  hrv_ms: number | null;
};

const SUMS: Record<string, "steps" | "active_calories" | "distance_m"> = {
  HKQuantityTypeIdentifierStepCount: "steps",
  HKQuantityTypeIdentifierActiveEnergyBurned: "active_calories",
  HKQuantityTypeIdentifierDistanceWalkingRunning: "distance_m",
};
const AVERAGES: Record<string, "resting_hr" | "hrv_ms"> = {
  HKQuantityTypeIdentifierRestingHeartRate: "resting_hr",
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: "hrv_ms",
};
const SLEEP = "HKCategoryTypeIdentifierSleepAnalysis";
const ASLEEP = /HKCategoryValueSleepAnalysisAsleep/;

export const WANTED_TYPES = [...Object.keys(SUMS), ...Object.keys(AVERAGES), SLEEP];

function toBaseUnit(metric: string, value: number, unit: string): number {
  if (metric === "active_calories") return unit === "kJ" ? value / 4.184 : value; // "kcal" or "Cal"
  if (metric === "distance_m") return unit === "mi" ? value * 1609.344 : unit === "m" ? value : value * 1000; // "km" is Apple's default
  return value;
}

const parseDate = (s: string) => Date.parse(s.replace(" ", "T").replace(/ ([+-]\d{2})(\d{2})$/, "$1:$2"));

export class HealthAggregator {
  // day -> metric -> source -> running total (sums) or [sum, count] (averages)
  private sums = new Map<string, Map<string, Map<string, number>>>();
  private avgs = new Map<string, Map<string, [number, number]>>();
  records = 0;

  // One <Record .../> element's attributes.
  add(attrs: Record<string, string>): void {
    const type = attrs.type;
    const day = (attrs.endDate ?? attrs.startDate ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    const source = attrs.sourceName ?? "unknown";
    if (type === SLEEP) {
      if (!ASLEEP.test(attrs.value ?? "")) return;
      const hours = (parseDate(attrs.endDate) - parseDate(attrs.startDate)) / 3_600_000;
      if (!(hours > 0 && hours < 24)) return;
      this.addSum(day, "sleep_hours", source, hours);
      this.records += 1;
      return;
    }
    const value = Number(attrs.value);
    if (!Number.isFinite(value)) return;
    const sumMetric = SUMS[type];
    if (sumMetric) {
      this.addSum(day, sumMetric, source, toBaseUnit(sumMetric, value, attrs.unit ?? ""));
      this.records += 1;
      return;
    }
    const avgMetric = AVERAGES[type];
    if (avgMetric) {
      const byMetric = this.avgs.get(day) ?? new Map();
      const [s, n] = byMetric.get(avgMetric) ?? [0, 0];
      byMetric.set(avgMetric, [s + value, n + 1]);
      this.avgs.set(day, byMetric);
      this.records += 1;
    }
  }

  private addSum(day: string, metric: string, source: string, value: number) {
    const byMetric = this.sums.get(day) ?? new Map<string, Map<string, number>>();
    const bySource = byMetric.get(metric) ?? new Map<string, number>();
    bySource.set(source, (bySource.get(source) ?? 0) + value);
    byMetric.set(metric, bySource);
    this.sums.set(day, byMetric);
  }

  finish(): HealthDay[] {
    const days = new Set(Array.from(this.sums.keys()).concat(Array.from(this.avgs.keys())));
    const best = (day: string, metric: string) => {
      const bySource = this.sums.get(day)?.get(metric);
      return bySource && bySource.size ? Math.max(...Array.from(bySource.values())) : null;
    };
    const avg = (day: string, metric: string) => {
      const pair = this.avgs.get(day)?.get(metric);
      return pair && pair[1] ? pair[0] / pair[1] : null;
    };
    const round = (x: number | null, d = 0) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d);
    // Sleep over 16 h in a "day" means overlapping sources slipped through: keep it out rather than report it.
    return Array.from(days).sort().map((day) => {
      const sleep = best(day, "sleep_hours");
      return {
        day,
        steps: round(best(day, "steps")),
        active_calories: round(best(day, "active_calories")),
        distance_m: round(best(day, "distance_m"), 1),
        sleep_hours: sleep !== null && sleep <= 16 ? round(sleep, 2) : null,
        resting_hr: round(avg(day, "resting_hr")),
        hrv_ms: round(avg(day, "hrv_ms"), 1),
      };
    });
  }
}

// Attributes of every <Record ...> start tag in a chunk of export.xml. Returns the unparsed tail so a tag split
// across chunks is completed by the next one.
export function scanRecords(text: string, onRecord: (attrs: Record<string, string>) => void): string {
  let pos = 0;
  for (;;) {
    const start = text.indexOf("<Record ", pos);
    if (start === -1) return text.slice(Math.max(pos, text.length - 8));
    const end = text.indexOf(">", start);
    if (end === -1) return text.slice(start);
    const tag = text.slice(start, end);
    pos = end + 1;
    const typeMatch = /\btype="([^"]+)"/.exec(tag);
    if (!typeMatch || !WANTED_TYPES.includes(typeMatch[1])) continue;
    const attrs: Record<string, string> = {};
    const attrRe = /(\w+)="([^"]*)"/g;
    for (let m = attrRe.exec(tag); m; m = attrRe.exec(tag)) attrs[m[1]] = m[2];
    onRecord(attrs);
  }
}

// CSV with a header row; columns (any order): day, steps, active_calories, distance_km, sleep_hours, resting_hr, hrv_ms.
export function parseHealthCsv(text: string): HealthDay[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const header = (lines.shift() ?? "").split(",").map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  if (col("day") === -1) throw new Error("The CSV needs a 'day' column (YYYY-MM-DD).");
  const n = (cells: string[], name: string) => {
    const i = col(name);
    const v = i === -1 ? "" : (cells[i] ?? "").trim();
    return v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
  };
  return lines
    .map((line) => line.split(","))
    .filter((cells) => /^\d{4}-\d{2}-\d{2}$/.test((cells[col("day")] ?? "").trim()))
    .map((cells) => {
      const km = n(cells, "distance_km");
      return {
        day: cells[col("day")].trim(),
        steps: n(cells, "steps"),
        active_calories: n(cells, "active_calories"),
        distance_m: km === null ? null : km * 1000,
        sleep_hours: n(cells, "sleep_hours"),
        resting_hr: n(cells, "resting_hr"),
        hrv_ms: n(cells, "hrv_ms"),
      };
    });
}
