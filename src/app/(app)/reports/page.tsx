"use client";

import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Download, FileText, Minus, Printer, CalendarClock, Trophy, BarChart3 } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DailyBars, DataTable } from "@/components/charts/charts";
import { Button, PageHeader, Panel, Segmented } from "@/components/ui/primitives";
import { useEngine } from "@/engine";
import { cn, fmtDwell, fmtHour, fmtNum, fmtSlot } from "@/lib/format";
import { buildReport, hasNext, reportCsv, shiftAnchor, type Report, type ReportKind } from "@/reports/report";

const longDate = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const shortDate = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const fileDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const weekday = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long" });

function periodName(r: Report) {
  if (r.kind === "daily") return longDate(r.start);
  const sameYear = r.start.getFullYear() === r.end.getFullYear();
  return `${shortDate(r.start)} – ${shortDate(r.end)}${sameYear ? `, ${r.end.getFullYear()}` : ""}`;
}

function Change({ value, label }: { value: number | null; label: string }) {
  if (value === null) return <p className="mt-1 text-xs text-muted">Nothing to compare with yet</p>;
  const Icon = value > 0.5 ? ArrowUpRight : value < -0.5 ? ArrowDownRight : Minus;
  return (
    <p className="mt-1 flex items-center gap-1 text-xs text-muted">
      <Icon size={13} aria-hidden />
      <span>
        <span className="font-medium text-ink tnum">
          {value > 0 ? "+" : ""}
          {value.toFixed(1)}%
        </span>{" "}
        {label}
      </span>
    </p>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="min-w-0 bg-surface p-4 break-inside-avoid">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-[-0.02em] tnum">{value}</p>
      {children}
    </div>
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Prints the report in the light theme, which is what most people expect on paper and in a PDF.
 * The file name the browser suggests comes from the page title, so that's set for the moment too.
 */
function printReport(title: string) {
  const root = document.documentElement;
  const theme = root.dataset.theme;
  const pageTitle = document.title;
  root.dataset.theme = "light";
  document.title = title;
  const restore = () => {
    if (theme) root.dataset.theme = theme;
    document.title = pageTitle;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  window.print();
}

export default function ReportsPage() {
  const e = useEngine();
  const [kind, setKind] = useState<ReportKind>("weekly");
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<"chart" | "table">("chart");
  const isLive = e.mode === "live";
  // Reports change when the period or the day's data does, not on every tick.
  const minute = Math.floor(e.now / 60000);
  const days = e.daysWithData();
  useEffect(() => setOffset(0), [e.mode]);

  const nowDate = new Date(minute * 60000);
  const anchor = shiftAnchor(kind, nowDate, offset);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const report = useMemo(() => buildReport(kind, anchor, nowDate, (d) => e.dayRecord(d)), [kind, offset, minute, e.mode, days]);

  const countLabel = e.countLabel.replace(" today", "");
  const dwellLabel = isLive ? "Average time in view" : "Average visit";
  const startMs = report.start.getTime();
  const endMs = report.end.getTime() + 24 * 60 * 60 * 1000;
  const alerts = e.alerts.filter((a) => a.at >= startMs && a.at < endMs);
  const compareName = report.kind === "daily" ? `last ${weekday(report.start)}` : "the week before";
  const canNext = hasNext(kind, anchor, nowDate);
  const fileBase = `${e.site.name.replace(/[^\w-]+/g, "-").toLowerCase()}-${kind}-${fileDate(report.start)}`;

  const exportCsv = () => download(`${fileBase}.csv`, reportCsv(report, { site: e.site.name, countLabel, dwellLabel, alerts: alerts.length }));

  const hourRows = report.hours.map((h) => ({ label: fmtHour(h.hour), value: h.value, compare: h.compare }));
  const dayRows = report.days.filter((d) => d.happened).map((d) => ({ label: d.date.toLocaleDateString("en-US", { weekday: "short", day: "numeric" }), value: d.total, compare: d.compare.total }));
  const busiestTop = report.busiest[0]?.value ?? 0;

  const summary = [
    report.change === null ? null : `${report.change >= 0 ? "Up" : "Down"} ${Math.abs(report.change).toFixed(0)}% on ${compareName}`,
    report.busiest[0] ? `busiest at ${fmtHour(report.busiest[0].hour)}` : null,
    report.busiestDay ? `best day ${weekday(report.busiestDay.date)}` : null,
  ].filter(Boolean);

  return (
    <div className="report">
      <PageHeader
        eyebrow="Overview"
        title="Reports"
        description={isLive ? "Summaries of your real counts. Nothing leaves this browser." : "Summaries of the demo site's simulated counts."}
        actions={
          <span className="flex flex-wrap gap-2 print:hidden">
            <Button onClick={exportCsv} disabled={!report.hasData}>
              <Download size={14} aria-hidden /> Download CSV
            </Button>
            <Button variant="primary" onClick={() => printReport(fileBase)} disabled={!report.hasData}>
              <Printer size={14} aria-hidden /> Save as PDF
            </Button>
          </span>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <Segmented
          label="Report type"
          value={kind}
          onChange={(k) => {
            setKind(k);
            setOffset(0);
          }}
          options={[
            { value: "daily", label: "Daily" },
            { value: "weekly", label: "Weekly" },
          ]}
        />
        <span className="flex items-center gap-1">
          <Button variant="ghost" className="px-2" onClick={() => setOffset(offset - 1)} aria-label={kind === "daily" ? "Previous day" : "Previous week"}>
            <ChevronLeft size={15} aria-hidden />
          </Button>
          <span className="min-w-[13rem] text-center text-sm font-medium tnum">{periodName(report)}</span>
          <Button variant="ghost" className="px-2" onClick={() => setOffset(offset + 1)} disabled={!canNext} aria-label={kind === "daily" ? "Next day" : "Next week"}>
            <ChevronRight size={15} aria-hidden />
          </Button>
        </span>
        {offset !== 0 && (
          <Button variant="ghost" onClick={() => setOffset(0)}>
            {kind === "daily" ? "Today" : "This week"}
          </Button>
        )}
        <Segmented
          label="Chart or table"
          value={view}
          onChange={setView}
          options={[
            { value: "chart", label: "Charts" },
            { value: "table", label: "Tables" },
          ]}
        />
      </div>

      {/* Only on paper and in the PDF: what this is, where from, and when it was made. */}
      <div className="mb-4 hidden border-b border-line pb-3 print:block">
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <FileText size={13} aria-hidden /> AI Tracker Lite · {report.kind === "daily" ? "Daily summary" : "Weekly summary"}
        </p>
        <p className="mt-1 text-xl font-semibold">{e.site.name}</p>
        <p className="text-sm text-muted">
          {periodName(report)}
          {report.inProgress && " (so far)"} · Made {new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
        </p>
        {!isLive && <p className="mt-1 text-xs text-muted">Demo site: all numbers are simulated.</p>}
      </div>

      {!report.hasData ? (
        <div className="rounded-lg border border-dashed border-line-strong p-10 text-center">
          <p className="text-sm font-medium">Nothing counted {kind === "daily" ? "on this day" : "this week"}</p>
          <p className="mt-1 text-sm text-muted">{isLive ? (days === 0 ? "Start a camera and reports fill in as people are counted." : "Try an earlier period, or start a camera.") : "Try another period."}</p>
        </div>
      ) : (
        <>
          {report.inProgress && (
            <p className="mb-3 text-xs text-muted">
              {kind === "daily" ? "Today" : "This week"} isn't over yet, so {compareName} is compared up to the same time.
            </p>
          )}

          <section aria-label="Summary" className="mb-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-4 print:grid-cols-4 [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1 print:[&>*:last-child]:col-span-1">
            <div className="col-span-2 bg-surface p-4 md:col-span-1 print:col-span-1">
              <p className="text-xs text-muted">Total {countLabel.toLowerCase()}</p>
              <p className="mt-1 text-[44px] leading-[48px] font-semibold tracking-[-0.03em] tnum">{fmtNum(report.total)}</p>
              <Change value={report.change} label={`vs. ${compareName}`} />
            </div>
            {kind === "weekly" ? (
              <Stat label="Average per day" value={fmtNum(report.avgPerDay)}>
                <p className="mt-1 truncate text-xs text-muted">{report.busiestDay && `Busiest: ${weekday(report.busiestDay.date)}, ${fmtNum(report.busiestDay.total)}`}</p>
              </Stat>
            ) : (
              <Stat label="Busiest hour" value={report.busiest[0] ? fmtHour(report.busiest[0].hour) : "–"}>
                <p className="mt-1 truncate text-xs text-muted">{report.busiest[0] && `${fmtNum(report.busiest[0].value)} ${countLabel.toLowerCase()}`}</p>
              </Stat>
            )}
            <Stat label="Most inside at once" value={fmtNum(report.peak)}>
              <p className="mt-1 truncate text-xs text-muted">
                {report.peakAt && `${kind === "weekly" ? `${weekday(report.peakAt)} ` : ""}${fmtSlot(report.peakAt.getHours() * 4 + Math.floor(report.peakAt.getMinutes() / 15))}`}
                {report.hasCompare && `, ${compareName} ${fmtNum(report.prevPeak)}`}
              </p>
            </Stat>
            <Stat label={dwellLabel} value={fmtDwell(report.dwellMin)}>
              <p className="mt-1 truncate text-xs text-muted">
                {alerts.length} {alerts.length === 1 ? "alert" : "alerts"}
                {report.prevDwellMin > 0 && `, ${compareName} ${fmtDwell(report.prevDwellMin)}`}
              </p>
            </Stat>
          </section>

          {summary.length > 0 && (
            <p className="mb-3 rounded-lg border border-line bg-surface px-4 py-3 text-sm break-inside-avoid">
              <span className="font-medium">In short: </span>
              {summary.join(", ")}.
            </p>
          )}

          <div className="mb-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px] print:grid-cols-1">
            <Panel icon={<CalendarClock />} title="Busy hours" subtitle={`${countLabel} per hour${kind === "weekly" ? ", whole week" : ""}, against ${compareName}`} bodyClass="p-4" className="break-inside-avoid">
              {view === "table" ? (
                <DataTable columns={["Hour", countLabel, "Last week"]} rows={hourRows.map((r) => [r.label, r.value, r.compare])} />
              ) : (
                <DailyBars rows={hourRows} currentLabel={countLabel} compareLabel={kind === "daily" ? `Last ${weekday(report.start)}` : "Week before"} height={240} />
              )}
            </Panel>
            <Panel icon={<Trophy />} title="Top 3 hours" className="break-inside-avoid">
              <ol className="space-y-3 p-4">
                {report.busiest.map((h, i) => (
                  <li key={h.hour}>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                      <span>
                        <span className="mr-2 text-xs text-muted tnum">{i + 1}</span>
                        <span className="font-medium">
                          {fmtHour(h.hour)} – {fmtHour((h.hour + 1) % 24)}
                        </span>
                      </span>
                      <span className="tnum">{fmtNum(h.value)}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-raised print:border print:border-line">
                      <div className={cn("h-full rounded-full bg-accent print:[print-color-adjust:exact]")} style={{ width: `${(h.value / Math.max(1, busiestTop)) * 100}%` }} />
                    </div>
                    {h.compare > 0 && <p className="mt-1 text-xs text-muted">{compareName[0].toUpperCase() + compareName.slice(1)}: {fmtNum(h.compare)}</p>}
                  </li>
                ))}
              </ol>
            </Panel>
          </div>

          {kind === "weekly" && (
            <Panel icon={<BarChart3 />} title="Day by day" subtitle={`${countLabel}, against the week before`} bodyClass="p-4" className="break-inside-avoid">
              {view === "table" ? (
                <DataTable
                  columns={["Day", countLabel, "Week before", "Most inside", dwellLabel]}
                  rows={report.days.filter((d) => d.happened).map((d) => [longDate(d.date), d.total, d.compare.total, d.peak, fmtDwell(d.dwellMin)])}
                />
              ) : (
                <DailyBars rows={dayRows} currentLabel={countLabel} compareLabel="Week before" height={220} />
              )}
            </Panel>
          )}

          <p className="mt-3 text-xs text-muted">
            Counts only. No faces are recognized and no one is identified.
            {isLive && !e.hasLine && " Without an entrance line, people seen stands in for entries."}
          </p>
        </>
      )}
    </div>
  );
}
