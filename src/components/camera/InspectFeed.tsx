"use client";

import { Download, Maximize2, Pause, Play, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CameraFeed } from "@/components/camera/CameraFeed";
import { Button } from "@/components/ui/primitives";
import { getEngine, useEngine, type AnyEngine } from "@/engine";
import { cn, fmtClock } from "@/lib/format";
import { renderScene } from "@/sim/render";
import { VH, VW } from "@/sim/scenes";
import type { FrameAgent, SceneId } from "@/sim/types";
import { LiveCamera } from "@/vision/liveCamera";

type Frozen = { at: number; cameraId: string } & ({ kind: "sim"; sceneId: SceneId; agents: FrameAgent[] } | { kind: "live"; image: HTMLCanvasElement });
/** The visible part of the picture: top-left corner in 0–1 units, and how far it's zoomed in. */
type View = { x: number; y: number; s: number };

const FIT: View = { x: 0, y: 0, s: 1 };
const MAX_ZOOM = 12;
const clampView = (v: View): View => {
  const s = Math.min(MAX_ZOOM, Math.max(1, v.s));
  const span = 1 / s;
  return { s, x: Math.min(1 - span, Math.max(0, v.x)), y: Math.min(1 - span, Math.max(0, v.y)) };
};
/** Zooms by `factor` while keeping the point at (px, py) of the viewer, in 0–1 units, in place. */
const zoomAt = (v: View, factor: number, px = 0.5, py = 0.5): View => {
  const s = Math.min(MAX_ZOOM, Math.max(1, v.s * factor));
  return clampView({ s, x: v.x + px / v.s - px / s, y: v.y + py / v.s - py / s });
};

/** Freezes what a camera sees right now. */
function freeze(e: AnyEngine, cameraId: string): Frozen | null {
  const cam = e.camera(cameraId);
  if (!cam || cam.offline) return null;
  const at = e.now;
  if (cam instanceof LiveCamera) {
    const image = document.createElement("canvas");
    image.width = cam.frame.width;
    image.height = cam.frame.height;
    image.getContext("2d")!.drawImage(cam.frame, 0, 0);
    return { at, cameraId, kind: "live", image };
  }
  const frame = cam.capture();
  return { at, cameraId, kind: "sim", sceneId: frame.sceneId, agents: frame.agents };
}

type Props = { cameraId: string; osd?: boolean; boxes?: boolean; labels?: boolean; zones?: boolean; heat?: boolean; className?: string };

