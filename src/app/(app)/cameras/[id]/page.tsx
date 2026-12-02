"use client";

import { AlertTriangle, ArrowLeft, CheckCircle2, MinusCircle, PenLine, Play, RotateCcw, Square, Trash2, PenTool, Activity, LayoutGrid, Gauge, Sparkles } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FrameThumb } from "@/components/camera/FrameView";
import { WebcamPicker } from "@/components/camera/WebcamPicker";
import { ZoneEditor } from "@/components/camera/ZoneEditor";
import { ZoneList } from "@/components/ZoneList";
import { InspectFeed } from "@/components/camera/InspectFeed";
import { Button, ButtonLink, Panel, Tag, Toggle } from "@/components/ui/primitives";
import { agoText, cn } from "@/lib/format";
import { useEngine } from "@/engine";
import { LiveCamera } from "@/vision/liveCamera";

const scoreWord = (s: number) => (s >= 90 ? "Excellent" : s >= 80 ? "Good" : "Fair");
const LEVEL = {
  good: { Icon: CheckCircle2, cls: "text-ok", label: "Good" },
  fair: { Icon: AlertTriangle, cls: "text-warn", label: "Fair" },
  poor: { Icon: MinusCircle, cls: "text-crit", label: "Poor" },
};

function OverlaySwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted">
      <Toggle checked={checked} onChange={onChange} label={label} />
      {label}
    </label>
  );
}

/** What the heatmap shows, how much watching it's based on, and a way to start it over. */
function HeatNote({ cameraId }: { cameraId: string }) {
  const e = useEngine();
  const grid = e.heatFor(cameraId);
  const minutes = grid.seconds / 60;
  const span = minutes < 1 ? "under a minute" : minutes < 120 ? `${Math.round(minutes)} min` : `${Math.round(minutes / 60)} h`;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-3 py-2.5 text-xs text-muted">
      <span className="flex items-center gap-2">
        <span className="h-2 w-24 rounded-full bg-[linear-gradient(90deg,#2563eb,#22d3ee,#facc15,#ef4444)]" aria-hidden />
        Less time <span aria-hidden>→</span> more time
      </span>
      <span>
        Where people stood, from {span} of {e.mode === "live" ? "counting" : "watching"}
        {e.mode === "live" ? ". Positions only, saved in this browser." : "."}
      </span>
      <Button variant="ghost" className="ml-auto h-7 px-2 text-xs" onClick={() => e.clearHeat(cameraId)} disabled={grid.seconds === 0}>
        <RotateCcw size={12} aria-hidden /> Start over
      </Button>
    </div>
  );
}

