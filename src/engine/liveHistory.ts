import { dayKey, SLOTS, type DayRecord } from "@/sim/traffic";

export const LIVE_DWELL_BINS = ["<10s", "10–30s", "30–60s", "1–5m", "5–15m", "15–30m", "30–60m", "60m+"];
const BIN_UPPER_SECONDS = [10, 30, 60, 300, 900, 1800, 3600, Infinity];

const DAYS_KEY = "aitracker.live.days.v1";
const MINUTES_KEY = "aitracker.live.minutes.v1";
const KEEP_DAYS = 120;

type RawDay = {
  /** Entries, exits, people seen and peak occupancy for each 15 minute slot. */
  e: number[];
  x: number[];
  s: number[];
  o: number[];
  /** Time-in-view histogram, plus the totals behind its average. */
  d: number[];
  ds: number;
  dn: number;
};

const emptyDay = (): RawDay => ({
  e: new Array(SLOTS).fill(0),
  x: new Array(SLOTS).fill(0),
  s: new Array(SLOTS).fill(0),
  o: new Array(SLOTS).fill(0),
  d: new Array(LIVE_DWELL_BINS.length).fill(0),
  ds: 0,
  dn: 0,
});

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Real counts, stored only in this browser. No images are ever kept here. */
export class LiveHistory {
  private days: Record<string, RawDay> = {};
  private minutes: { key: string; m: number[] } = { key: "", m: [] };

  load() {
    try {
      this.days = JSON.parse(localStorage.getItem(DAYS_KEY) ?? "{}");
      this.minutes = JSON.parse(localStorage.getItem(MINUTES_KEY) ?? '{"key":"","m":[]}');
    } catch {
      this.days = {};
      this.minutes = { key: "", m: [] };
    }
  }

  save() {
    const keys = Object.keys(this.days).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete this.days[k];
    try {
      localStorage.setItem(DAYS_KEY, JSON.stringify(this.days));
      localStorage.setItem(MINUTES_KEY, JSON.stringify(this.minutes));
    } catch {}
  }

  clear() {
    this.days = {};
    this.minutes = { key: "", m: [] };
    try {
      localStorage.removeItem(DAYS_KEY);
      localStorage.removeItem(MINUTES_KEY);
    } catch {}
  }

  raw(date: Date) {
    const key = dayKey(date);
    this.days[key] ??= emptyDay();
    return this.days[key];
  }

  recordDwell(date: Date, seconds: number) {
    const day = this.raw(date);
    const bin = BIN_UPPER_SECONDS.findIndex((upper) => seconds < upper);
    day.d[bin]++;
    day.ds += seconds;
    day.dn++;
  }

  /** Remembers the busiest moment of each minute, for the last-hour view. */
  recordMinute(date: Date, value: number) {
    const key = dayKey(date);
    if (this.minutes.key !== key) this.minutes = { key, m: new Array(1440).fill(0) };
    const i = date.getHours() * 60 + date.getMinutes();
    this.minutes.m[i] = Math.max(this.minutes.m[i] ?? 0, value);
  }

  /** The busiest count per minute, for the given number of minutes up to now. */
  lastMinutes(date: Date, count: number) {
    const i = date.getHours() * 60 + date.getMinutes();
    const m = this.minutes.key === dayKey(date) ? this.minutes.m : [];
    return Array.from({ length: count + 1 }, (_, k) => m[i - count + k] ?? 0);
  }

  daysWithData() {
    return Object.values(this.days).filter((d) => sum(d.s) + sum(d.e) > 0).length;
  }

  /** People seen today so far, which doesn't depend on having an entrance line. */
  seen(date: Date) {
    const day = this.days[dayKey(date)];
    return day ? sum(day.s) : 0;
  }

  /** Shapes a stored day for the charts. Days without an entrance line report people seen instead. */
  record(date: Date): DayRecord {
    const raw = this.days[dayKey(date)] ?? emptyDay();
    const hasEntries = sum(raw.e) > 0;
    const entries = hasEntries ? raw.e : raw.s;
    let peak = 0;
    let peakSlot = 0;
    raw.o.forEach((v, s) => {
      if (v > peak) {
        peak = v;
        peakSlot = s;
      }
    });
    return {
      key: dayKey(date),
      date: new Date(date.getFullYear(), date.getMonth(), date.getDate()),
      dow: date.getDay(),
      entries,
      exits: raw.x,
      occupancy: raw.o,
      total: sum(entries),
      peak,
      peakSlot,
      dwellMin: raw.dn ? raw.ds / raw.dn / 60 : 0,
      dwell: raw.d,
    };
  }
}
