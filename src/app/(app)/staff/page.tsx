"use client";

import { AlertTriangle, CheckCircle2, Clock, Coffee, Gauge, Pipette, Shirt, ShieldCheck, Timer, UserCheck, Users } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { STAFF_COLOR } from "@/components/camera/CameraFeed";
import { Button, inputClass, LiveNumber, PageHeader, Panel, useSize } from "@/components/ui/primitives";
import { useEngine } from "@/engine";
import type { LiveEngine } from "@/engine/live";
import { cn, fmtNum, fmtSlot } from "@/lib/format";
import { DEFAULT_TOLERANCE } from "@/staff/uniform";

const fmtRatio = (v: number | null) => (v === null ? "–" : Number.isFinite(v) ? `${Math.round(v)}` : "No staff");
const fmtMinutes = (s: number) => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);

function useTarget() {
  const e = useEngine();
  return e.rules.find((r) => r.kind === "staff_ratio")?.threshold ?? 30;
}

function Kpis() {
  const e = useEngine();
  const target = useTarget();
  const ratio = e.customersPerStaff;
  const over = ratio !== null && ratio > target;
  const busy = e.staffLog.busyShare;
  const cell = "relative min-w-0 bg-surface p-4 lg:p-5";
  const stat = (label: string, Icon: typeof Clock, value: string, sub: string, tone?: "warn" | "ok") => (
    <div className={cell}>
      <div className="flex items-center justify-between gap-2">
        <p className="kicker truncate">{label}</p>
        <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-md border border-line bg-raised", tone === "warn" ? "text-warn" : tone === "ok" ? "text-ok" : "text-muted")}>
          <Icon size={13} aria-hidden />
        </span>
      </div>
      <LiveNumber value={value} className="mt-2.5 block text-[28px] leading-8 font-semibold tracking-[-0.035em]" />
      <p className="mt-1 truncate text-xs text-muted">{sub}</p>
    </div>
  );
  return (
    <section aria-label="Staffing at a glance" className="sheen grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line shadow-card md:grid-cols-4 xl:grid-cols-[minmax(300px,1.6fr)_1fr_1fr_1fr_1fr]">
      <div className="relative col-span-2 overflow-hidden bg-[radial-gradient(420px_220px_at_0%_0%,color-mix(in_oklab,var(--accent-2)_16%,transparent),transparent_70%),var(--surface)] p-5 md:col-span-4 lg:p-6 xl:col-span-1">
        <p className="kicker flex items-center gap-2">
          <span className="live-dot" style={{ color: STAFF_COLOR }} aria-hidden /> Staff on camera now
        </p>
        <div className="mt-1 flex flex-wrap items-end gap-x-3">
          <LiveNumber value={`${e.staffNow.staff}`} className="text-[60px] leading-[64px] font-semibold tracking-[-0.045em]" />
          <p className="pb-2.5 text-xs text-muted">
            with <span className="font-medium text-ink tnum">{fmtNum(e.inside)}</span> customers on site
          </p>
        </div>
        <div className="mt-3 flex h-2 gap-[3px]" aria-hidden>
          {Array.from({ length: Math.max(8, e.staffNow.staff) }, (_, i) => (
            <span key={i} className="flex-1 rounded-full" style={{ background: i < e.staffNow.staff ? STAFF_COLOR : "var(--raised)" }} />
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Only people in view of a camera are counted</p>
      </div>
      {stat("Customers per staff", Gauge, fmtRatio(ratio), over ? `Above your limit of ${target}` : `Your limit is ${target}`, over ? "warn" : "ok")}
      {stat("Staff hours today", Clock, e.staffLog.staffHours.toFixed(1), "Time staff spent on camera")}
      {stat("With customers", Users, busy === null ? "–" : `${Math.round(busy * 100)}%`, "Of staff time, customers in view")}
      {stat("Queues unattended", Timer, fmtMinutes(e.staffLog.unattendedSeconds), "Today, people waiting with no staff", e.staffLog.unattendedSeconds > 120 ? "warn" : undefined)}
    </section>
  );
}

/** Customers per staff member through the day, over the staff on camera in each 15 minutes. */
function StaffingChart({ height = 280 }: { height?: number }) {
  const e = useEngine();
  const target = useTarget();
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  const now = e.slotNow();
  const first = e.staffLog.day.observed.findIndex((o) => o > 0);
  const start = first < 0 ? Math.max(0, now - 8) : Math.min(first, now);
  const end = Math.max(now + 1, Math.min(96, start + 24));
  const ratios = useMemo(() => e.staffLog.ratios(e.today.occupancy, now), [e, now, e.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const staff = Array.from({ length: now + 1 }, (_, i) => e.staffLog.staffAt(i));
  const m = { top: 14, right: 12, left: 36, bottom: 22 };
  const plotW = Math.max(1, width - m.left - m.right);
  const topH = (height - m.top - m.bottom) * 0.64;
  const gap = 18;
  const barH = height - m.top - m.bottom - topH - gap;
  const band = plotW / (end - start);
  const x = (slot: number) => m.left + (slot - start + 0.5) * band;
  const finite = ratios.filter((r): r is number => r !== null && Number.isFinite(r));
  const rMax = Math.max(target * 1.4, ...finite) * 1.05;
  const y = (v: number) => m.top + topH - (Math.min(v, rMax) / rMax) * topH;
  const sMax = Math.max(4, ...staff.map((s) => s ?? 0));
  const barTop = m.top + topH + gap;
  let line = "";
  ratios.forEach((r, i) => {
    if (i < start || r === null || !Number.isFinite(r)) return;
    line += `${line ? "L" : "M"}${x(i).toFixed(1)} ${y(r).toFixed(1)}`;
  });
  const ticks: number[] = [];
  for (let s = Math.ceil(start / 8) * 8; s < end; s += 8) ticks.push(s);
  const hr = hover !== null ? ratios[hover] : null;
  const hs = hover !== null ? staff[hover] : null;

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          className="block touch-pan-y"
          role="img"
          aria-label="Customers per staff member through the day, with staff on camera"
          onPointerMove={(ev) => {
            const bx = ev.currentTarget.getBoundingClientRect().left;
            const s = Math.floor((ev.clientX - bx - m.left) / band) + start;
            setHover(s >= start && s <= now ? s : null);
          }}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <linearGradient id={`${gid}-bar`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={STAFF_COLOR} />
              <stop offset="1" stopColor={STAFF_COLOR} stopOpacity={0.4} />
            </linearGradient>
          </defs>
          {/* Understaffed slots get a warning wash behind them. */}
          {ratios.map((r, i) =>
            i >= start && r !== null && r > target ? <rect key={`o${i}`} x={x(i) - band / 2} y={m.top} width={band} height={topH} fill="var(--warn)" opacity={0.09} /> : null,
          )}
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line x1={m.left} x2={m.left + plotW} y1={y(rMax * t)} y2={y(rMax * t)} stroke="var(--line)" strokeDasharray={t ? "2 4" : undefined} />
              <text x={m.left - 8} y={y(rMax * t) + 4} textAnchor="end" fontSize={10.5} fill="var(--muted)" className="tnum">
                {Math.round(rMax * t)}
              </text>
            </g>
          ))}
          <line x1={m.left} x2={m.left + plotW} y1={y(target)} y2={y(target)} stroke="var(--warn)" strokeOpacity={0.75} strokeDasharray="4 4" />
          <text x={m.left + plotW} y={y(target) - 5} textAnchor="end" fontSize={10.5} fill="var(--warn)">
            Limit {target} per staff
          </text>
          {line && <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
          <text x={m.left} y={barTop - 5} fontSize={10.5} fill="var(--muted)">
            Staff on camera
          </text>
          {staff.map((s, i) => {
            if (i < start || s === null) return null;
            const h = (s / sMax) * barH;
            return <rect key={`s${i}`} x={x(i) - band * 0.34} y={barTop + barH - h} width={band * 0.68} height={Math.max(1, h)} rx={2} fill={`url(#${gid}-bar)`} opacity={hover === null || hover === i ? 1 : 0.5} />;
          })}
          {ticks.map((t) => (
            <text key={t} x={x(t) - band / 2} y={height - 5} textAnchor="middle" fontSize={10.5} fill="var(--muted)">
              {fmtSlot(t).replace(":00", "")}
            </text>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={m.top} y2={barTop + barH} stroke="var(--muted)" strokeOpacity={0.5} strokeDasharray="3 3" />}
          {hover !== null && hr !== null && Number.isFinite(hr) && <circle cx={x(hover)} cy={y(hr)} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />}
        </svg>
      )}
      {hover !== null && (
        <div className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-lg border border-line-strong bg-[color-mix(in_oklab,var(--raised)_90%,transparent)] px-3 py-2 text-xs shadow-pop backdrop-blur-md" style={{ left: Math.min(x(hover) + 12, width - 190) }}>
          <p className="mb-1 text-muted">
            {fmtSlot(hover)} – {fmtSlot(hover + 1)}
          </p>
          <p>
            <span className="font-semibold tnum">{fmtRatio(hr)}</span> <span className="text-muted">customers per staff</span>
          </p>
          <p>
            <span className="font-semibold tnum">{hs === null ? "–" : hs.toFixed(1)}</span> <span className="text-muted">staff on camera, on average</span>
          </p>
          <p>
            <span className="font-semibold tnum">{fmtNum(e.today.occupancy[hover] ?? 0)}</span> <span className="text-muted">customers on site</span>
          </p>
        </div>
      )}
      {finite.length === 0 && <p className="absolute inset-0 grid place-items-center text-sm text-muted">Fills in as the day goes on</p>}
    </div>
  );
}

function Gaps() {
  const e = useEngine();
  const target = useTarget();
  const gaps = e.staffLog.gaps(e.today.occupancy, e.slotNow(), target).slice(0, 6);
  return (
    <Panel icon={<AlertTriangle />} title="Coverage gaps today" subtitle="When the team was stretched" className="flex min-h-0 flex-col" bodyClass="min-h-0 flex-1 overflow-y-auto">
      {gaps.length === 0 ? (
        <p className="flex items-center gap-2 p-4 text-sm text-muted">
          <CheckCircle2 size={15} className="text-ok" aria-hidden /> No gaps so far today.
        </p>
      ) : (
        <ul className="p-1.5">
          {gaps.map((g) => (
            <li key={`${g.kind}${g.from}`} className="flex items-start gap-3 rounded-md px-2.5 py-2.5">
              <span className={cn("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full", g.kind === "understaffed" ? "bg-warn-soft text-warn" : "bg-crit-soft text-crit")}>{g.kind === "understaffed" ? <Users size={13} aria-hidden /> : <Coffee size={13} aria-hidden />}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{g.kind === "understaffed" ? "Understaffed" : "Queue left unattended"}</span>
                <span className="block text-xs text-muted tnum">
                  {fmtSlot(g.from)} – {fmtSlot(g.to)} · {g.kind === "understaffed" ? `up to ${Math.round(g.worst)} customers per staff` : `${fmtMinutes(g.worst)} with nobody serving`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ByCamera() {
  const e = useEngine();
  const cams = e.visibleCameras.filter((c) => c.def.lenses.includes("people"));
  return (
    <Panel icon={<UserCheck />} title="By area" subtitle="Who's on each camera right now">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="text-[10.5px] font-semibold tracking-[0.06em] text-muted uppercase">
              <th scope="col" className="py-2.5 pr-3 pl-4 font-semibold">Camera</th>
              <th scope="col" className="py-2.5 pr-3 text-right font-semibold">Staff</th>
              <th scope="col" className="py-2.5 pr-3 text-right font-semibold">Customers</th>
              <th scope="col" className="py-2.5 pr-4 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {cams.map((c) => {
              const now = e.staffNow.cams.get(c.def.id);
              const unattended = e.zonesFor(c.def.id).some((z) => e.staffNow.unattended.includes(z.id));
              const status = c.offline ? { label: "Not running", cls: "text-muted" } : unattended ? { label: "Queue unattended", cls: "text-crit" } : !now || (now.staff === 0 && now.customers === 0) ? { label: "Quiet", cls: "text-muted" } : now.staff === 0 ? { label: "No staff", cls: "text-warn" } : { label: "Covered", cls: "text-ok" };
              return (
                <tr key={c.def.id} className="border-t border-line">
                  <td className="py-2.5 pr-3 pl-4">
                    <span className="block truncate font-medium">{c.def.name}</span>
                    <span className="block truncate text-xs text-muted">{c.def.location}</span>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-xs font-semibold tnum" style={{ color: now?.staff ? STAFF_COLOR : undefined }}>
                    {c.offline ? "–" : (now?.staff ?? 0)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-xs tnum">{c.offline ? "–" : (now?.customers ?? 0)}</td>
                  <td className={cn("py-2.5 pr-4 text-xs font-medium", status.cls)}>{status.label}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function UniformPanel() {
  const e = useEngine();
  const u = e.settings.staffUniform;
  const live = e.mode === "live" ? (e as LiveEngine) : null;
  const running = live ? live.visibleCameras.filter((c) => !c.offline && c.def.lenses.includes("people")) : [];
  const [cam, setCam] = useState<string>("");
  const [msg, setMsg] = useState<string | null>(null);
  const camId = running.find((c) => c.def.id === cam)?.def.id ?? running[0]?.def.id ?? "";
  const sample = () => {
    if (!live || !camId) return;
    const color = live.sampleUniform(camId);
    setMsg(color ? "Saved. Staff wearing this color are now counted apart." : "No one in view. Stand in front of the camera in your uniform, then try again.");
  };
  return (
    <Panel icon={<Shirt />} title="Staff uniform" subtitle="How staff are told apart from customers" bodyClass="space-y-4 p-4">
      <div className="flex items-center gap-3">
        <span className="h-12 w-12 shrink-0 rounded-lg shadow-[inset_0_0_0_1px_rgb(255_255_255/0.15),0_4px_14px_-4px_rgb(0_0_0/0.5)]" style={{ background: u?.color ?? "repeating-linear-gradient(45deg, var(--raised) 0 6px, var(--hover) 6px 12px)" }} aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-medium">{u ? (e.mode === "demo" ? "Teal green polo" : "Your uniform") : "Not set yet"}</p>
          <p className="font-mono text-xs text-muted">{u?.color ?? "Show it one person in uniform"}</p>
        </div>
      </div>
      {live ? (
        <>
          <div className="space-y-2">
            <p className="text-xs text-muted">Have someone in uniform stand in front of a running camera, then sample their shirt.</p>
            <div className="flex flex-wrap gap-2">
              {running.length > 1 && (
                <select aria-label="Camera to sample from" value={camId} onChange={(ev) => setCam(ev.target.value)} className={cn(inputClass, "h-8 w-auto")}>
                  {running.map((c) => (
                    <option key={c.def.id} value={c.def.id}>
                      {c.def.name}
                    </option>
                  ))}
                </select>
              )}
              <Button variant="primary" onClick={sample} disabled={!camId}>
                <Pipette size={14} aria-hidden /> Sample shirt
              </Button>
              <label className="relative inline-flex">
                <span className="sr-only">Pick the color by hand</span>
                <input type="color" value={u?.color ?? "#2d6a5e"} onChange={(ev) => live.updateSettings({ staffUniform: { color: ev.target.value, tolerance: u?.tolerance ?? DEFAULT_TOLERANCE } })} className="h-8 w-10 cursor-pointer rounded-md border border-line-strong bg-surface p-0.5" />
              </label>
            </div>
            {!camId && <p className="text-xs text-warn">Start a camera first.</p>}
            {msg && <p className="text-xs text-muted">{msg}</p>}
          </div>
          {u && (
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">How close a match</span>
                <span className="text-muted">{u.tolerance < 0.15 ? "Strict" : u.tolerance > 0.27 ? "Loose" : "Balanced"}</span>
              </div>
              <input type="range" min={0.08} max={0.4} step={0.02} value={u.tolerance} onChange={(ev) => live.updateSettings({ staffUniform: { ...u, tolerance: Number(ev.target.value) } })} className="mt-2 w-full accent-[var(--accent-2)]" aria-label="Match tolerance" />
              <p className="mt-1 text-xs text-muted">Loosen it if staff in shade are missed. Tighten it if customers in similar colors get counted as staff.</p>
              <Button variant="ghost" className="mt-2 -ml-2" onClick={() => live.updateSettings({ staffUniform: null })}>
                Stop telling staff apart
              </Button>
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-muted">On the demo site everyone on staff wears the teal green polo, and is picked out by it in every feed.</p>
      )}
      <p className="flex items-start gap-1.5 border-t border-line pt-3 text-xs text-muted">
        <ShieldCheck size={13} className="mt-0.5 shrink-0 text-ok" aria-hidden /> Only shirt color is checked. No faces or names, and no one is followed between visits. Figures are for the team as a whole.
      </p>
    </Panel>
  );
}

export default function StaffPage() {
  const e = useEngine();
  const needsSetup = !e.staffTracking;
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Lens"
        title="Staff"
        description="How well the team covers customer traffic: staff on camera, customers per staff member, and when queues were left waiting."
        actions={
          <span className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-muted">
            <span className="h-2.5 w-2.5 rounded-sm ring-2 ring-inset" style={{ ["--tw-ring-color" as string]: STAFF_COLOR }} aria-hidden /> Staff are outlined in violet on every camera
          </span>
        }
      />
      {needsSetup ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="sheen rounded-lg border border-line bg-surface p-8 shadow-card">
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-[linear-gradient(135deg,color-mix(in_oklab,var(--accent-2)_30%,var(--raised)),var(--raised))] text-[color:var(--accent-2)] ring-1 ring-line-strong">
              <UserCheck size={20} aria-hidden />
            </span>
            <h2 className="mt-5 text-2xl font-semibold tracking-[-0.03em]">Tell staff apart from customers</h2>
            <p className="mt-2 max-w-lg text-sm text-muted">Show the camera your uniform once. From then on staff are counted apart, so customer numbers stay accurate, and you can see whether the team keeps up with the people coming in.</p>
            <ol className="mt-6 grid gap-2 sm:grid-cols-3">
              {[
                ["Start a camera", "Any camera counting people."],
                ["Sample a uniform", "Someone in uniform stands in view."],
                ["Watch coverage", "Staffing against traffic, all day."],
              ].map(([t, d], i) => (
                <li key={t} className="rounded-lg border border-line bg-raised/50 p-3">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-surface font-mono text-2xs font-semibold text-muted ring-1 ring-line">{i + 1}</span>
                  <p className="mt-2 text-sm font-medium">{t}</p>
                  <p className="text-xs text-muted">{d}</p>
                </li>
              ))}
            </ol>
          </div>
          <UniformPanel />
        </div>
      ) : (
        <>
          <Kpis />
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Panel icon={<Gauge />} title="Staffing against traffic" subtitle="Customers per staff member each 15 minutes, with staff on camera below">
              <div className="p-4">
                <StaffingChart />
              </div>
            </Panel>
            <div className="flex min-h-0 min-w-0 flex-col gap-5 xl:h-0 xl:min-h-full">
              <Gaps />
            </div>
          </div>
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <ByCamera />
            <UniformPanel />
          </div>
        </>
      )}
    </div>
  );
}
