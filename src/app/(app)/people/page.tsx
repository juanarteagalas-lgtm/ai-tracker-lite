"use client";

import { ArrowDownRight, ArrowUpRight, Download, Lightbulb, Minus, ShieldCheck, LineChart, CalendarClock, Timer, LayoutGrid, Users } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { DailyBars, DataTable, Heatmap, Histogram, OccupancyChart, Sparkline } from "@/components/charts/charts";
import { occupancyView } from "@/components/charts/occupancyView";
import { Button, LiveNumber, Meter, PageHeader, Panel, Segmented, Tag } from "@/components/ui/primitives";
import { useEngine } from "@/engine";
import { agoText, cn, fmtDate, fmtDwell, fmtHour, fmtNum, fmtSlot, fmtWait, fmtWeekday, pctDelta } from "@/lib/format";
import { HEAT_DAYS, HEAT_HOURS, rangeStats, weekHeatmap, type RangeId } from "@/sim/traffic";

/** How many days a live site needs before each kind of trend means anything. */
const MIN_DAYS_FOR_RANGE = 2;
const MIN_DAYS_FOR_PATTERNS = 7;

function Delta({ cur, prev, label, unit = "%" }: { cur: number; prev: number; label: string; unit?: string }) {
  const d = unit === "%" ? pctDelta(cur, prev) : cur - prev;
  const Icon = d > 0.5 ? ArrowUpRight : d < -0.5 ? ArrowDownRight : Minus;
  return (
    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
      <Icon size={13} aria-hidden />
      <span>
        <span className="font-medium text-ink tnum">
          {d > 0 ? "+" : ""}
          {unit === "%" ? `${d.toFixed(1)}%` : `${Math.round(d)} ${unit}`}
        </span>{" "}
        {label}
      </span>
    </p>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="min-w-0 bg-surface p-4">
      <p className="text-xs text-muted">{label}</p>
      <LiveNumber value={value} className="mt-1 block text-2xl font-semibold tracking-[-0.02em]" />
      {children}
    </div>
  );
}

