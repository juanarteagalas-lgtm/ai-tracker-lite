import { hash, mulberry32 } from "./rng";

export const SLOTS = 96;
export const SLOT_MS = 15 * 60 * 1000;
export const OPEN_HOUR = 7;
export const CLOSE_HOUR = 21;

const BASE_PEAK = 110;
const DOW_FACTOR = [1.12, 0.82, 0.8, 0.85, 0.92, 1.1, 1.3];
const EXIT_KERNEL = [0.1, 0.35, 0.35, 0.15, 0.05];
export const DWELL_BINS = ["0–5", "5–10", "10–15", "15–20", "20–25", "25–30", "30–40", "40+"];
const DWELL_SHAPE = [0.05, 0.11, 0.18, 0.22, 0.18, 0.12, 0.09, 0.05];

export type DayRecord = {
  key: string;
  date: Date;
  dow: number;
  entries: number[];
  exits: number[];
  occupancy: number[];
  total: number;
  peak: number;
  peakSlot: number;
  dwellMin: number;
  dwell: number[];
};

const smoothstep = (v: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Relative foot traffic through a trading day, peaking at lunch and early evening. */
export function curve(hour: number) {
  const g = (mean: number, sd: number, amp: number) => amp * Math.exp(-((hour - mean) ** 2) / (2 * sd * sd));
  const v = g(9.2, 1.1, 0.42) + g(12.6, 1.25, 1) + g(15.4, 1.2, 0.48) + g(17.8, 1.3, 0.95) + 0.12;
  return v * smoothstep(hour, OPEN_HOUR - 0.2, OPEN_HOUR + 0.4) * (1 - smoothstep(hour, CLOSE_HOUR - 0.4, CLOSE_HOUR + 0.4));
}

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const cache = new Map<string, DayRecord>();

export function buildDay(d: Date): DayRecord {
  const key = dayKey(d);
  const cached = cache.get(key);
  if (cached) return cached;
  const r = mulberry32(hash(key));
  const dow = d.getDay();
  const dayFactor = 0.92 + 0.16 * r();
  const entries: number[] = [];
  for (let s = 0; s < SLOTS; s++) {
    entries.push(Math.round(BASE_PEAK * curve((s + 0.5) / 4) * DOW_FACTOR[dow] * dayFactor * (0.86 + 0.28 * r())));
  }
  const exitsRaw = new Array(SLOTS).fill(0) as number[];
  entries.forEach((e, s) => {
    EXIT_KERNEL.forEach((k, lag) => {
      if (s + lag < SLOTS) exitsRaw[s + lag] += e * k;
    });
  });
  const exits = exitsRaw.map(Math.round);
  const occupancy: number[] = [];
  let inside = 0;
  for (let s = 0; s < SLOTS; s++) {
    inside = Math.max(0, inside + entries[s] - exits[s]);
    occupancy.push(inside);
  }
  let peak = 0;
  let peakSlot = 0;
  occupancy.forEach((v, s) => {
    if (v > peak) {
      peak = v;
      peakSlot = s;
    }
  });
  const total = entries.reduce((a, b) => a + b, 0);
  const dwellMin = 20 + r() * 6;
  const skew = (dwellMin - 23) / 40;
  const dwellRaw = DWELL_SHAPE.map((v, i) => v * (1 + (i - 3.5) * skew) * (0.92 + 0.16 * r()));
  const dwellSum = dwellRaw.reduce((a, b) => a + b, 0);
  const dwell = dwellRaw.map((v) => Math.round((v / dwellSum) * total));
  const rec: DayRecord = {
    key,
    date: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
    dow,
    entries,
    exits,
    occupancy,
    total,
    peak,
    peakSlot,
    dwellMin,
    dwell,
  };
  cache.set(key, rec);
  return rec;
}

export const daysAgo = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12);

/** Entries per second at a moment. Floored so the demo never goes quiet. */
export function entryRate(d: Date) {
  const hour = d.getHours() + d.getMinutes() / 60;
  return Math.max(0.04, (BASE_PEAK * curve(hour) * DOW_FACTOR[d.getDay()]) / 900);
}

export type RangeId = "today" | "7d" | "30d";

export type RangeStats = {
  days: DayRecord[];
  prevDays: DayRecord[];
  total: number;
  prevTotal: number;
  peak: number;
  peakAt: Date | null;
  prevPeak: number;
  dwellMin: number;
  prevDwellMin: number;
  dwell: number[];
};

export function rangeStats(range: Exclude<RangeId, "today">, now: Date, getDay: (d: Date) => DayRecord = buildDay): RangeStats {
  const n = range === "7d" ? 7 : 30;
  const days = Array.from({ length: n }, (_, i) => getDay(daysAgo(now, n - i)));
  const prevDays = Array.from({ length: n }, (_, i) => getDay(daysAgo(now, 2 * n - i)));
  const sum = (ds: DayRecord[]) => ds.reduce((a, d) => a + d.total, 0);
  const weightedDwell = (ds: DayRecord[]) => ds.reduce((a, d) => a + d.dwellMin * d.total, 0) / Math.max(1, sum(ds));
  const best = days.reduce((a, d) => (d.peak > a.peak ? d : a), days[0]);
  const dwell = days[0].dwell.map((_, i) => days.reduce((a, d) => a + d.dwell[i], 0));
  return {
    days,
    prevDays,
    total: sum(days),
    prevTotal: sum(prevDays),
    peak: best.peak,
    peakAt: new Date(best.date.getTime() + best.peakSlot * SLOT_MS),
    prevPeak: Math.max(...prevDays.map((d) => d.peak)),
    dwellMin: weightedDwell(days),
    prevDwellMin: weightedDwell(prevDays),
    dwell,
  };
}

export const HEAT_HOURS = Array.from({ length: CLOSE_HOUR - OPEN_HOUR }, (_, i) => OPEN_HOUR + i);
export const HEAT_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Average entries per hour by weekday, over the last four weeks. Rows run Monday to Sunday. */
export function weekHeatmap(now: Date, getDay: (d: Date) => DayRecord = buildDay): number[][] {
  const sums = HEAT_DAYS.map(() => HEAT_HOURS.map(() => 0));
  const counts = HEAT_DAYS.map(() => 0);
  for (let i = 1; i <= 28; i++) {
    const day = getDay(daysAgo(now, i));
    const row = (day.dow + 6) % 7;
    counts[row]++;
    HEAT_HOURS.forEach((h, c) => {
      for (let q = 0; q < 4; q++) sums[row][c] += day.entries[h * 4 + q];
    });
  }
  return sums.map((row, r) => row.map((v) => Math.round(v / Math.max(1, counts[r]))));
}
