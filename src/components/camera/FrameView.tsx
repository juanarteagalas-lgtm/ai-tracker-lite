"use client";

import { Pause, Play, VideoOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn, fmtClock } from "@/lib/format";
import { getEngine } from "@/engine";
import { floorPt, SCENES } from "@/sim/scenes";
import { drawDetections, drawTracks, drawZoneChips, drawZones, makeCanvas, renderScene } from "@/sim/render";
import { isLiveFrame, type Frame, type LiveFrame, type Zone } from "@/sim/types";
import { areaAnchor, pointInPolygon } from "@/vision/counting";

/** Evidence must match its claim, so zone counts come from the recorded frame, not the live feed. */
function zonesAsRecorded(zones: readonly Zone[], frame: Frame): Zone[] {
  let feet;
  if (isLiveFrame(frame)) {
    feet = frame.boxes.map((b) => areaAnchor(b.box));
  } else {
    const g = SCENES[frame.sceneId].g;
    feet = frame.agents.filter((a) => a.alpha > 0.4).map((a) => floorPt(g, a.x, a.z));
  }
  return zones.map((z) => (z.kind === "area" ? { ...z, count: feet.filter((p) => pointInPolygon(p, z.points)).length } : z));
}

const images = new WeakMap<LiveFrame, HTMLImageElement>();
const latestPaint = new WeakMap<HTMLCanvasElement, Frame>();

function imageFor(frame: LiveFrame) {
  let img = images.get(frame);
  if (!img) {
    img = new Image();
    img.src = frame.image;
    images.set(frame, img);
  }
  return img;
}

/** Draws one stored frame: used for event thumbnails and for each step of a clip. */
function paint(canvas: HTMLCanvasElement, frame: Frame, boxes: boolean, liveZones: readonly Zone[]) {
  const zones = zonesAsRecorded(liveZones, frame);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  latestPaint.set(canvas, frame);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (isLiveFrame(frame)) {
    const img = imageFor(frame);
    if (!img.complete || !img.naturalWidth) {
      // Decoding is async, and scrubbing may have moved on by the time this one is ready.
      img.onload = () => {
        if (latestPaint.get(canvas) === frame) paint(canvas, frame, boxes, liveZones);
      };
      return;
    }
    ctx.drawImage(img, 0, 0, w, h);
    if (zones.length) drawZones(ctx, w, h, dpr, zones, 0);
    if (boxes) drawTracks(ctx, w, h, dpr, frame.boxes, w / dpr > 300);
  } else {
    const sw = Math.min(960, Math.max(180, Math.round(w * 0.72)));
    const sensor = makeCanvas(sw, Math.round((sw * 9) / 16));
    renderScene(sensor.getContext("2d")!, sensor.width, sensor.height, frame.sceneId, frame.agents, { privacy: getEngine().settings.privacy, grain: w > 300 });
    ctx.drawImage(sensor, 0, 0, w, h);
    if (zones.length) drawZones(ctx, w, h, dpr, zones, 0);
    if (boxes) drawDetections(ctx, w, h, dpr, frame.sceneId, frame.agents, w / dpr > 300);
  }
  const areaZones = zones.filter((z) => z.kind === "area");
  if (areaZones.length) drawZoneChips(ctx, w, h, dpr, areaZones, w / dpr < 420);
}

/** One stored frame. */
export function FrameThumb({ frame, className }: { frame: Frame | null; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && frame) paint(ref.current, frame, true, []);
  }, [frame]);
  if (!frame) {
    return (
      <span className="grid h-full w-full place-items-center bg-[#0d0f12] text-[#8b93a1]">
        <VideoOff size={13} aria-hidden />
      </span>
    );
  }
  return <canvas ref={ref} className={cn("block h-full w-full bg-black", className)} aria-hidden />;
}

export function ClipPlayer({ frames, marker, at, cameraId }: { frames: Frame[]; marker: number; at: number; cameraId: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(marker);
  const [playing, setPlaying] = useState(false);
  const last = frames.length - 1;

  useEffect(() => {
    setIndex(marker);
    setPlaying(false);
  }, [marker, cameraId, at]);

  useEffect(() => {
    if (ref.current && frames[index]) paint(ref.current, frames[index], true, getEngine().zonesFor(cameraId));
  }, [index, frames, cameraId, frames.length]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => {
      if (frames[index]) paint(canvas, frames[index], true, getEngine().zonesFor(cameraId));
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [frames, index, cameraId]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setIndex((i) => {
        if (i >= last) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 200);
    return () => clearInterval(id);
  }, [playing, last]);

  const toggle = () => {
    if (!playing && index >= last) setIndex(0);
    setPlaying(!playing);
  };
  const stamp = at + ((index - marker) / 5) * 1000;
  const offset = (index - marker) / 5;

  return (
    <div>
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-black">
        <canvas ref={ref} className="absolute inset-0 h-full w-full" role="img" aria-label="Recorded evidence frame" />
        <span className="absolute top-2 right-2 rounded-sm bg-black/70 px-1.5 py-0.5 font-mono text-2xs text-[#e8eaed]">{fmtClock(stamp)}</span>
        {index === marker && <span className="absolute top-2 left-2 rounded-sm bg-[#22d3ee] px-1.5 py-0.5 text-2xs font-semibold text-[#042f37]">Alert frame</span>}
      </div>
      <div className="mt-2 flex items-center gap-3">
        <button type="button" onClick={toggle} aria-label={playing ? "Pause clip" : "Play clip"} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-md border border-line-strong bg-raised text-ink hover:bg-hover">
          {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
        </button>
        <div className="relative min-w-0 flex-1">
          <input
            type="range"
            aria-label="Scrub clip"
            min={0}
            max={last}
            value={Math.min(index, last)}
            onChange={(e) => {
              setPlaying(false);
              setIndex(Number(e.target.value));
            }}
            className="block w-full cursor-pointer accent-[var(--accent)]"
          />
          <span aria-hidden className="pointer-events-none absolute -top-1 h-1 w-0.5 -translate-x-1/2 bg-crit" style={{ left: `${(marker / Math.max(1, last)) * 100}%` }} />
        </div>
        <span className="w-14 shrink-0 text-right font-mono text-xs text-muted tnum">
          {offset >= 0 ? "+" : "−"}
          {Math.abs(offset).toFixed(1)}s
        </span>
      </div>
    </div>
  );
}
