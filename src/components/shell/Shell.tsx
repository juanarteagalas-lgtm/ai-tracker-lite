"use client";

import { Bell, UserCheck, Check, ChevronDown, ChevronRight, ChevronsUpDown, Cctv, FileText, FlaskConical, HardDrive, LayoutDashboard, Menu, Moon, RotateCcw, Search, Settings, ShieldCheck, Sun, Users, Users2, VideoOff, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { agoText, cn } from "@/lib/format";
import { demoEngine, getEngine, liveEngine, setWorkspace, startEngine, useEngine, type Workspace } from "@/engine";
import { loadedDetector } from "@/vision/detector";
import { Button } from "@/components/ui/primitives";
import { CommandPalette } from "./CommandPalette";
import { Mark } from "./Mark";

export { Mark };

const NAV = [
  {
    group: "Overview",
    items: [
      { href: "/", label: "Command Center", Icon: LayoutDashboard },
      { href: "/reports", label: "Reports", Icon: FileText },
    ],
  },
  {
    group: "Lenses",
    items: [
      { href: "/people", label: "People", Icon: Users },
      { href: "/staff", label: "Staff", Icon: UserCheck },
    ],
  },
  {
    group: "Manage",
    items: [
      { href: "/cameras", label: "Cameras", Icon: Cctv },
      { href: "/alerts", label: "Alerts", Icon: Bell, badge: true },
      { href: "/settings", label: "Settings", Icon: Settings },
    ],
  },
];

export function useTheme() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, []);
  const apply = (t: "dark" | "light") => {
    document.documentElement.dataset.theme = t;
    setTheme(t);
    try {
      localStorage.setItem("aitracker.theme", t);
    } catch {}
  };
  return [theme, apply] as const;
}

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const e = useEngine();
  const pathname = usePathname();
  const [theme, setTheme] = useTheme();
  const openCount = e.openAlerts.length;
  const total = e.visibleCameras.length;
  const online = e.onlineCount;
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-[2px] lg:hidden" onClick={onClose} aria-hidden />}
      <aside className={cn("fixed print:hidden inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-line bg-[color-mix(in_oklab,var(--surface)_88%,var(--bg))] transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] lg:translate-x-0", open ? "translate-x-0 shadow-pop" : "-translate-x-full")}>
        <div className="flex h-[60px] shrink-0 items-center gap-2.5 px-4">
          <span className="rounded-[8px] shadow-[0_4px_14px_-4px_color-mix(in_oklab,var(--accent)_70%,transparent)]">
            <Mark size={28} />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block text-[15px] font-semibold tracking-[-0.02em]">AI Tracker Lite</span>
            <span className="block text-2xs text-muted">Vision analytics</span>
          </span>
          <button type="button" className="ml-auto cursor-pointer rounded-md p-1.5 text-muted hover:bg-hover hover:text-ink lg:hidden" onClick={onClose} aria-label="Close menu">
            <X size={16} aria-hidden />
          </button>
        </div>
        <SiteSwitcher />
        <nav className="flex-1 overflow-y-auto px-3 pt-2 pb-3" aria-label="Main">
          {NAV.map((section) => (
            <div key={section.group} className="mb-5">
              <p className="kicker px-2.5 pb-2 !text-[10px] opacity-70">{section.group}</p>
              {section.items.map(({ href, label, Icon, ...rest }) => {
                const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onClose}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative mb-px flex h-[34px] items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-[background-color,color] duration-150",
                      active ? "bg-[linear-gradient(90deg,var(--accent-soft),transparent_85%)] font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink",
                    )}
                  >
                    {active && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-full bg-accent shadow-[0_0_10px_var(--accent)]" aria-hidden />}
                    <Icon size={16} strokeWidth={active ? 2.1 : 1.75} className={cn("transition-colors", active ? "text-accent" : "text-muted group-hover:text-ink")} aria-hidden />
                    <span className="flex-1 truncate">{label}</span>
                    {"badge" in rest && openCount > 0 && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-crit px-1 text-[10.5px] font-semibold text-white shadow-[0_0_10px_-2px_var(--crit)] tnum">{openCount}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        {total > 0 && (
          <div className="mx-3 mb-2 rounded-lg border border-line bg-[color-mix(in_oklab,var(--raised)_55%,transparent)] px-3 py-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-muted">
                <span className={cn("live-dot", online === total ? "text-ok" : online === 0 ? "text-muted" : "text-warn")} aria-hidden /> System
              </span>
              <span className="font-medium tnum">
                {online}/{total} online
              </span>
            </div>
            <div className="mt-2 flex gap-[3px]" aria-hidden>
              {e.visibleCameras.map((c) => (
                <span key={c.def.id} className={cn("h-1.5 flex-1 rounded-full", c.offline ? "bg-line-strong" : "bg-ok shadow-[0_0_6px_-1px_var(--ok)]")} />
              ))}
            </div>
          </div>
        )}
        <div className="flex items-center gap-2.5 border-t border-line px-3 py-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,color-mix(in_oklab,var(--accent)_40%,var(--raised)),color-mix(in_oklab,var(--accent-2)_40%,var(--raised)))] text-ink ring-1 ring-line-strong">
            {e.mode === "live" ? <HardDrive size={14} aria-hidden /> : <Users2 size={14} aria-hidden />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{e.mode === "live" ? "This device" : "Demo Manager"}</span>
            <span className="block truncate text-xs text-muted">{e.mode === "live" ? "Data stays here" : "Owner"}</span>
          </span>
          <button type="button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} className="grid h-8 w-8 cursor-pointer place-items-center rounded-md border border-line text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-ink">
            {theme === "dark" ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}
          </button>
        </div>
      </aside>
    </>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/** Real data and the simulated demo are separate sites, so their numbers can never mix. */
function SiteSwitcher() {
  const e = useEngine();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (ev: MouseEvent) => {
      if (!ref.current?.contains(ev.target as Node)) setOpen(false);
    };
    const esc = (ev: KeyboardEvent) => ev.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const choose = (w: Workspace) => {
    setOpen(false);
    setWorkspace(w);
    if (pathname.startsWith("/cameras/")) router.push("/cameras");
  };
  const cameras = e.visibleCameras.length;
  const options: { id: Workspace; name: string; hint: string }[] = [
    { id: "live", name: liveEngine.site.name, hint: "Real data from your cameras" },
    { id: "demo", name: demoEngine.site.name, hint: "Demo with simulated data" },
  ];
  return (
    <div className="relative px-3 pb-2" ref={ref}>
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-[linear-gradient(180deg,var(--raised),color-mix(in_oklab,var(--raised)_40%,transparent))] px-2 py-2 text-left shadow-[inset_0_1px_0_var(--hairline)] transition-colors hover:border-line-strong">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[linear-gradient(135deg,color-mix(in_oklab,var(--accent)_30%,var(--hover)),var(--hover))] text-xs font-semibold text-ink ring-1 ring-line-strong">{initials(e.site.name)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{e.site.name}</span>
          <span className="block truncate text-xs text-muted">
            {cameras} {cameras === 1 ? "camera" : "cameras"}
            {e.mode === "demo" && " · Demo"}
          </span>
        </span>
        <ChevronsUpDown size={14} className="text-muted" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="rise-in absolute inset-x-3 z-30 mt-1.5 rounded-lg border border-line-strong bg-raised p-1 shadow-pop">
          {options.map((o) => (
            <button key={o.id} type="button" role="menuitemradio" aria-checked={e.mode === o.id} onClick={() => choose(o.id)} className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{o.name}</span>
                <span className="block truncate text-xs text-muted">{o.hint}</span>
              </span>
              {e.mode === o.id && <Check size={14} className="shrink-0 text-accent" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function HealthStrip() {
  const e = useEngine();
  const total = e.visibleCameras.length;
  const online = e.onlineCount;
  if (total === 0 || online === 0) return null;
  return (
    <div className="mr-1 hidden h-8 items-center gap-3 rounded-md border border-line bg-[color-mix(in_oklab,var(--surface)_60%,transparent)] px-3 font-mono text-[11px] text-muted 2xl:flex" aria-label="System health">
      <span className="tnum">
        <span className="text-ink">{e.avgFps.toFixed(1)}</span> fps
      </span>
      <span className="h-3 w-px bg-line-strong" aria-hidden />
      <span className="tnum">
        <span className="text-ink">{Math.round(e.avgLatency)}</span> ms
      </span>
      {e.lastEventAt > 0 && (
        <>
          <span className="h-3 w-px bg-line-strong" aria-hidden />
          <span className="w-[112px] truncate font-sans whitespace-nowrap tnum">Event {agoText(e.now - e.lastEventAt)}</span>
        </>
      )}
    </div>
  );
}

function DemoControls() {
  useEngine();
  const e = demoEngine;
  const [open, setOpen] = useState(false);
  const [crowdSent, setCrowdSent] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (ev: MouseEvent) => {
      if (!ref.current?.contains(ev.target as Node)) setOpen(false);
    };
    const esc = (ev: KeyboardEvent) => ev.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const dropTargets = e.visibleCameras.filter((c) => !c.offline);
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[color-mix(in_oklab,var(--warn)_30%,transparent)] bg-warn-soft px-3 text-xs font-medium text-warn whitespace-nowrap transition-colors hover:border-[color-mix(in_oklab,var(--warn)_55%,transparent)]">
        <FlaskConical size={13} aria-hidden /> Simulated data <ChevronDown size={12} aria-hidden />
      </button>
      {open && (
        <div className="rise-in absolute right-0 z-30 mt-2 w-[min(300px,calc(100vw-32px))] rounded-lg border border-line-strong bg-raised p-3 shadow-pop">
          <p className="text-sm font-medium">This is a prototype</p>
          <p className="mt-1 text-xs text-muted">All footage, people and numbers are simulated. No real cameras or people are involved. Use these controls to demo live moments.</p>
          <div className="mt-3 space-y-2">
            <Button
              variant="secondary"
              className="w-full justify-start"
              disabled={crowdSent}
              onClick={() => {
                e.sendCrowd();
                setCrowdSent(true);
                setTimeout(() => setCrowdSent(false), 45000);
              }}
            >
              <Users size={14} aria-hidden /> {crowdSent ? "Crowd arriving…" : "Send a crowd through the door"}
            </Button>
            <div className="relative">
              <VideoOff size={14} className="pointer-events-none absolute top-[9px] left-3 text-muted" aria-hidden />
              <select
                aria-label="Disconnect a camera"
                value=""
                onChange={(ev) => {
                  if (ev.target.value) e.dropCamera(ev.target.value);
                }}
                className="h-8 w-full cursor-pointer appearance-none rounded-md border border-line-strong bg-raised pr-3 pl-8 text-sm font-medium text-ink hover:bg-hover"
              >
                <option value="">Disconnect a camera…</option>
                {dropTargets.map((c) => (
                  <option key={c.def.id} value={c.def.id}>
                    {c.def.name}
                  </option>
                ))}
              </select>
            </div>
            <Button variant="ghost" className="w-full justify-start" onClick={() => e.resetDemo()}>
              <RotateCcw size={14} aria-hidden /> Reset demo
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function LiveStatus() {
  useEngine();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (ev: MouseEvent) => {
      if (!ref.current?.contains(ev.target as Node)) setOpen(false);
    };
    const esc = (ev: KeyboardEvent) => ev.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const detector = loadedDetector();
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[color-mix(in_oklab,var(--ok)_30%,transparent)] bg-ok-soft px-3 text-xs font-medium whitespace-nowrap text-ok transition-colors hover:border-[color-mix(in_oklab,var(--ok)_55%,transparent)]">
        <ShieldCheck size={13} aria-hidden /> Real data <ChevronDown size={12} aria-hidden />
      </button>
      {open && (
        <div className="rise-in absolute right-0 z-30 mt-2 w-[min(300px,calc(100vw-32px))] rounded-lg border border-line-strong bg-raised p-3 shadow-pop">
          <p className="text-sm font-medium">Everything runs in this browser</p>
          <p className="mt-1 text-xs text-muted">Video is analyzed on this device and never uploaded. Only counts are saved, and only here. Clips stay in memory until you close this tab.</p>
          <dl className="mt-3 border-t border-line pt-2 text-xs">
            <div className="flex justify-between gap-3 py-0.5">
              <dt className="text-muted">Detection model</dt>
              <dd className="text-right">{detector ? `${detector.modelName} (${detector.backend})` : "Starts with your first camera"}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-muted">Counting pauses when this tab closes, and slows down while it's in the background.</p>
        </div>
      )}
    </div>
  );
}

const TITLES: [string, string][] = [
  ["/cameras/", "Camera"],
  ["/cameras", "Cameras"],
  ["/reports", "Reports"],
  ["/people", "People"],
  ["/staff", "Staff"],
  ["/alerts", "Alerts"],
  ["/settings", "Settings"],
];

function Breadcrumb() {
  const e = useEngine();
  const pathname = usePathname();
  const page = pathname === "/" ? "Command Center" : (TITLES.find(([p]) => pathname.startsWith(p))?.[1] ?? "");
  const cam = pathname.startsWith("/cameras/") ? e.camera(decodeURIComponent(pathname.split("/")[2] ?? "")) : undefined;
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
      <span className="hidden truncate text-muted sm:inline">{e.site.name}</span>
      <ChevronRight size={13} className="hidden shrink-0 text-line-strong sm:block" aria-hidden />
      {cam ? (
        <>
          <Link href="/cameras" className="truncate text-muted hover:text-ink">
            Cameras
          </Link>
          <ChevronRight size={13} className="shrink-0 text-line-strong" aria-hidden />
          <span className="truncate font-medium">{cam.def.name}</span>
        </>
      ) : (
        <span className="truncate font-medium">{page}</span>
      )}
    </nav>
  );
}

function Topbar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const e = useEngine();
  const openCount = e.openAlerts.length;
  return (
    <header className="sticky print:hidden top-0 z-20 flex h-[60px] items-center gap-3 border-b border-line bg-[color-mix(in_srgb,var(--bg)_72%,transparent)] px-4 backdrop-blur-xl backdrop-saturate-150 lg:px-8">
      <button type="button" onClick={onMenu} className="grid h-8 w-8 cursor-pointer place-items-center rounded-md border border-line text-muted hover:text-ink lg:hidden" aria-label="Open menu">
        <Menu size={16} aria-hidden />
      </button>
      <Breadcrumb />
      <div className="ml-auto flex items-center gap-2">
        <HealthStrip />
        {e.mode === "demo" ? <DemoControls /> : <LiveStatus />}
        <button type="button" onClick={onSearch} aria-label="Search and commands" className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-line bg-[color-mix(in_oklab,var(--surface)_70%,transparent)] px-2.5 text-xs text-muted shadow-[inset_0_1px_0_var(--hairline)] transition-colors hover:border-line-strong hover:text-ink md:w-60">
          <Search size={14} aria-hidden />
          <span className="hidden md:inline">Search cameras, pages…</span>
          <kbd className="ml-auto hidden rounded-[4px] border border-line-strong bg-raised px-1.5 font-mono text-[10px] leading-4 md:inline">⌘K</kbd>
        </button>
        <Link href="/alerts" aria-label={`Alerts, ${openCount} open`} className="relative grid h-8 w-8 place-items-center rounded-md border border-line bg-[color-mix(in_oklab,var(--surface)_70%,transparent)] text-muted shadow-[inset_0_1px_0_var(--hairline)] transition-colors hover:border-line-strong hover:text-ink">
          <Bell size={15} aria-hidden />
          {openCount > 0 && <span className="absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-crit px-1 text-[10px] font-semibold text-white ring-2 ring-bg tnum">{openCount}</span>}
        </Link>
      </div>
    </header>
  );
}

function Toaster() {
  const e = useEngine();
  const router = useRouter();
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 print:hidden flex w-[min(340px,calc(100vw-32px))] flex-col gap-2" aria-live="polite">
      {e.toasts.slice(-3).map((t) => (
        <ToastCard key={t.id} toastId={t.id} alertId={t.alertId} onReview={() => router.push(`/alerts?id=${t.alertId}`)} />
      ))}
    </div>
  );
}

function ToastCard({ toastId, alertId, onReview }: { toastId: string; alertId: string; onReview: () => void }) {
  const alert = getEngine().alerts.find((a) => a.id === alertId);
  useEffect(() => {
    const id = setTimeout(() => getEngine().dismissToast(toastId), 9000);
    return () => clearTimeout(id);
  }, [toastId]);
  if (!alert) return null;
  const tone = alert.severity === "critical" ? "var(--crit)" : "var(--warn)";
  return (
    <div className="rise-in pointer-events-auto overflow-hidden rounded-lg border border-line-strong bg-[color-mix(in_oklab,var(--raised)_92%,transparent)] p-3 pl-3.5 shadow-pop backdrop-blur-xl" style={{ boxShadow: `inset 3px 0 0 ${tone}, var(--pop-shadow)` }}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in oklab, ${tone} 16%, transparent)`, color: tone }}>
          <Bell size={12} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{alert.title}</p>
          <p className="mt-0.5 text-xs text-muted">{alert.why}</p>
        </div>
        <button type="button" onClick={() => getEngine().dismissToast(toastId)} aria-label="Dismiss" className="cursor-pointer rounded p-0.5 text-muted hover:text-ink">
          <X size={14} aria-hidden />
        </button>
      </div>
      <button
        type="button"
        onClick={() => {
          getEngine().dismissToast(toastId);
          onReview();
        }}
        className="mt-2 ml-[34px] cursor-pointer text-xs font-medium text-accent hover:underline"
      >
        {alert.frames.length > 0 ? "Review evidence" : "View alert"}
      </button>
    </div>
  );
}

export function EngineGate({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    startEngine();
    setReady(true);
  }, []);
  // Hot reload can swap in a fresh engine, so start it before children read from it. A no-op once running.
  if (ready) startEngine();
  return ready ? <>{children}</> : <>{fallback}</>;
}

export function ShellSkeleton() {
  return (
    <div className="min-h-dvh lg:pl-[248px]">
      <div className="fixed inset-y-0 left-0 hidden w-[248px] border-r border-line bg-surface lg:block" />
      <div className="h-[60px] border-b border-line" />
      <div className="space-y-3 p-4 lg:p-6">
        <div className="skeleton h-32" />
        <div className="grid gap-3 lg:grid-cols-[1fr_340px]">
          <div className="skeleton h-96" />
          <div className="skeleton h-96" />
        </div>
      </div>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="min-h-dvh lg:pl-[248px] print:pl-0">
      <Sidebar open={menu} onClose={() => setMenu(false)} />
      <Topbar onMenu={() => setMenu(true)} onSearch={() => setPalette(true)} />
      <main className="mx-auto max-w-[1640px] p-4 sm:p-6 lg:px-8 lg:pt-8 lg:pb-12 print:max-w-none print:p-0">{children}</main>
      <Toaster />
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
    </div>
  );
}
