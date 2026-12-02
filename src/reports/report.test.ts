import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DayRecord } from "../sim/traffic.ts";
import { buildReport, hasNext, reportCsv, reportRange, weekStart } from "./report.ts";

/** A day where `perSlot(s)` people enter in each quarter hour, and occupancy equals entries. */
function day(date: Date, perSlot: (s: number) => number, dwellMin = 10): DayRecord {
  const entries = Array.from({ length: 96 }, (_, s) => perSlot(s));
  const total = entries.reduce((a, b) => a + b, 0);
  return { key: date.toDateString(), date, dow: date.getDay(), entries, exits: entries, occupancy: entries, total, peak: Math.max(...entries), peakSlot: entries.indexOf(Math.max(...entries)), dwellMin, dwell: [] };
}

// Wednesday 12 Nov 2025, 10:00. Last week's Wednesday is 5 Nov.
const NOW = new Date(2025, 10, 12, 10, 0);
const sameDay = (a: Date, y: number, m: number, d: number) => a.getFullYear() === y && a.getMonth() === m && a.getDate() === d;

describe("reports", () => {
  it("covers Monday to Sunday for a weekly report", () => {
    const days = reportRange("weekly", NOW);
    assert.equal(days.length, 7);
    assert.ok(sameDay(days[0], 2025, 10, 10));
    assert.ok(sameDay(days[6], 2025, 10, 16));
    assert.ok(sameDay(weekStart(new Date(2025, 10, 16)), 2025, 10, 10)); // A Sunday belongs to the week before it.
  });

  it("compares a day in progress only up to the same time last week", () => {
    // Two people every quarter hour today, one every quarter hour last week, all day long.
    const getDay = (d: Date) => day(d, () => (sameDay(d, 2025, 10, 12) ? 2 : 1));
    const r = buildReport("daily", NOW, NOW, getDay);
    // 10:00 falls in slot 40, so slots 0 to 40 count.
    assert.equal(r.total, 82);
    assert.equal(r.prevTotal, 41);
    assert.equal(Math.round(r.change!), 100);
    assert.equal(r.inProgress, true);
  });

  it("finds the busiest hours and skips days that haven't happened", () => {
    const getDay = (d: Date) => day(d, (s) => (s >= 48 && s < 52 ? 5 : s >= 36 && s < 40 ? 2 : 0));
    const r = buildReport("weekly", new Date(2025, 10, 10), NOW, getDay);
    // Monday and Tuesday are complete (noon hour 20, 9 AM hour 8). Today only reaches 10:00.
    assert.equal(r.days.filter((d) => d.happened).length, 3);
    assert.equal(r.busiest[0].hour, 12);
    assert.equal(r.busiest[0].value, 40);
    assert.equal(r.busiest[1].hour, 9);
    assert.equal(r.busiest[1].value, 24);
    assert.equal(r.total, 64);
    assert.equal(r.busiestDay?.total, 28);
  });

  it("reports no change when last week is empty", () => {
    const r = buildReport("daily", new Date(2025, 10, 11), NOW, (d) => day(d, () => (sameDay(d, 2025, 10, 11) ? 1 : 0)));
    assert.equal(r.change, null);
    assert.equal(r.hasCompare, false);
    assert.equal(r.inProgress, false);
  });

  it("doesn't offer a period that hasn't started", () => {
    assert.equal(hasNext("daily", NOW, NOW), false);
    assert.equal(hasNext("daily", new Date(2025, 10, 11), NOW), true);
    assert.equal(hasNext("weekly", NOW, NOW), false);
  });

  it("writes a CSV with summary, hours and days", () => {
    const r = buildReport("weekly", new Date(2025, 10, 3), NOW, (d) => day(d, (s) => (s === 50 ? 3 : 0)));
    const csv = reportCsv(r, { site: 'Shop "A"', countLabel: "Entries", dwellLabel: "Average visit", alerts: 2 });
    assert.match(csv, /"Site","Shop ""A"""/);
    assert.match(csv, /"Total entries","21","21","\+0.0%"/);
    assert.match(csv, /"12 PM","21","21"/);
    assert.equal(csv.split("\n").filter((l) => l.startsWith('"Mon') || l.startsWith('"Sun')).length, 2);
  });
});
