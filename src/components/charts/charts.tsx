"use client";

import { useMemo, useState, type ReactNode } from "react";
import { cn, fmtHour, fmtNum } from "@/lib/format";
import { useSize } from "@/components/ui/primitives";

/** A round top for the axis that splits evenly into four whole-number ticks. */
const niceMax = (v: number) => {
  if (v <= 0) return 4;
  const raw = v / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  const nice = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((c) => n <= c) ?? 10;
  return Math.ceil(nice * p) * 4;
};
const compact = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}K` : `${v}`);

export function Sparkline({ data, height = 28, className, label }: { data: number[]; height?: number; className?: string; label?: string }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const path = useMemo(() => {
    if (data.length < 2 || !width) return null;
    const pad = 5;
    const max = Math.max(...data, 1);
    const min = Math.min(...data, 0);
    const x = (i: number) => pad + (i / (data.length - 1)) * (width - pad * 2);
    const y = (v: number) => height - 4 - ((v - min) / Math.max(1, max - min)) * (height - 10);
    return { d: data.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(""), ex: x(data.length - 1), ey: y(data[data.length - 1]) };
  }, [data, width, height]);
  return (
    <div ref={ref} className={cn("w-full", className)} style={{ height }} role="img" aria-label={label ?? `Trend, latest value ${data[data.length - 1]}`}>
      {path && (
        <svg width={width} height={height} aria-hidden className="block overflow-visible">
          <path d={path.d} fill="none" stroke="var(--series-compare)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={path.ex} cy={path.ey} r={6} fill="var(--accent)" opacity={0.2} />
          <circle cx={path.ex} cy={path.ey} r={2.75} fill="var(--accent)" stroke="var(--surface)" strokeWidth={1.5} />
        </svg>
      )}
    </div>
  );
}

function LegendItem({ color, kind, children }: { color: string; kind: "line" | "rect"; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden className={kind === "line" ? "h-0.5 w-3.5 rounded-full" : "h-2.5 w-2.5 rounded-sm"} style={{ background: color }} />
      {children}
    </span>
  );
}

function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const flip = x > width - 170;
  return (
    <div className="pointer-events-none absolute z-10 min-w-40 rounded-lg border border-line-strong bg-[color-mix(in_oklab,var(--raised)_88%,transparent)] px-3 py-2.5 text-xs shadow-pop backdrop-blur-md" style={{ left: flip ? x - 12 : x + 12, top: y, transform: flip ? "translateX(-100%)" : undefined }}>
      {children}
    </div>
  );
}

function TipRow({ color, value, label }: { color: string; value: string; label: string }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: color }} />
      <span className="font-semibold text-ink tnum">{value}</span>
      <span className="text-muted">{label}</span>
    </div>
  );
}

export function OccupancyChart({ today, compare, compareLabel, seriesLabel, slot, capacity, start, end, formatX, ticks, height = 240 }: { today: number[]; compare?: number[]; compareLabel?: string; seriesLabel: string; slot: number; capacity: number | null; start: number; end: number; formatX: (i: number) => string; ticks: { at: number; label: string }[]; height?: number }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { top: 12, right: 14, bottom: 22, left: 34 };
  const plotW = Math.max(10, width - m.left - m.right);
  const plotH = height - m.top - m.bottom;
  const dataMax = Math.max(...(compare ?? []), ...today.slice(start, end + 1));
  // A far-off capacity would flatten the data against the axis, so it only shows when it's in reach.
  const showCapacity = capacity !== null && capacity <= dataMax * 2;
  const yMax = niceMax(showCapacity ? Math.max(capacity, dataMax) : dataMax);
  const x = (s: number) => m.left + ((s - start) / (end - start)) * plotW;
  const y = (v: number) => m.top + plotH - (v / yMax) * plotH;
  const lineOf = (arr: number[], to: number) => {
    let d = "";
    for (let s = start; s <= to; s++) d += `${s === start ? "M" : "L"}${x(s).toFixed(1)} ${y(arr[s]).toFixed(1)}`;
    return d;
  };
  const nowS = Math.min(slot, end);
  const todayLine = lineOf(today, nowS);
  const area = `${todayLine}L${x(nowS).toFixed(1)} ${y(0)}L${x(start).toFixed(1)} ${y(0)}Z`;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * yMax);
  const xTicks = width < 520 ? ticks.filter((_, i) => i % 2 === 0) : ticks;
  const hovered = hover === null ? null : Math.max(start, Math.min(end, hover));

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
        {compare && (
          <>
            <LegendItem color="var(--accent)" kind="line">
              {seriesLabel}
            </LegendItem>
            <LegendItem color="var(--series-compare)" kind="line">
              {compareLabel}
            </LegendItem>
          </>
        )}
      </div>
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`People over time. Now ${today[nowS]}.${compare ? ` ${compareLabel} at this time ${compare[nowS]}.` : ""}`}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setHover(Math.round(((e.clientX - r.left - m.left) / plotW) * (end - start) + start));
            }}
            onPointerLeave={() => setHover(null)}
            className="block touch-pan-y"
          >
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : "2 4"} />
                <text x={m.left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)" className="tnum">
                  {compact(t)}
                </text>
              </g>
            ))}
            {xTicks.map((tick) => (
              <text key={tick.at} x={x(tick.at)} y={height - 5} textAnchor={tick.at === start ? "start" : tick.at === end ? "end" : "middle"} fontSize={11} fill="var(--muted)">
                {tick.label}
              </text>
            ))}
            {showCapacity && (
              <g>
                <line x1={m.left} x2={width - m.right} y1={y(capacity)} y2={y(capacity)} stroke="var(--warn)" strokeOpacity={0.5} strokeDasharray="4 4" />
                <text x={width - m.right} y={y(capacity) + (y(capacity) < m.top + 14 ? 14 : -5)} textAnchor="end" fontSize={11} fill="var(--muted)">
                  Capacity {capacity}
                </text>
              </g>
            )}
            {compare && <path d={lineOf(compare, end)} fill="none" stroke="var(--series-compare)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
            <defs>
              <linearGradient id="occ-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--accent)" stopOpacity={0.28} />
                <stop offset="1" stopColor="var(--accent)" stopOpacity={0} />
              </linearGradient>
              <filter id="occ-glow" x="-10%" y="-30%" width="120%" height="160%">
                <feGaussianBlur stdDeviation="3" />
              </filter>
            </defs>
            <path d={area} fill="url(#occ-area)" />
            <path d={todayLine} fill="none" stroke="var(--accent)" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" opacity={0.45} filter="url(#occ-glow)" />
            <path d={todayLine} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={x(nowS)} cy={y(today[nowS])} r={9} fill="var(--accent)" opacity={0.18} className="animate-ping [transform-box:fill-box] [transform-origin:center]" />
            <circle cx={x(nowS)} cy={y(today[nowS])} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
            {hovered !== null && (
              <g>
                <line x1={x(hovered)} x2={x(hovered)} y1={m.top} y2={m.top + plotH} stroke="var(--muted)" strokeOpacity={0.5} strokeDasharray="3 3" />
                {hovered <= nowS && <circle cx={x(hovered)} cy={y(today[hovered])} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />}
                {compare && <circle cx={x(hovered)} cy={y(compare[hovered])} r={4} fill="var(--series-compare)" stroke="var(--surface)" strokeWidth={2} />}
              </g>
            )}
          </svg>
        )}
        {hovered !== null && (
          <Tip x={x(hovered)} y={m.top} width={width}>
            <div className="mb-1 text-muted">{formatX(hovered)}</div>
            {hovered <= nowS && <TipRow color="var(--accent)" value={fmtNum(today[hovered])} label={seriesLabel.toLowerCase()} />}
            {compare && compareLabel && <TipRow color="var(--series-compare)" value={fmtNum(compare[hovered])} label={compareLabel.toLowerCase()} />}
          </Tip>
        )}
      </div>
    </div>
  );
}

export function DailyBars({ rows, height = 240, currentLabel, compareLabel }: { rows: { label: string; value: number; compare: number }[]; height?: number; currentLabel: string; compareLabel: string }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { top: 12, right: 8, bottom: 22, left: 40 };
  const plotW = Math.max(10, width - m.left - m.right);
  const plotH = height - m.top - m.bottom;
  const yMax = niceMax(Math.max(...rows.map((r) => Math.max(r.value, r.compare))));
  const band = plotW / rows.length;
  const barW = Math.min(24, Math.max(3, band - 2));
  const y = (v: number) => m.top + plotH - (v / yMax) * plotH;
  const every = Math.ceil(rows.length / Math.max(2, Math.floor(plotW / 64)));
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
        <LegendItem color="var(--accent)" kind="rect">
          {currentLabel}
        </LegendItem>
        <LegendItem color="var(--series-compare)" kind="line">
          {compareLabel}
        </LegendItem>
      </div>
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} className="block" role="img" aria-label={`${currentLabel} by day`}>
              <defs>
                <linearGradient id="bar-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--accent)" />
                  <stop offset="1" stopColor="var(--accent)" stopOpacity={0.45} />
                </linearGradient>
              </defs>
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <line x1={m.left} x2={width - m.right} y1={y(t * yMax)} y2={y(t * yMax)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : "2 4"} />
                <text x={m.left - 8} y={y(t * yMax) + 4} textAnchor="end" fontSize={11} fill="var(--muted)" className="tnum">
                  {compact(t * yMax)}
                </text>
              </g>
            ))}
            {rows.map((r, i) => {
              const cx = m.left + band * i + band / 2;
              const top = y(r.value);
              const h = y(0) - top;
              const rr = Math.min(4, barW / 2, h);
              return (
                <g key={r.label + i}>
                  <path d={`M${cx - barW / 2} ${y(0)}V${top + rr}Q${cx - barW / 2} ${top} ${cx - barW / 2 + rr} ${top}H${cx + barW / 2 - rr}Q${cx + barW / 2} ${top} ${cx + barW / 2} ${top + rr}V${y(0)}Z`} fill="url(#bar-grad)" opacity={hover === null || hover === i ? 1 : 0.5} />
                  <line x1={cx - barW / 2 - 1} x2={cx + barW / 2 + 1} y1={y(r.compare)} y2={y(r.compare)} stroke="var(--series-compare)" strokeWidth={2} strokeLinecap="round" />
                  {i % every === 0 && (
                    <text x={cx} y={height - 5} textAnchor="middle" fontSize={11} fill="var(--muted)">
                      {r.label}
                    </text>
                  )}
                  <rect
                    x={m.left + band * i}
                    y={m.top}
                    width={band}
                    height={plotH + m.bottom}
                    fill="transparent"
                    tabIndex={0}
                    aria-label={`${r.label}: ${fmtNum(r.value)}. ${compareLabel}: ${fmtNum(r.compare)}.`}
                    onPointerEnter={() => setHover(i)}
                    onPointerLeave={() => setHover(null)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    className="outline-none"
                  />
                </g>
              );
            })}
          </svg>
        )}
        {hover !== null && rows[hover] && (
          <Tip x={m.left + band * hover + band / 2} y={m.top} width={width}>
            <div className="mb-1 text-muted">{rows[hover].label}</div>
            <TipRow color="var(--accent)" value={fmtNum(rows[hover].value)} label={currentLabel.toLowerCase()} />
            <TipRow color="var(--series-compare)" value={fmtNum(rows[hover].compare)} label={compareLabel.toLowerCase()} />
          </Tip>
        )}
      </div>
    </div>
  );
}

export function Histogram({ labels, values, unit, height = 180 }: { labels: string[]; values: number[]; unit: string; height?: number }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { top: 18, bottom: 20 };
  const plotH = height - m.top - m.bottom;
  const max = Math.max(...values, 1);
  const total = values.reduce((a, b) => a + b, 0);
  const band = width / Math.max(1, labels.length);
  const barW = Math.min(24, Math.max(4, band - 2));
  const peak = values.indexOf(Math.max(...values));
  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} className="block" role="img" aria-label={`Distribution of ${unit}`}>
          <defs>
            <linearGradient id="dist-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent)" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity={0.45} />
            </linearGradient>
          </defs>
          <line x1={0} x2={width} y1={m.top + plotH} y2={m.top + plotH} stroke="var(--line)" />
          {values.map((v, i) => {
            const h = (v / max) * plotH;
            const cx = band * i + band / 2;
            const top = m.top + plotH - h;
            const rr = Math.min(4, barW / 2, h);
            return (
              <g key={labels[i]}>
                <path d={`M${cx - barW / 2} ${m.top + plotH}V${top + rr}Q${cx - barW / 2} ${top} ${cx - barW / 2 + rr} ${top}H${cx + barW / 2 - rr}Q${cx + barW / 2} ${top} ${cx + barW / 2} ${top + rr}V${m.top + plotH}Z`} fill="url(#dist-grad)" opacity={hover === null || hover === i ? 1 : 0.5} />
                {i === peak && (
                  <text x={cx} y={top - 5} textAnchor="middle" fontSize={11} fill="var(--ink)" className="tnum">
                    {Math.round((v / total) * 100)}%
                  </text>
                )}
                <text x={cx} y={height - 4} textAnchor="middle" fontSize={10.5} fill="var(--muted)">
                  {labels[i]}
                </text>
                <rect x={band * i} y={0} width={band} height={height} fill="transparent" tabIndex={0} aria-label={`${labels[i]} minutes: ${fmtNum(v)} visits`} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} className="outline-none" />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && (
        <Tip x={band * hover + band / 2} y={4} width={width}>
          <div className="mb-1 text-muted">{labels[hover]} min</div>
          <TipRow color="var(--accent)" value={fmtNum(values[hover])} label={`visits, ${Math.round((values[hover] / total) * 100)}%`} />
        </Tip>
      )}
    </div>
  );
}

const HEAT_STEPS = [8, 22, 38, 56, 76, 100];

export function Heatmap({ rows, cols, matrix, currentRow, currentCol, valueLabel }: { rows: string[]; cols: number[]; matrix: number[][]; currentRow: number; currentCol: number; valueLabel: string }) {
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const max = Math.max(...matrix.flat(), 1);
  const color = (v: number) => {
    const step = Math.min(HEAT_STEPS.length - 1, Math.floor((v / max) * HEAT_STEPS.length));
    return `color-mix(in oklab, var(--accent) ${HEAT_STEPS[step]}%, var(--raised))`;
  };
  return (
    <div>
      <div className="overflow-x-auto">
        <div className="relative grid min-w-[520px] gap-[2px]" style={{ gridTemplateColumns: `34px repeat(${cols.length}, minmax(0, 1fr))` }}>
          <span />
          {cols.map((c, i) => (
            <span key={c} className="pb-1 text-center text-2xs text-muted">
              {i % 2 === 0 ? fmtHour(c).replace(" ", "") : ""}
            </span>
          ))}
          {rows.map((row, r) => (
            <div key={row} className="contents">
              <span className="flex items-center text-2xs text-muted">{row}</span>
              {cols.map((col, c) => {
                const v = matrix[r][c];
                const isNow = r === currentRow && c === currentCol;
                return (
                  <button
                    key={col}
                    type="button"
                    aria-label={`${row} ${fmtHour(col)}: ${fmtNum(v)} ${valueLabel}`}
                    onPointerEnter={() => setHover({ r, c })}
                    onPointerLeave={() => setHover(null)}
                    onFocus={() => setHover({ r, c })}
                    onBlur={() => setHover(null)}
                    className={cn("h-6 cursor-default rounded-[3px] transition-[filter] hover:brightness-125", isNow && "ring-2 ring-ink ring-offset-1 ring-offset-surface")}
                    style={{ background: color(v) }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <p className="text-muted">
          {hover ? (
            <>
              <span className="font-semibold text-ink tnum">{fmtNum(matrix[hover.r][hover.c])}</span> {valueLabel}, {rows[hover.r]} at {fmtHour(cols[hover.c])}
            </>
          ) : (
            <>Outlined cell is right now. Hover a cell for its value.</>
          )}
        </p>
        <div className="flex items-center gap-1.5 text-muted" aria-hidden>
          <span>0</span>
          {HEAT_STEPS.map((s) => (
            <span key={s} className="h-2.5 w-4 rounded-[2px]" style={{ background: `color-mix(in oklab, var(--accent) ${s}%, var(--raised))` }} />
          ))}
          <span className="tnum">{fmtNum(max)}</span>
        </div>
      </div>
    </div>
  );
}

/** The table twin every chart gets, so no value depends on hovering or on color. */
export function DataTable({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-surface">
          <tr>
            {columns.map((c, i) => (
              <th key={c} scope="col" className={cn("border-b border-line py-2 pr-4 text-[10.5px] font-semibold tracking-[0.06em] text-muted uppercase", i > 0 && "text-right")}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b border-line transition-colors last:border-0 hover:bg-hover/60">
              {row.map((cell, i) => (
                <td key={i} className={cn("py-2 pr-4 text-ink", i > 0 && "text-right font-mono text-[11.5px] tnum")}>
                  {typeof cell === "number" ? fmtNum(cell) : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
