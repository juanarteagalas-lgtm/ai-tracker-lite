import type { DayRecord } from "../sim/traffic.ts";

export type ReportKind = "daily" | "weekly";

/** 15-minute slots in a day. Kept here so this file has no runtime imports and can be tested directly. */
const SLOTS = 96;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ReportDay = {
  date: Date;
  total: number;
  peak: number;
  peakSlot: number;
  dwellMin: number;
  /** Same weekday one week earlier, cut to the same time of day when this day isn't over yet. */
  compare: { date: Date; total: number; peak: number };
  /** False for days in the period that haven't happened yet. */
  happened: boolean;
};

export type ReportHour = { hour: number; value: number; compare: number };

export type Report = {
  kind: ReportKind;
  /** First and last day covered, both at midnight. */
  start: Date;
  end: Date;
  /** True while the period is still running, so its numbers are "so far". */
  inProgress: boolean;
  days: ReportDay[];
  total: number;
  prevTotal: number;
  /** Percent change against the same period last week, or null when there's nothing to compare. */
  change: number | null;
  avgPerDay: number;
  peak: number;
  peakAt: Date | null;
  prevPeak: number;
  dwellMin: number;
  prevDwellMin: number;
  /** Every hour of the day that saw anyone in either period, summed over the period. */
  hours: ReportHour[];
  /** The three busiest hours, busiest first. */
  busiest: ReportHour[];
  /** The busiest day of a weekly report. */
  busiestDay: ReportDay | null;
  hasData: boolean;
  hasCompare: boolean;
};

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** The Monday that starts the week holding `d`. */
export function weekStart(d: Date) {
  return addDays(d, -((d.getDay() + 6) % 7));
}