export default function CameraDetailPage() {
  const { id } = useParams<{ id: string }>();
  const e = useEngine();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [boxes, setBoxes] = useState(true);
  const [labels, setLabels] = useState(true);
  const [zones, setZones] = useState(true);
  const [heat, setHeat] = useState(false);
  const mounted = useRef(e.now);
  const cam = e.camera(id);

  if (!cam) {
    return (
      <div className="rounded-lg border border-dashed border-line-strong p-10 text-center">
        <p className="text-sm font-medium">This camera doesn't exist</p>
        <p className="mt-1 text-sm text-muted">It may have been removed.</p>
        <ButtonLink href="/cameras" className="mt-3">
          Back to cameras
        </ButtonLink>
      </div>
    );
  }

  const events = e.events.filter((ev) => ev.cameraId === id).slice(0, 8);
  const def = cam.def;
  const live = cam instanceof LiveCamera ? cam : null;
  const paused = live?.state === "idle";
  const quality = live && !live.offline ? live.qualityChecks() : def.quality;
  const score = live && !live.offline ? live.qualityScore(quality) : def.score;
  const detector = live?.detector.loaded;
  const health: [string, string][] = live
    ? [
        ["Detection speed", live.offline ? "–" : `${live.fps.toFixed(1)} fps`],
        ["Time per frame", live.offline ? "–" : `${Math.round(live.latency)} ms`],
        ["Picture", live.sourceSize.height ? `${live.sourceSize.width} × ${live.sourceSize.height}` : def.resolution || "–"],
        ...(live.def.source === "network" ? ([["Camera address", live.def.host || "–"], ["Connection", "Camera bridge"]] as [string, string][]) : []),
        ["Model", detector ? `${detector.modelName} (${detector.backend})` : "Not loaded"],
      ]
    : [
        ["Frame rate", cam.offline ? "–" : `${cam.fps.toFixed(1)} fps`],
        ["Latency", cam.offline ? "–" : `${Math.round(cam.latency)} ms`],
        ["Resolution", def.resolution],
      ];

  return (
    <div>
      <Link href="/cameras" className="mb-2 inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
        <ArrowLeft size={13} aria-hidden /> Cameras
      </Link>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-[-0.01em]">
            {def.name}
            <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", !cam.offline ? "text-ok" : paused ? "text-muted" : "text-crit")}>
              <span className={cn(cam.offline ? "h-1.5 w-1.5 rounded-full bg-current" : "live-dot")} aria-hidden />
              {!cam.offline ? "Live" : paused ? "Paused" : "Offline"}
            </span>
          </h1>
          <p className="flex min-w-0 items-center gap-1 truncate text-sm text-muted">
            <span className="font-mono text-xs">{def.code}</span> ·{" "}
            {live?.def.source === "webcam" ? <WebcamPicker cam={live} inline fallback={live.deviceLabel || def.location} /> : live?.deviceLabel || def.location}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editing && (
            <Button variant="ghost" onClick={() => e.resetZones(id)}>
              <RotateCcw size={14} aria-hidden /> Reset zones
            </Button>
          )}
          {live && live.state === "running" && !editing && (
            <Button onClick={() => live.stop()}>
              <Square size={13} aria-hidden /> Stop
            </Button>
          )}
          {live && paused && live.def.source !== "file" && (
            <Button onClick={() => live.resume()}>
              <Play size={14} aria-hidden /> Start
            </Button>
          )}
          <Button variant={editing ? "primary" : "secondary"} onClick={() => setEditing(!editing)} disabled={cam.offline}>
            <PenLine size={14} aria-hidden /> {editing ? "Done editing" : "Edit zones"}
          </Button>
        </div>
      </div>

      {editing ? (
        <Panel icon={<PenTool />} title="Zone editor" subtitle="Changes apply instantly and counts update as you draw" bodyClass="p-3">
          <ZoneEditor cameraId={id} />
        </Panel>
      ) : (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-3">
            <section className="overflow-hidden rounded-lg border border-line bg-surface">
              <InspectFeed cameraId={id} boxes={boxes} labels={labels} zones={zones} heat={heat} />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line px-3 py-2.5">
                <OverlaySwitch label="Boxes" checked={boxes} onChange={setBoxes} />
                <OverlaySwitch label="IDs and confidence" checked={labels} onChange={setLabels} />
                <OverlaySwitch label="Zones" checked={zones} onChange={setZones} />
                <OverlaySwitch label="Heatmap" checked={heat} onChange={setHeat} />
                <OverlaySwitch label="Privacy mode" checked={e.settings.privacy} onChange={(v) => e.updateSettings({ privacy: v })} />
                {!cam.offline && (
                  <span className="ml-auto text-xs text-muted tnum">
                    <span className="font-medium text-ink">{e.peopleOn(id)}</span> in view
                  </span>
                )}
              </div>
              {heat && <HeatNote cameraId={id} />}
            </section>
            <Panel icon={<Activity />} title="Recent activity">
              {events.length === 0 ? (
                <p className="p-4 text-sm text-muted">Nothing recorded yet. Events appear here as people cross this camera's lines.</p>
              ) : (
                <ul className="p-1.5">
                  {events.map((ev) => (
                    <li key={ev.id} className={cn("flex items-center gap-3 rounded-md px-2 py-1.5", ev.at > mounted.current && "row-in")}>
                      <span className="block aspect-video w-[72px] shrink-0 overflow-hidden rounded-[3px] bg-black"><FrameThumb frame={ev.frame} /></span>
                      <span className="min-w-0 flex-1 truncate text-sm">{ev.text}</span>
                      {ev.conf !== null && <span className="shrink-0 text-xs text-muted tnum">{Math.round(ev.conf * 100)}%</span>}
                      <span className="shrink-0 text-xs text-muted tnum">{agoText(e.now - ev.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
          <div className="min-w-0 space-y-3">
            <Panel icon={<LayoutGrid />} title="Zones" actions={<Button variant="ghost" onClick={() => setEditing(true)} disabled={cam.offline}>Edit</Button>}>
              <ZoneList cameraId={id} />
            </Panel>
            <Panel icon={<Gauge />} title="Stream health">
              <dl className="grid grid-cols-2 gap-px bg-line text-sm">
                {health.map(([k, v]) => (
                  <div key={k} className="bg-surface px-4 py-2.5">
                    <dt className="text-xs text-muted">{k}</dt>
                    <dd className="mt-0.5 font-mono text-xs tnum">{v}</dd>
                  </div>
                ))}
              </dl>
              {live && <p className="border-t border-line px-4 py-2.5 text-xs text-muted">Counting runs while this tab is open, and slows down if it's in the background.</p>}
            </Panel>
            <Panel icon={<Sparkles />} title="Camera quality" actions={score > 0 ? <Tag tone="accent">{score} · {scoreWord(score)}</Tag> : undefined}>
              <ul className="p-4 pt-3">
                {quality.length === 0 && <li className="text-sm text-muted">Measured once the camera is running.</li>}
                {quality.map((q) => {
                  const { Icon, cls, label } = LEVEL[q.level];
                  return (
                    <li key={q.label} className="flex items-start gap-2 py-1 text-sm">
                      <Icon size={14} className={cn("mt-[3px] shrink-0", cls)} aria-label={label} />
                      <span className="min-w-0">
                        {q.label}
                        <span className="block text-xs text-muted">{q.value}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Panel>
            {def.userAdded && (
              <Button
                variant="danger"
                className="w-full"
                onClick={() => {
                  e.removeCamera(id);
                  router.push("/cameras");
                }}
              >
                <Trash2 size={14} aria-hidden /> Remove camera
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