/** A camera view you can pause and zoom into, to look closely at a moment. */
export function InspectFeed({ cameraId, osd = true, boxes, labels, zones, heat, className }: Props) {
  const e = useEngine();
  const cam = e.camera(cameraId);
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [view, setView] = useState<View>(FIT);
  const viewRef = useRef(view);
  viewRef.current = view;
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anim = useRef(0);
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);

  const animateTo = useCallback((target: View) => {
    cancelAnimationFrame(anim.current);
    const from = viewRef.current;
    const to = clampView(target);
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 220);
      const ease = 1 - (1 - k) ** 3;
      setView({ x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease, s: from.s + (to.s - from.s) * ease });
      if (k < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }, []);

  const pause = useCallback(() => {
    const f = freeze(getEngine(), cameraId);
    if (f) setFrozen(f);
    return f;
  }, [cameraId]);
  const resume = useCallback(() => {
    cancelAnimationFrame(anim.current);
    setFrozen(null);
    setView(FIT);
  }, []);
  const zoom = (factor: number) => {
    if (!frozen && !pause()) return;
    animateTo(zoomAt(viewRef.current, factor));
  };

  // Leaving the page or switching camera drops the paused picture.
  useEffect(() => resume, [cameraId, resume]);

  // Draws the paused picture at the current zoom. Simulated footage is redrawn sharply at any zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!frozen || !canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(canvas.clientWidth * dpr);
    const H = Math.round(canvas.clientHeight * dpr);
    if (!W || !H) return;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    if (frozen.kind === "sim") {
      renderScene(ctx, W, H, frozen.sceneId, frozen.agents, { privacy: getEngine().settings.privacy, view: { x: view.x * VW, y: view.y * VH, w: VW / view.s, h: VH / view.s } });
    } else {
      const { image } = frozen;
      ctx.drawImage(image, view.x * image.width, view.y * image.height, image.width / view.s, image.height / view.s, 0, 0, W, H);
    }
  }, [frozen, view]);

  // Wheel zoom needs a non-passive listener to stop the page scrolling instead.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if (!frozen) return;
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      cancelAnimationFrame(anim.current);
      setView((v) => zoomAt(v, Math.exp(-ev.deltaY * 0.0018), (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [frozen]);

  const onKey = (ev: React.KeyboardEvent) => {
    if ((ev.target as HTMLElement).tagName === "INPUT") return;
    if (ev.key === " " || ev.key === "k") {
      ev.preventDefault();
      if (frozen) resume();
      else pause();
    } else if (ev.key === "+" || ev.key === "=") zoom(1.6);
    else if (ev.key === "-") zoom(1 / 1.6);
    else if (ev.key === "0") animateTo(FIT);
    else if (ev.key === "Escape" && frozen) resume();
  };

  const download = () => {
    const canvas = canvasRef.current;
    if (!canvas || !frozen) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${cam?.def.code ?? "camera"}-${new Date(frozen.at).toISOString().replace(/[:.]/g, "-")}.png`;
    a.click();
  };

  const offline = !cam || cam.offline;

  return (
    <div className={className}>
      <div
        ref={boxRef}
        tabIndex={0}
        onKeyDown={onKey}
        aria-label={frozen ? "Paused camera picture. Scroll to zoom, drag to move." : "Live camera picture. Press space to pause."}
        className={cn("relative aspect-video w-full overflow-hidden bg-black outline-none focus-visible:ring-2 focus-visible:ring-accent", frozen && (view.s > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"))}
        onPointerDown={(ev) => {
          if (!frozen || (ev.target as HTMLElement).closest("button")) return;
          (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
          cancelAnimationFrame(anim.current);
          drag.current = { x: ev.clientX, y: ev.clientY, view: viewRef.current };
        }}
        onPointerMove={(ev) => {
          const d = drag.current;
          if (!d) return;
          const r = ev.currentTarget.getBoundingClientRect();
          const dx = (ev.clientX - d.x) / r.width;
          const dy = (ev.clientY - d.y) / r.height;
          setView(clampView({ s: d.view.s, x: d.view.x - dx / d.view.s, y: d.view.y - dy / d.view.s }));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onDoubleClick={(ev) => {
          if (!frozen) return;
          const r = ev.currentTarget.getBoundingClientRect();
          animateTo(zoomAt(viewRef.current, 2, (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height));
        }}
      >
        {frozen ? (
          <>
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />
            <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-2xs font-medium text-[#e8eaed] ring-1 ring-white/10 backdrop-blur-sm">
              <Pause size={11} aria-hidden /> Paused at {fmtClock(frozen.at)}
            </span>
            {view.s > 1.01 && <span className="pointer-events-none absolute top-2 right-2 rounded-full bg-black/70 px-2.5 py-1 font-mono text-2xs text-[#e8eaed] ring-1 ring-white/10 tnum">{view.s.toFixed(1)}×</span>}
            {view.s > 1.01 && <Minimap view={view} />}
          </>
        ) : (
          <CameraFeed cameraId={cameraId} osd={osd} boxes={boxes} labels={labels} zones={zones} heat={heat} />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-surface px-2 py-2">
        <Button variant={frozen ? "primary" : "secondary"} onClick={() => (frozen ? resume() : pause())} disabled={!frozen && offline} aria-keyshortcuts="Space">
          {frozen ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />} {frozen ? "Back to live" : "Pause"}
        </Button>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <Button variant="ghost" onClick={() => zoom(1 / 1.6)} disabled={!frozen || view.s <= 1} aria-label="Zoom out">
          <ZoomOut size={15} aria-hidden />
        </Button>
        <Button variant="ghost" onClick={() => zoom(1.6)} disabled={offline && !frozen} aria-label="Zoom in">
          <ZoomIn size={15} aria-hidden />
        </Button>
        <Button variant="ghost" onClick={() => animateTo(FIT)} disabled={!frozen || view.s <= 1} aria-label="Fit the whole picture">
          <Maximize2 size={14} aria-hidden />
        </Button>
        <Button variant="ghost" onClick={download} disabled={!frozen} aria-label="Save this picture">
          <Download size={14} aria-hidden />
        </Button>
        <p className="ml-auto hidden text-xs text-muted md:block">{frozen ? "Scroll to zoom, drag to move." : "Pause to zoom in and look closer. Everything keeps running in the background."}</p>
      </div>
    </div>
  );
}

/** Where the zoomed-in view sits within the whole picture. */
function Minimap({ view }: { view: View }) {
  return (
    <span className="pointer-events-none absolute right-2 bottom-2 block h-[54px] w-24 rounded-sm bg-black/60 ring-1 ring-white/20" aria-hidden>
      <span className="absolute border border-[#22d3ee] bg-[#22d3ee]/15" style={{ left: `${view.x * 100}%`, top: `${view.y * 100}%`, width: `${100 / view.s}%`, height: `${100 / view.s}%` }} />
    </span>
  );
}