function Waiting({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted">{children}</p>;
}

function download(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function PeoplePage() {
  const e = useEngine();
  const [range, setRange] = useState<RangeId>("today");
  const [view, setView] = useState<"chart" | "table">("chart");
  const isLive = e.mode === "live";
  const nowDate = new Date(e.now);
  const dayKeyNow = nowDate.toDateString();
  const days = e.daysWithData();
  const getDay = (d: Date) => e.dayRecord(d);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stats = useMemo(() => (range === "today" || days < MIN_DAYS_FOR_RANGE ? null : rangeStats(range, new Date(dayKeyNow), getDay)), [range, dayKeyNow, e.mode, days]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const heat = useMemo(() => weekHeatmap(new Date(dayKeyNow), getDay), [dayKeyNow, e.mode, days]);

  const waitingForDays = range !== "today" && days < MIN_DAYS_FOR_RANGE;
  const hasCompare = e.lastWeek.total > 0;
  const slot = e.slotNow();
  const weekday = fmtWeekday(nowDate);
  const lastWeekEntries = e.lastWeek.entries.slice(0, slot + 1).reduce((a, b) => a + b, 0);
  const todayPeak = Math.max(...e.today.occupancy.slice(0, slot + 1));
  const todayPeakSlot = e.today.occupancy.indexOf(todayPeak);
  const lastWeekPeak = Math.max(...e.lastWeek.occupancy.slice(0, slot + 1));
  const countToday = e.mode === "live" ? e.countToday : e.entries;
  const countLabel = e.countLabel.replace(" today", "");
  const dwellLabel = isLive ? "Average time in view" : "Average visit";

  const heatRow = (nowDate.getDay() + 6) % 7;
  const heatCol = HEAT_HOURS.indexOf(nowDate.getHours());

  const patterns = useMemo(() => {
    let best = { r: 0, c: 0, v: -1 };
    let quiet = { r: 0, c: 0, v: Infinity };
    heat.forEach((row, r) =>
      row.forEach((v, c) => {
        if (v > best.v) best = { r, c, v };
        if (HEAT_HOURS[c] >= 9 && HEAT_HOURS[c] <= 19 && v < quiet.v) quiet = { r, c, v };
      }),
    );
    return { best, quiet };
  }, [heat]);
  const typical = heatCol > 0 ? heat[heatRow][heatCol - 1] : 0;
  const hourSoFar = heatCol >= 0 ? e.today.entries.slice(HEAT_HOURS[heatCol] * 4 - 4, HEAT_HOURS[heatCol] * 4).reduce((a, b) => a + b, 0) : 0;
  const vsTypical = pctDelta(hourSoFar, typical);
  const queueAlerts = e.alerts.filter((a) => a.ruleId === "r-queue").length;
  const enoughForPatterns = days >= MIN_DAYS_FOR_PATTERNS;

  const areas = e.zones.filter((z) => z.kind === "area" && !e.camera(z.cameraId)?.def.draft);

  const rows = stats ? stats.days.map((d, i) => ({ label: fmtDate(d.date), value: d.total, compare: stats.prevDays[i].total })) : [];
  const dwell = stats ? stats.dwell : e.today.dwell;
  const dwellTotal = dwell.reduce((a, b) => a + b, 0);
  const compareName = range === "7d" ? "Previous 7 days" : "Previous 30 days";
  const occupancy = occupancyView(e);

  const insights: ReactNode[] = [];
  if (isLive && !enoughForPatterns) {
    if (e.today.peak > 0) {
      insights.push(
        <>
          The busiest moment so far today was <span className="font-medium">{e.today.peak} {e.today.peak === 1 ? "person" : "people"}</span> at {fmtSlot(e.today.peakSlot)}.
        </>,
      );
    }
    if (e.today.dwellMin > 0) {
      insights.push(
        <>
          People stay in view for about <span className="font-medium">{fmtDwell(e.today.dwellMin)}</span> on average.
        </>,
      );
    }
    insights.push(
      <>
        Patterns like your busiest hour appear after a week of counting. You have <span className="font-medium">{days} of {MIN_DAYS_FOR_PATTERNS} days</span> so far.
      </>,
    );
  } else {
    insights.push(
      <>
        <span className="font-medium">
          {HEAT_DAYS[patterns.best.r]} at {fmtHour(HEAT_HOURS[patterns.best.c])}
        </span>{" "}
        is your busiest hour, averaging {fmtNum(patterns.best.v)} entries.
      </>,
      <>
        <span className="font-medium">
          {HEAT_DAYS[patterns.quiet.r]} at {fmtHour(HEAT_HOURS[patterns.quiet.c])}
        </span>{" "}
        is your quietest daytime hour, a good slot for restocking.
      </>,
    );
    if (heatCol > 0 && typical > 0) {
      insights.push(
        <>
          The last full hour ran <span className="font-medium">{Math.abs(Math.round(vsTypical))}% {vsTypical >= 0 ? "above" : "below"}</span> a typical {weekday}.
        </>,
      );
    }
    if (!isLive) {
      insights.push(
        <>
          The checkout queue passed its limit <span className="font-medium">{queueAlerts} {queueAlerts === 1 ? "time" : "times"}</span> today. Consider opening another lane at peak.
        </>,
      );
    }
  }

  const exportCsv = () => {
    if (stats) {
      download(`people-${range}.csv`, [["Date", countLabel, "Peak", dwellLabel + " (min)", compareName], ...stats.days.map((d, i) => [fmtDate(d.date), d.total, d.peak, Math.round(d.dwellMin), stats.prevDays[i].total])]);
    } else {
      download("people-today.csv", [occupancy.columns, ...occupancy.rows]);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Lens"
        title="People"
        description={
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-ok" aria-hidden /> Anonymous counting. No faces are recognized and no one is identified.
          </span>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented
          label="Date range"
          value={range}
          onChange={setRange}
          options={[
            { value: "today", label: "Today" },
            { value: "7d", label: "Last 7 days" },
            { value: "30d", label: "Last 30 days" },
          ]}
        />
        <Segmented
          label="Chart or table"
          value={view}
          onChange={setView}
          options={[
            { value: "chart", label: "Charts" },
            { value: "table", label: "Tables" },
          ]}
        />
        <Button className="ml-auto" onClick={exportCsv} disabled={waitingForDays}>
          <Download size={14} aria-hidden /> Export CSV
        </Button>
      </div>

      <section aria-label="Summary" className="mb-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-3 xl:grid-cols-[minmax(280px,1.5fr)_1fr_1fr_1fr] [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1">
        {stats ? (
          <>
            <div className="col-span-2 bg-surface p-4 md:col-span-3 xl:col-span-1">
              <p className="text-xs text-muted">Total {countLabel.toLowerCase()}</p>
              <p className="mt-1 text-[56px] leading-[60px] font-semibold tracking-[-0.03em]">{fmtNum(stats.total)}</p>
              {stats.prevTotal > 0 && <Delta cur={stats.total} prev={stats.prevTotal} label={`vs. ${compareName.toLowerCase()}`} />}
            </div>
            <Stat label="Average per day" value={fmtNum(stats.total / stats.days.length)}>
              {stats.prevTotal > 0 && <Delta cur={stats.total} prev={stats.prevTotal} label="vs. previous" />}
            </Stat>
            <Stat label="Peak" value={fmtNum(stats.peak)}>
              <p className="mt-0.5 truncate text-xs text-muted">{stats.peak > 0 && stats.peakAt && `${fmtDate(stats.peakAt)}, ${stats.peakAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`}</p>
            </Stat>
            <Stat label={dwellLabel} value={fmtDwell(stats.dwellMin)}>
              {stats.prevTotal > 0 && <Delta cur={stats.dwellMin} prev={stats.prevDwellMin} label="vs. previous" unit="min" />}
            </Stat>
          </>
        ) : (
          <>
            <div className="col-span-2 bg-surface p-4 md:col-span-3 xl:col-span-1">
              <p className="flex items-center gap-1.5 text-xs text-muted">
                <span className={cn("live-dot", e.onlineCount > 0 ? "text-accent" : "text-muted")} aria-hidden /> {e.insideLabel}
              </p>
              <LiveNumber value={fmtNum(e.inside)} className="mt-1 block text-[56px] leading-[60px] font-semibold tracking-[-0.03em]" />
              {occupancy.capacity !== null ? (
                <>
                  <Meter value={e.inside} max={occupancy.capacity} className="mt-2" />
                  <p className="mt-1.5 text-xs text-muted tnum">
                    {Math.round((e.inside / occupancy.capacity) * 100)}% of {occupancy.capacity} capacity
                  </p>
                </>
              ) : (
                <p className="mt-1 text-xs text-muted">{e.onlineCount > 0 ? "Draw an entrance line to track who's inside" : "Start a camera to begin counting"}</p>
              )}
            </div>
            <Stat label={`${countLabel} so far`} value={fmtNum(countToday)}>
              {hasCompare && <Delta cur={countToday} prev={lastWeekEntries} label={`vs. last ${weekday}`} />}
            </Stat>
            <Stat label="Peak" value={fmtNum(todayPeak)}>
              <p className="mt-0.5 truncate text-xs text-muted">
                {todayPeak > 0 ? `At ${fmtSlot(todayPeakSlot)}` : "Nothing counted yet"}
                {hasCompare && `, last ${weekday} ${fmtNum(lastWeekPeak)}`}
              </p>
            </Stat>
            <Stat label={dwellLabel} value={fmtDwell(e.today.dwellMin)}>
              {hasCompare && e.today.dwellMin > 0 && <Delta cur={e.today.dwellMin} prev={e.lastWeek.dwellMin} label={`vs. last ${weekday}`} unit="min" />}
            </Stat>
          </>
        )}
      </section>

      <div className="mb-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel icon={<LineChart />} title={range === "today" ? occupancy.title : `${countLabel} by day`} bodyClass="p-4">
          {waitingForDays ? (
            <Waiting>Daily trends start once you've counted on a couple of different days.</Waiting>
          ) : stats ? (
            view === "table" ? (
              <DataTable columns={["Date", countLabel, compareName]} rows={rows.map((r) => [r.label, r.value, r.compare])} />
            ) : (
              <DailyBars rows={rows} currentLabel={countLabel} compareLabel={compareName} height={260} />
            )
          ) : view === "table" ? (
            <DataTable columns={occupancy.columns} rows={occupancy.rows} />
          ) : (
            <OccupancyChart {...occupancy} height={260} />
          )}
        </Panel>
        <Panel icon={<Lightbulb />} title="What stands out">
          <ul className="space-y-3 p-4 text-sm">
            {insights.map((text, i) => (
              <li key={i} className="flex gap-2.5">
                <Lightbulb size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-4 py-2.5 text-xs text-muted">Generated from counts only.{e.lastEventAt > 0 && ` Last event ${agoText(e.now - e.lastEventAt)}.`}</p>
        </Panel>
      </div>

      <Queues />

      <div className="mb-3 grid gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel icon={<CalendarClock />} title="Busy hours" subtitle="Average per hour, last 4 weeks" bodyClass="p-4">
          {days < MIN_DAYS_FOR_RANGE ? (
            <Waiting>Your weekly pattern fills in after your first full day of counting.</Waiting>
          ) : view === "table" ? (
            <DataTable columns={["Day", ...HEAT_HOURS.map((h) => fmtHour(h).replace(" ", ""))]} rows={HEAT_DAYS.map((d, r) => [d, ...heat[r]])} />
          ) : (
            <Heatmap rows={HEAT_DAYS} cols={HEAT_HOURS} matrix={heat} currentRow={heatRow} currentCol={heatCol} valueLabel="per hour" />
          )}
        </Panel>
        <Panel icon={<Timer />} title={isLive ? "How long people stay in view" : "How long people stay"} subtitle={stats ? `${range === "7d" ? "Last 7 days" : "Last 30 days"}` : "Today"} bodyClass="p-4">
          {dwellTotal === 0 ? (
            <Waiting>Measured when someone leaves the camera's view.</Waiting>
          ) : view === "table" ? (
            <DataTable columns={["Time in view", "Visits"]} rows={e.dwellBins.map((b, i) => [b, dwell[i]])} />
          ) : (
            <Histogram labels={e.dwellBins} values={dwell} unit="visit length" height={190} />
          )}
        </Panel>
      </div>

      <Panel icon={<LayoutGrid />} title="Zones" subtitle="Live counts from each camera's zones">
        {areas.length === 0 ? (
          <p className="p-4 text-sm text-muted">No area zones yet. Open a camera and draw one to count who's inside it.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead>
                <tr className="text-xs text-muted">
                  <th scope="col" className="px-4 py-2 font-medium">Zone</th>
                  <th scope="col" className="px-4 py-2 font-medium">Camera</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Now</th>
                  <th scope="col" className="w-44 px-4 py-2 font-medium">Capacity</th>
                  <th scope="col" className="w-40 px-4 py-2 font-medium">Last 10 min</th>
                </tr>
              </thead>
              <tbody>
                {areas.map((z) => {
                  const cam = e.camera(z.cameraId);
                  return (
                    <tr key={z.id} className="border-t border-line">
                      <td className="px-4 py-2">
                        <span className="flex items-center gap-2 font-medium">
                          {z.name}
                          {z.restricted && <Tag>Restricted</Tag>}
                          {z.queue && <Tag>Queue</Tag>}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-muted">{cam?.def.name}</td>
                      <td className={cn("px-4 py-2 text-right font-semibold tnum", cam?.offline && "text-muted")}>{cam?.offline ? "–" : z.count}</td>
                      <td className="px-4 py-2">{z.capacity ? <Meter value={z.count} max={z.capacity} /> : <span className="text-xs text-muted">Not set</span>}</td>
                      <td className="px-4 py-1">
                        <Sparkline data={z.series.slice(-30)} label={`${z.name} trend`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

/** Live queue length and wait times for every zone marked as a queue. */
function Queues() {
  const e = useEngine();
  const queues = e.queueZones;
  if (queues.length === 0) {
    if (e.mode !== "live") return null;
    return (
      <Panel icon={<Users />} title="Queues" className="mb-3">
        <p className="p-4 text-sm text-muted">To see queue length and wait times, open a camera, draw an area over the line, and turn on Queue for it.</p>
      </Panel>
    );
  }
  return (
    <Panel icon={<Users />} title="Queues" subtitle="Wait times from the last 30 minutes, measured while this app is open" className="mb-3">
      <div className="divide-y divide-line">
        {queues.map((z) => {
          const cam = e.camera(z.cameraId);
          const s = e.queueStats(z.id);
          const off = !cam || cam.offline;
          const long = z.capacity ? z.count > z.capacity : false;
          return (
            <div key={z.id} className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3 xl:grid-cols-[minmax(180px,1.2fr)_repeat(4,minmax(0,1fr))_minmax(140px,1fr)]">
              <div className="col-span-2 bg-surface p-4 sm:col-span-3 xl:col-span-1">
                <p className="font-medium">{z.name}</p>
                <p className="text-xs text-muted">{cam?.def.name}</p>
              </div>
              <div className="bg-surface p-4">
                <p className="text-xs text-muted">In line now</p>
                <LiveNumber value={off ? "–" : fmtNum(z.count)} className={cn("mt-1 block text-2xl font-semibold tracking-[-0.02em]", long && "text-warn")} />
                {z.capacity ? <p className="text-xs text-muted tnum">Limit {z.capacity}</p> : null}
              </div>
              <div className="bg-surface p-4">
                <p className="text-xs text-muted">Wait if you join now</p>
                <LiveNumber value={off ? "–" : fmtWait(s.expectedWait)} className="mt-1 block text-2xl font-semibold tracking-[-0.02em]" />
                <p className="text-xs text-muted">Estimated</p>
              </div>
              <div className="bg-surface p-4">
                <p className="text-xs text-muted">Average wait</p>
                <LiveNumber value={fmtWait(s.avgWait)} className="mt-1 block text-2xl font-semibold tracking-[-0.02em]" />
                <p className="text-xs text-muted tnum">{s.served} through the line</p>
              </div>
              <div className="bg-surface p-4">
                <p className="text-xs text-muted">Longest wait now</p>
                <LiveNumber value={off || s.waiting === 0 ? "–" : fmtWait(s.longestNow)} className="mt-1 block text-2xl font-semibold tracking-[-0.02em]" />
                <p className="text-xs text-muted tnum">{s.waiting} waiting 4 s or more</p>
              </div>
              <div className="col-span-2 flex flex-col justify-center bg-surface p-4 sm:col-span-1">
                <p className="mb-1 text-xs text-muted">Length, last 10 min</p>
                <Sparkline data={z.series.slice(-60)} label={`${z.name} length trend`} />
              </div>
            </div>
          );
        })}
      </div>
      {queues.some((z) => e.queueStats(z.id).avgWait === null) && <p className="border-t border-line px-4 py-2.5 text-xs text-muted">Wait times appear once someone has finished queuing. Anyone in the zone for under 4 seconds counts as walking past.</p>}
    </Panel>
  );
}
