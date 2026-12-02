import type { AnyEngine } from "@/engine";
import { fmtHour, fmtSlot, fmtTime, fmtWeekday } from "@/lib/format";

export type OccupancyView = {
  title: string;
  today: number[];
  compare?: number[];
  compareLabel?: string;
  seriesLabel: string;
  slot: number;
  start: number;
  end: number;
  capacity: number | null;
  formatX: (i: number) => string;
  ticks: { at: number; label: string }[];
  columns: string[];
  rows: (string | number)[][];
};

function tableOf(v: Omit<OccupancyView, "columns" | "rows">, from: number): Pick<OccupancyView, "columns" | "rows"> {
  const columns = ["Time", v.seriesLabel, ...(v.compare && v.compareLabel ? [v.compareLabel] : [])];
  const rows: (string | number)[][] = [];
  for (let i = from; i <= v.slot; i++) rows.push([v.formatX(i), v.today[i], ...(v.compare ? [v.compare[i]] : [])]);
  return { columns, rows };
}

/**
 * What the occupancy chart should show right now. A real site that's only just started has
 * nothing to plot across a whole day, so it zooms in to the last hour until there's more.
 */
export function occupancyView(e: AnyEngine): OccupancyView {
  const now = new Date(e.now);
  const slot = e.slotNow();
  const weekday = fmtWeekday(now);

  if (e.mode === "demo") {
    const hours = [8, 10, 12, 14, 16, 18, 20];
    const view = {
      title: "Occupancy today",
      today: e.today.occupancy,
      compare: e.lastWeek.occupancy,
      compareLabel: `Last ${weekday}`,
      seriesLabel: "Today",
      slot,
      start: 26,
      end: 88,
      capacity: e.settings.capacity,
      formatX: fmtSlot,
      ticks: hours.map((h) => ({ at: h * 4, label: fmtHour(h) })),
    };
    return { ...view, ...tableOf(view, 28) };
  }

  const firstActive = e.today.occupancy.findIndex((v) => v > 0);
  const capacity = e.hasLine ? e.settings.capacity : null;

  if (firstActive < 0 || slot - firstActive < 8) {
    const minutes = 60;
    const formatX = (i: number) => fmtTime(e.now - (minutes - i) * 60000);
    const view = {
      title: "People in the last hour",
      today: e.history.lastMinutes(now, minutes),
      seriesLabel: "People",
      slot: minutes,
      start: 0,
      end: minutes,
      capacity,
      formatX,
      ticks: [0, 15, 30, 45, 60].map((at) => ({ at, label: formatX(at) })),
    };
    return { ...view, ...tableOf(view, 0) };
  }

  const start = Math.max(0, Math.min(firstActive - 1, slot - 8));
  const end = Math.min(95, slot + 2);
  const step = Math.max(4, Math.ceil((end - start) / 24) * 4);
  const ticks: OccupancyView["ticks"] = [];
  for (let at = Math.ceil(start / 4) * 4; at <= end; at += step) ticks.push({ at, label: fmtHour(at / 4) });
  const hasCompare = e.lastWeek.total > 0;
  const view = {
    title: "People through the day",
    today: e.today.occupancy,
    compare: hasCompare ? e.lastWeek.occupancy : undefined,
    compareLabel: hasCompare ? `Last ${weekday}` : undefined,
    seriesLabel: "Today",
    slot,
    start,
    end,
    capacity,
    formatX: fmtSlot,
    ticks,
  };
  return { ...view, ...tableOf(view, start) };
}
