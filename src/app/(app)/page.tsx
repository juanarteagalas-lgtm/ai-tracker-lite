"use client";

import { Activity, AlarmClock, CircleAlert, UserCheck, ArrowDownRight, ArrowUpRight, BellRing, Camera, CheckCircle2, Clock, DoorOpen, FileText, LayoutGrid, LineChart, Minus, Plus, ShieldCheck, ShoppingCart, TrendingUp, Video, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { CameraFeed, STAFF_COLOR } from "@/components/camera/CameraFeed";
import { FrameThumb } from "@/components/camera/FrameView";
import { DataTable, OccupancyChart, Sparkline } from "@/components/charts/charts";
import { occupancyView } from "@/components/charts/occupancyView";
import { ZoneList } from "@/components/ZoneList";
import { Button, ButtonLink, LiveNumber, Meter, PageHeader, Panel, Segmented, SeverityBadge } from "@/components/ui/primitives";
import { setWorkspace, useEngine } from "@/engine";
import type { CameraSource } from "@/engine/base";
import type { DemoEngine } from "@/engine/demo";
import type { LiveEngine } from "@/engine/live";
import { agoText, cn, fmtDwell, fmtNum, fmtSlot, fmtTime, fmtWeekday } from "@/lib/format";
import { buildDay, daysAgo } from "@/sim/traffic";

function StatCell({ label, value, sub, trend, href, icon: Icon, tone = "accent" }: { label: string; value: string; sub: string; trend?: number[]; href?: string; icon: LucideIcon; tone?: "accent" | "crit" | "ok" }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="kicker truncate">{label}</p>
        <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-md border border-line bg-raised transition-colors", tone === "crit" ? "text-crit" : tone === "ok" ? "text-ok" : "text-muted group-hover:text-accent")}>
          <Icon size={13} aria-hidden />
        </span>
      </div>
      <LiveNumber value={value} className="mt-2.5 block text-[28px] leading-8 font-semibold tracking-[-0.035em]" />
      <p className="mt-1 truncate text-xs text-muted">{sub}</p>
      {trend && <Sparkline data={trend} className="mt-3" />}
      {href && <ArrowUpRight size={14} className="absolute right-4 bottom-4 text-muted opacity-0 transition-[opacity,transform] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 lg:right-5 lg:bottom-5" aria-hidden />}
    </>
  );
  const cls = "group relative min-w-0 bg-surface p-4 lg:p-5";
  return href ? (
    <Link href={href} className={cn(cls, "block transition-colors hover:bg-[color-mix(in_oklab,var(--raised)_70%,var(--surface))]")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

const KPI_GRID = "sheen grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line shadow-card md:grid-cols-4 xl:grid-cols-[minmax(320px,1.7fr)_1fr_1fr_1fr_1fr]";
const KPI_HERO = "relative col-span-2 overflow-hidden bg-[radial-gradient(420px_220px_at_0%_0%,color-mix(in_oklab,var(--accent)_14%,transparent),transparent_70%),radial-gradient(360px_200px_at_100%_120%,color-mix(in_oklab,var(--accent-2)_10%,transparent),transparent_70%),var(--surface)] p-5 md:col-span-4 lg:p-6 xl:col-span-1";
const HERO_NUMBER = "text-[60px] leading-[64px] font-semibold tracking-[-0.045em]";

function DemoKpis({ e }: { e: DemoEngine }) {
  const compare = e.insideLastWeek();
  const delta = e.inside - compare;
  const pct = Math.round((e.inside / e.settings.capacity) * 100);
  const weekday = fmtWeekday(new Date(e.now));
  const slot = e.slotNow();
  const entriesTrend = e.today.entries.slice(Math.max(0, slot - 15), slot + 1);
  const dwellTrend = Array.from({ length: 14 }, (_, i) => buildDay(daysAgo(new Date(e.now), 14 - i)).dwellMin);
  const queue = e.zones.find((z) => z.id === "z-queue");
  const rule = e.rules.find((r) => r.id === "r-queue");
  const DeltaIcon = delta > 0 ? ArrowUpRight : delta < 0 ? ArrowDownRight : Minus;
  const open = e.openAlerts;
  return (
    <section aria-label="Key numbers" className={KPI_GRID}>
      <div className={KPI_HERO}>
        <p className="kicker flex items-center gap-2">
          <span className="live-dot text-accent" aria-hidden /> {e.insideLabel}
        </p>
        <div className="mt-1 flex flex-wrap items-end gap-x-3">
          <LiveNumber value={fmtNum(e.inside)} className={HERO_NUMBER} />
          <p className="flex items-center gap-2 pb-2.5 text-xs text-muted">
            <span className={cn("inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 font-medium tnum ring-1 ring-inset", delta > 0 ? "bg-ok-soft text-ok ring-ok/20" : delta < 0 ? "bg-crit-soft text-crit ring-crit/20" : "bg-raised text-muted ring-line")}>
              <DeltaIcon size={12} aria-hidden />
              {delta > 0 ? "+" : ""}
              {delta}
            </span>
            vs. last {weekday}
          </p>
        </div>
        <Meter value={e.inside} max={e.settings.capacity} className="mt-4" />
        <p className="mt-2 flex justify-between text-xs text-muted tnum">
          <span>
            <span className="font-medium text-ink">{pct}%</span> of capacity
          </span>
          <span>{e.settings.capacity} max</span>
        </p>
      </div>
      <StatCell icon={DoorOpen} label={e.countLabel} value={fmtNum(e.entries)} sub={`${fmtNum(e.exits)} exits`} trend={entriesTrend} href="/people" />
      <StatCell icon={Clock} label="Average visit" value={fmtDwell(e.today.dwellMin)} sub="Trend over 14 days" trend={dwellTrend} href="/people" />
      <StatCell icon={ShoppingCart} label="Checkout queue" value={`${queue?.count ?? 0}`} sub={`Alert above ${rule?.threshold ?? 6} people`} trend={queue?.series.slice(-20)} href="/cameras/cam-03" />
      <StatCell icon={BellRing} tone={open.length ? "crit" : "ok"} label="Open alerts" value={`${open.length}`} sub={open[0]?.title ?? "All clear"} href="/alerts" />
    </section>
  );
}

function LiveKpis({ e }: { e: LiveEngine }) {
  const slot = e.slotNow();
  const open = e.openAlerts;
  const visits = e.today.dwell.reduce((a, b) => a + b, 0);
  const trend = e.today.entries.slice(Math.max(0, slot - 15), slot + 1);
  return (
    <section aria-label="Key numbers" className={KPI_GRID}>
      <div className={KPI_HERO}>
        <p className="kicker flex items-center gap-2">
          <span className={cn("live-dot", e.onlineCount > 0 ? "text-accent" : "text-muted")} aria-hidden /> {e.insideLabel}
        </p>
        <LiveNumber value={fmtNum(e.inside)} className={cn("mt-1 block", HERO_NUMBER)} />
        {e.hasLine ? (
          <>
            <Meter value={e.inside} max={e.settings.capacity} className="mt-3" />
            <p className="mt-1.5 text-xs text-muted tnum">
              {e.onlineCount > 0 ? `${Math.round((e.inside / e.settings.capacity) * 100)}% of ${e.settings.capacity} capacity` : e.visibleCameras.some((c) => c.reconnecting) ? "Last count. Waiting for the camera to reconnect." : "Last count. Start a camera to keep counting."}
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs text-muted">{e.onlineCount > 0 ? "Everyone your cameras can see right now" : "Start a camera to begin counting"}</p>
        )}
      </div>
      <StatCell icon={DoorOpen} label={e.countLabel} value={fmtNum(e.countToday)} sub={e.hasLine ? `${fmtNum(e.exits)} exits` : "Returning people count again"} trend={trend} href="/people" />
      <StatCell icon={Clock} label="Average time in view" value={fmtDwell(e.today.dwellMin)} sub={visits ? `From ${fmtNum(visits)} ${visits === 1 ? "visit" : "visits"}` : "Measured when someone leaves"} href="/people" />
      <StatCell icon={TrendingUp} label="Busiest today" value={fmtNum(e.today.peak)} sub={e.today.peak ? `At ${fmtSlot(e.today.peakSlot)}` : "Nothing counted yet"} href="/people" />
      <StatCell icon={BellRing} tone={open.length ? "crit" : "ok"} label="Open alerts" value={`${open.length}`} sub={open[0]?.title ?? "All clear"} href="/alerts" />
    </section>
  );
}

function FeedTile({ cam, size }: { cam: CameraSource; size: "hero" | "full" | "small" }) {
  const e = useEngine();
  const count = e.peopleOn(cam.def.id);
  const unit = "in view";
  return (
    <div className={cn("group relative overflow-hidden rounded-md bg-black ring-1 ring-line transition-[box-shadow] duration-200 hover:shadow-glow hover:ring-transparent", size === "hero" && "col-span-2 xl:row-span-2")}>
      <CameraFeed cameraId={cam.def.id} compact={size === "small"} labels={size !== "small"} className={size === "hero" ? "xl:aspect-auto xl:h-full" : undefined} />
      <Link href={`/cameras/${cam.def.id}`} className="absolute inset-0 z-[1]" aria-label={`${cam.def.name}: ${cam.offline ? "not running" : `${count} ${unit}`}`} />
      {!cam.offline && (
        <span className="pointer-events-none absolute top-2 right-2 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2 py-0.5 text-2xs font-medium text-[#e8eaed] ring-1 ring-white/10 backdrop-blur-md tnum">
          <span className="h-1.5 w-1.5 rounded-full bg-[#3ddc97] shadow-[0_0_6px_#3ddc97]" aria-hidden />
          {count} {unit}
        </span>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/80 via-black/30 to-transparent px-3 pt-8 pb-2.5 text-[#e8eaed]">
        <span className="min-w-0 truncate text-xs font-medium">{cam.def.name}</span>
        <span className="font-mono text-2xs text-[#aeb5c0]">{cam.def.code}</span>
      </div>
    </div>
  );
}

function CameraWall() {
  const e = useEngine();
  const cams = e.visibleCameras.slice(0, 6);
  const grid = cams.length === 1 ? "grid-cols-1" : cams.length === 2 ? "grid-cols-2" : "grid-cols-2 xl:grid-cols-3";
  const sizeOf = (i: number) => (cams.length < 3 ? "full" : i === 0 ? "hero" : "small");
  return (
    <Panel
      icon={<LayoutGrid />}
      title="Live cameras"
      subtitle={`${e.onlineCount} of ${e.visibleCameras.length} online`}
      actions={
        <ButtonLink href="/cameras" variant="ghost">
          <Video size={14} aria-hidden /> All cameras
        </ButtonLink>
      }
      bodyClass={cn("grid gap-2 p-2", grid)}
    >
      {cams.map((cam, i) => (
        <FeedTile key={cam.def.id} cam={cam} size={sizeOf(i)} />
      ))}
    </Panel>
  );
}

function NeedsAttention() {
  const e = useEngine();
  const open = e.alerts.filter((a) => a.status === "open").slice(0, 3);
  return (
    <Panel icon={<AlarmClock />} title="Needs attention" actions={<ButtonLink href="/alerts" variant="ghost">View all</ButtonLink>}>
      {open.length === 0 ? (
        <p className="flex items-center gap-2 p-4 text-sm text-muted">
          <CheckCircle2 size={15} className="text-ok" aria-hidden /> All clear. Nothing needs you right now.
        </p>
      ) : (
        <ul className="p-1.5">
          {open.map((a) => (
            <li key={a.id}>
              <Link href={`/alerts?id=${a.id}`} className="block rounded-md px-2.5 py-2 transition-colors hover:bg-hover">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{a.title}</span>
                  <SeverityBadge severity={a.severity} />
                </span>
                <span className="mt-0.5 block text-xs text-muted">
                  {e.camera(a.cameraId)?.def.name} · {agoText(e.now - a.at)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function LiveActivity() {
  const e = useEngine();
  const mounted = useRef(e.now);
  return (
    <Panel icon={<Activity />} title="Live activity" subtitle="Every detection links back to a frame" className="flex min-h-0 flex-1 flex-col" bodyClass="min-h-0 flex-1 overflow-y-auto">
      {e.events.length === 0 && <p className="p-4 text-sm text-muted">{e.onlineCount > 0 ? "Nothing yet. Detections show up here as people come into view." : "Start a camera to see activity here."}</p>}
      <ul className="max-h-[300px] p-1.5 xl:max-h-none" aria-live="off">
        {e.events.slice(0, 14).map((ev) => (
          <li key={ev.id} className={cn("flex items-center gap-2.5 rounded-md px-2 py-1.5", ev.at > mounted.current && "row-in")}>
            <span className="block aspect-video w-[64px] shrink-0 overflow-hidden rounded-[5px] bg-black ring-1 ring-line">
              <FrameThumb frame={ev.frame} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{ev.text}</span>
              <span className="block truncate text-xs text-muted">
                {e.camera(ev.cameraId)?.def.name}
                {ev.conf !== null && <> · {Math.round(ev.conf * 100)}%</>}
              </span>
            </span>
            <span className="shrink-0 text-2xs text-muted tnum">{agoText(e.now - ev.at)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function OccupancyPanel() {
  const e = useEngine();
  const [view, setView] = useState<"chart" | "table">("chart");
  const data = occupancyView(e);
  return (
    <Panel
      icon={<LineChart />}
      title={data.title}
      subtitle={`Now ${fmtTime(e.now)}`}
      actions={<Segmented label="Chart or table" value={view} onChange={setView} options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />}
      bodyClass="p-4"
    >
      {view === "chart" ? <OccupancyChart {...data} height={232} /> : <DataTable columns={data.columns} rows={data.rows} />}
    </Panel>
  );
}

function StaffingPanel() {
  const e = useEngine();
  const ratio = e.customersPerStaff;
  const target = e.rules.find((r) => r.kind === "staff_ratio")?.threshold ?? 30;
  const over = ratio !== null && ratio > target;
  const unattended = e.staffNow.unattended.length;
  return (
    <Panel icon={<UserCheck />} title="Staffing" subtitle={unattended ? "A queue has no one serving" : over ? "Team is stretched" : "Team is keeping up"} actions={<ButtonLink href="/staff" variant="ghost">Details</ButtonLink>}>
      <dl className="grid grid-cols-2 gap-px bg-line">
        <div className="bg-surface px-4 py-3">
          <dt className="text-xs text-muted">Staff on camera</dt>
          <dd className="mt-0.5 text-xl font-semibold tnum" style={{ color: STAFF_COLOR }}>
            {e.staffNow.staff}
          </dd>
        </div>
        <div className="bg-surface px-4 py-3">
          <dt className="text-xs text-muted">Customers per staff</dt>
          <dd className={cn("mt-0.5 text-xl font-semibold tnum", over && "text-warn")}>{ratio === null ? "–" : Number.isFinite(ratio) ? Math.round(ratio) : "No staff"}</dd>
        </div>
      </dl>
      {unattended > 0 && (
        <p className="flex items-center gap-2 border-t border-line bg-crit-soft px-4 py-2.5 text-xs font-medium text-crit">
          <CircleAlert size={13} aria-hidden /> {e.zones.find((z) => z.id === e.staffNow.unattended[0])?.name} has people waiting and no staff
        </p>
      )}
    </Panel>
  );
}

function LiveEmpty() {
  const steps = [
    ["Connect a source", "Your webcam, or a video you've recorded."],
    ["Draw what to count", "A line across a doorway, or an area on the floor."],
    ["Watch the numbers", "Live counts, trends and alerts appear here."],
  ];
  return (
    <div className="mx-auto max-w-xl py-8 text-center lg:py-14">
      <span className="relative mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[linear-gradient(135deg,color-mix(in_oklab,var(--accent)_22%,var(--raised)),color-mix(in_oklab,var(--accent-2)_18%,var(--raised)))] text-accent shadow-[0_10px_40px_-10px_var(--accent)] ring-1 ring-[color-mix(in_oklab,var(--accent)_30%,transparent)]">
        <Camera size={22} aria-hidden />
      </span>
      <h1 className="mt-6 text-4xl font-semibold tracking-[-0.035em]">
        See your <span className="text-brand">first live count</span>
      </h1>
      <p className="mt-2 text-base text-muted">Connect a camera and people are counted right here in your browser. It takes about a minute.</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <ButtonLink href="/onboarding" variant="primary">
          <Plus size={14} aria-hidden /> Connect a camera
        </ButtonLink>
        <Button variant="ghost" onClick={() => setWorkspace("demo")}>
          Explore the demo instead
        </Button>
      </div>
      <ol className="mt-8 grid gap-2 text-left sm:grid-cols-3">
        {steps.map(([title, text], i) => (
          <li key={title} className="sheen rounded-lg border border-line bg-surface p-4 shadow-card">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-accent-soft font-mono text-2xs font-semibold text-accent ring-1 ring-[color-mix(in_oklab,var(--accent)_25%,transparent)]">{i + 1}</span>
            <p className="mt-2 text-sm font-medium">{title}</p>
            <p className="mt-0.5 text-xs text-muted">{text}</p>
          </li>
        ))}
      </ol>
      <p className="mt-6 inline-flex items-center gap-1.5 text-xs text-muted">
        <ShieldCheck size={13} className="text-ok" aria-hidden /> Video stays on this device. No faces are recognized.
      </p>
    </div>
  );
}

export default function CommandCenterPage() {
  const e = useEngine();
  if (e.mode === "live" && e.visibleCameras.length === 0) return <LiveEmpty />;
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <span className="live-dot text-ok" aria-hidden /> Live · {new Date(e.now).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </span>
        }
        title="Command Center"
        description={`Everything happening at ${e.site.name}, as it happens.`}
        actions={
          <>
            <ButtonLink href="/reports" variant="secondary">
              <FileText size={14} aria-hidden /> Reports
            </ButtonLink>
            <ButtonLink href="/onboarding" variant="primary">
              <Plus size={14} aria-hidden /> Add camera
            </ButtonLink>
          </>
        }
      />
      {e.mode === "demo" ? <DemoKpis e={e} /> : <LiveKpis e={e} />}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <CameraWall />
        <div className="flex min-h-0 min-w-0 flex-col gap-4 xl:h-0 xl:min-h-full">
          <NeedsAttention />
          <LiveActivity />
        </div>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <OccupancyPanel />
        <div className="flex min-w-0 flex-col gap-4">
          <Panel icon={<LayoutGrid />} title="Zones right now">
            <ZoneList />
          </Panel>
          {e.staffTracking && <StaffingPanel />}
        </div>
      </div>
    </div>
  );
}