/** The days a report covers: one day, or the Monday-to-Sunday week holding `anchor`. */
export function reportRange(kind: ReportKind, anchor: Date) {
  const first = kind === "daily" ? addDays(anchor, 0) : weekStart(anchor);
  const count = kind === "daily" ? 1 : 7;
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

/** Reduces a day to its first `slots` quarter hours, so a day in progress compares fairly. */
function clip(day: DayRecord, slots: number) {
  const entries = day.entries.slice(0, slots);
  const occupancy = day.occupancy.slice(0, slots);
  let peak = 0;
  let peakSlot = 0;
  occupancy.forEach((v, s) => {
    if (v > peak) {
      peak = v;
      peakSlot = s;
    }
  });
  return { entries, total: sum(entries), peak, peakSlot };
}

/**
 * Builds a daily or weekly summary from stored days, compared with the same days one week
 * earlier. When the period includes today, both sides stop at the current time of day, so
 * a morning isn't measured against a whole day.
 */
export function buildReport(kind: ReportKind, anchor: Date, now: Date, getDay: (d: Date) => DayRecord): Report {
  const dates = reportRange(kind, anchor);
  const today = midnight(now).getTime();
  const nowSlot = Math.min(SLOTS, Math.floor((now.getHours() * 60 + now.getMinutes()) / 15) + 1);
  const hourSums = new Array(24).fill(0) as number[];
  const hourPrev = new Array(24).fill(0) as number[];
  let dwellWeighted = 0;
  let prevDwellWeighted = 0;
  let prevDwellCount = 0;

  const days: ReportDay[] = dates.map((date) => {
    const t = midnight(date).getTime();
    const happened = t <= today;
    const slots = !happened ? 0 : t === today ? nowSlot : SLOTS;
    const day = getDay(date);
    const prevDate = addDays(date, -7);
    const prev = getDay(prevDate);
    const cur = clip(day, slots);
    const old = clip(prev, slots);
    cur.entries.forEach((v, s) => (hourSums[Math.floor(s / 4)] += v));
    old.entries.forEach((v, s) => (hourPrev[Math.floor(s / 4)] += v));
    if (happened) {
      dwellWeighted += day.dwellMin * cur.total;
      prevDwellWeighted += prev.dwellMin * old.total;
      prevDwellCount += old.total;
    }
    return {
      date: midnight(date),
      total: cur.total,
      peak: cur.peak,
      peakSlot: cur.peakSlot,
      dwellMin: happened ? day.dwellMin : 0,
      compare: { date: midnight(prevDate), total: old.total, peak: old.peak },
      happened,
    };
  });

  const happened = days.filter((d) => d.happened);
  const total = sum(happened.map((d) => d.total));
  const prevTotal = sum(happened.map((d) => d.compare.total));
  const best = happened.reduce<ReportDay | null>((a, d) => (!a || d.peak > a.peak ? d : a), null);

  let first = 24;
  let last = -1;
  for (let h = 0; h < 24; h++) {
    if (hourSums[h] || hourPrev[h]) {
      first = Math.min(first, h);
      last = Math.max(last, h);
    }
  }
  const hours: ReportHour[] = [];
  if (last >= 0) for (let h = first; h <= last; h++) hours.push({ hour: h, value: hourSums[h], compare: hourPrev[h] });
  const busiest = [...hours].filter((h) => h.value > 0).sort((a, b) => b.value - a.value || a.hour - b.hour).slice(0, 3);
  const busiestDay = kind === "weekly" ? happened.reduce<ReportDay | null>((a, d) => (d.total > 0 && (!a || d.total > a.total) ? d : a), null) : null;
  const endDate = midnight(dates[dates.length - 1]);

  return {
    kind,
    start: midnight(dates[0]),
    end: endDate,
    inProgress: endDate.getTime() >= today && midnight(dates[0]).getTime() <= today,
    days,
    total,
    prevTotal,
    change: prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null,
    avgPerDay: happened.length ? total / happened.length : 0,
    peak: best?.peak ?? 0,
    peakAt: best && best.peak > 0 ? new Date(best.date.getTime() + best.peakSlot * 15 * 60 * 1000) : null,
    prevPeak: Math.max(0, ...happened.map((d) => d.compare.peak)),
    dwellMin: total ? dwellWeighted / total : 0,
    prevDwellMin: prevDwellCount ? prevDwellWeighted / prevDwellCount : 0,
    hours,
    busiest,
    busiestDay,
    hasData: total > 0,
    hasCompare: prevTotal > 0,
  };
}

/** Moves a report's anchor one period back or forward. */
export function shiftAnchor(kind: ReportKind, anchor: Date, steps: number) {
  return addDays(anchor, steps * (kind === "daily" ? 1 : 7));
}

/** Whether a later period exists yet, so "next" can be disabled. */
export function hasNext(kind: ReportKind, anchor: Date, now: Date) {
  const next = reportRange(kind, shiftAnchor(kind, anchor, 1))[0];
  return midnight(next).getTime() <= midnight(now).getTime();
}

export const daysBetween = (a: Date, b: Date) => Math.round((midnight(b).getTime() - midnight(a).getTime()) / DAY_MS);

const hourName = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? "PM" : "AM"}`;
const dateName = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

/** The report as CSV: a summary block, then busy hours, then each day. */
export function reportCsv(r: Report, o: { site: string; countLabel: string; dwellLabel: string; alerts: number }): string {
  const rows: (string | number)[][] = [];
  const pct = (v: number | null) => (v === null ? "" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`);
  rows.push(["Report", r.kind === "daily" ? "Daily summary" : "Weekly summary"]);
  rows.push(["Site", o.site]);
  rows.push(["Period", r.kind === "daily" ? dateName(r.start) : `${dateName(r.start)} to ${dateName(r.end)}`]);
  if (r.inProgress) rows.push(["Note", "Period still in progress. Last week is compared up to the same time."]);
  rows.push([]);
  rows.push(["Metric", "This period", "Same period last week", "Change"]);
  rows.push([`Total ${o.countLabel.toLowerCase()}`, r.total, r.prevTotal, pct(r.change)]);
  rows.push(["Peak inside at once", r.peak, r.prevPeak, ""]);
  rows.push([`${o.dwellLabel} (min)`, r.dwellMin.toFixed(1), r.prevDwellMin.toFixed(1), ""]);
  if (r.kind === "weekly") rows.push(["Average per day", Math.round(r.avgPerDay), "", ""]);
  rows.push(["Alerts", o.alerts, "", ""]);
  rows.push([]);
  rows.push(["Hour", o.countLabel, "Last week"]);
  for (const h of r.hours) rows.push([hourName(h.hour), h.value, h.compare]);
  if (r.kind === "weekly") {
    rows.push([]);
    rows.push(["Date", o.countLabel, "Last week", "Peak", `${o.dwellLabel} (min)`]);
    for (const d of r.days) rows.push([dateName(d.date), d.happened ? d.total : "", d.happened ? d.compare.total : "", d.happened ? d.peak : "", d.happened ? d.dwellMin.toFixed(1) : ""]);
  }
  return rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
}
