"use client";

import { ArrowLeft, Check, CheckCheck, ExternalLink, Inbox, RefreshCw, VideoOff, ListChecks } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ClipPlayer } from "@/components/camera/FrameView";
import { Button, ButtonLink, PageHeader, Panel, Segmented, SeverityBadge, StatusText, Toggle } from "@/components/ui/primitives";
import { agoText, cn, fmtClock, fmtTime } from "@/lib/format";
import { useEngine } from "@/engine";
import type { Alert } from "@/sim/types";

function AlertDetail({ alert, onBack }: { alert: Alert; onBack: () => void }) {
  const e = useEngine();
  const cam = e.camera(alert.cameraId);
  return (
    <div className="p-4">
      <button type="button" onClick={onBack} className="mb-3 inline-flex cursor-pointer items-center gap-1 text-xs text-muted hover:text-ink lg:hidden">
        <ArrowLeft size={13} aria-hidden /> All alerts
      </button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={alert.severity} />
            <StatusText status={alert.status} />
          </div>
          <h2 className="mt-1.5 text-lg font-semibold tracking-[-0.01em]">{alert.title}</h2>
          <p className="text-sm text-muted">
            {cam?.def.name} · {fmtTime(alert.at)} · {agoText(e.now - alert.at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {alert.status === "open" && (
            <Button onClick={() => e.setAlertStatus(alert.id, "acknowledged")}>
              <Check size={14} aria-hidden /> Acknowledge
            </Button>
          )}
          {alert.status !== "resolved" && (
            <Button variant="primary" onClick={() => e.setAlertStatus(alert.id, "resolved")}>
              <CheckCheck size={14} aria-hidden /> Resolve
            </Button>
          )}
          {cam && (
            <ButtonLink href={`/cameras/${cam.def.id}`} variant="ghost">
              <ExternalLink size={14} aria-hidden /> Open camera
            </ButtonLink>
          )}
        </div>
      </div>

      <div className="mt-4">
        {alert.frames.length > 0 ? (
          <ClipPlayer key={alert.id} frames={alert.frames} marker={alert.marker} at={alert.at} cameraId={alert.cameraId} />
        ) : (
          <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-md bg-[#0d0f12] text-center">
            <VideoOff size={26} className="text-[#8b93a1]" aria-hidden />
            <p className="text-sm font-medium text-[#e8eaed]">No footage for this alert</p>
            <p className="text-xs text-[#8b93a1]">{alert.ruleId === "r-offline" ? "The camera stopped sending frames." : "Clips are only kept in memory, so this one ended when the tab closed."}</p>
            {cam?.offline && (
              <Button className="mt-1" onClick={() => e.reconnectCamera(cam.def.id)} disabled={cam.reconnectAt > 0}>
                <RefreshCw size={14} aria-hidden /> {cam.reconnectAt > 0 ? "Reconnecting…" : "Retry connection"}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <section className="rounded-md border border-line p-3">
          <h3 className="text-sm font-medium">Why this was flagged</h3>
          <p className="mt-1 text-sm text-muted">{alert.why}</p>
          <dl className="mt-3 grid grid-cols-3 gap-2">
            <div>
              <dt className="text-xs text-muted">{alert.metricLabel}</dt>
              <dd className="text-sm font-semibold tnum">{alert.metricValue}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Rule</dt>
              <dd className="text-sm font-semibold tnum">{alert.metricLimit}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Confidence</dt>
              <dd className="text-sm font-semibold tnum">{alert.confidence === null ? "n/a" : `${Math.round(alert.confidence * 100)}%`}</dd>
            </div>
          </dl>
        </section>
        <section className="rounded-md border border-line p-3">
          <h3 className="text-sm font-medium">History</h3>
          <ol className="mt-2 space-y-1.5">
            {alert.log.map((entry, i) => (
              <li key={i} className="flex gap-3 text-xs">
                <span className="w-14 shrink-0 font-mono text-muted tnum">{fmtClock(entry.at)}</span>
                <span>{entry.text}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function Inbox_() {
  const e = useEngine();
  const params = useSearchParams();
  const [filter, setFilter] = useState<"open" | "acknowledged" | "resolved" | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(params.get("id"));
  const [mobileDetail, setMobileDetail] = useState(!!params.get("id"));

  useEffect(() => {
    const id = params.get("id");
    if (id) {
      setSelectedId(id);
      setMobileDetail(true);
    }
  }, [params]);

  const list = [...e.alerts].sort((a, b) => b.at - a.at).filter((a) => filter === "all" || a.status === filter);
  const selected = e.alerts.find((a) => a.id === selectedId) ?? list[0] ?? null;

  return (
    <div className="grid overflow-hidden rounded-lg border border-line bg-surface lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className={cn("min-w-0 border-line lg:border-r", mobileDetail && "hidden lg:block")}>
        <div className="flex h-11 items-center border-b border-line px-3">
          <Segmented
            label="Filter alerts"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "open", label: "Open" },
              { value: "acknowledged", label: "Acked" },
              { value: "resolved", label: "Resolved" },
            ]}
          />
        </div>
        <ul className="max-h-[720px] overflow-y-auto p-1.5">
          {list.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(a.id);
                  setMobileDetail(true);
                }}
                aria-current={selected?.id === a.id ? "true" : undefined}
                className={cn("block w-full cursor-pointer rounded-md px-2.5 py-2 text-left transition-colors", selected?.id === a.id ? "bg-raised" : "hover:bg-hover")}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{a.title}</span>
                  <span className="shrink-0 text-2xs text-muted tnum">{fmtTime(a.at)}</span>
                </span>
                <span className="mt-1 flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted">{e.camera(a.cameraId)?.def.name}</span>
                  <StatusText status={a.status} />
                </span>
              </button>
            </li>
          ))}
          {list.length === 0 && (
            <li className="flex flex-col items-center gap-2 px-3 py-10 text-center text-sm text-muted">
              <Inbox size={20} aria-hidden /> Nothing here.
            </li>
          )}
        </ul>
      </div>
      <div className={cn("min-w-0", !mobileDetail && "hidden lg:block")}>
        {selected ? <AlertDetail alert={selected} onBack={() => setMobileDetail(false)} /> : <p className="p-10 text-center text-sm text-muted">{e.alerts.length === 0 ? "No alerts yet. When a rule trips, its evidence shows up here." : "Select an alert to review its evidence."}</p>}
      </div>
    </div>
  );
}

function Rules() {
  const e = useEngine();
  return (
    <Panel icon={<ListChecks />} title="Rules" subtitle="When a rule trips, an alert opens here with the footage attached">
      <ul>
        {e.rules.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-4 py-3 first:border-0">
            <Toggle checked={r.enabled} onChange={(v) => e.updateRule(r.id, { enabled: v })} label={`Enable rule: ${r.subject}`} />
            <p className={cn("min-w-0 flex-1 text-sm", !r.enabled && "text-muted")}>
              When <span className="font-medium">{r.subject}</span> {r.condition}
              {r.threshold !== null && (
                <>
                  {" "}
                  <input
                    aria-label={`${r.subject} limit`}
                    type="number"
                    min={1}
                    value={r.threshold}
                    onChange={(ev) => e.updateRule(r.id, { threshold: Math.max(1, Number(ev.target.value) || 1) })}
                    className="mx-0.5 inline-block h-7 w-14 rounded-md border border-line-strong bg-raised px-1 text-center text-sm text-ink tnum focus:border-accent focus:outline-none"
                  />{" "}
                  {r.unit}
                </>
              )}
              {r.forSec > 0 && <> for {r.forSec} seconds</>}
            </p>
            <SeverityBadge severity={r.severity} />
          </li>
        ))}
      </ul>
      {e.mode === "live" && e.rules.length < 2 && <p className="border-t border-line px-4 py-2.5 text-xs text-muted">To add a rule, draw an area on a camera and give it a capacity, or mark it as restricted.</p>}
    </Panel>
  );
}

export default function AlertsPage() {
  const e = useEngine();
  return (
    <div>
      <PageHeader eyebrow="Manage" title="Alerts" description={`${e.openAlerts.length} open · every alert keeps the clip that triggered it`} />
      <div className="space-y-3">
        <Suspense fallback={<div className="skeleton h-96" />}>
          <Inbox_ />
        </Suspense>
        <Rules />
      </div>
    </div>
  );
}
