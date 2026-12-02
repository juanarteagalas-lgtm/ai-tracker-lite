"use client";

import { FileVideo, Loader2, Play, RefreshCw, TriangleAlert, VideoOff } from "lucide-react";
import { useEffect, useRef } from "react";
import { agoText, cn, fmtClock } from "@/lib/format";
import { getEngine, useEngine } from "@/engine";
import { drawDetections, drawOsd, drawTracks, drawZoneChips, drawZones, feedTicker, makeCanvas, pixelate, renderScene, zoneColor } from "@/sim/render";
import { VW } from "@/sim/scenes";
import { Button } from "@/components/ui/primitives";
import { areaAnchor, pointInPolygon } from "@/vision/counting";
import { LiveCamera } from "@/vision/liveCamera";
import type { FrameAgent, LiveBox } from "@/sim/types";
import { paintHeat } from "@/vision/heat";

/** Staff boxes: a soft violet, apart from the cyan used for customers. */
export const STAFF_COLOR = "#c4b5fd";

type Props = {
  cameraId: string;
  boxes?: boolean;
  labels?: boolean;
  zones?: boolean;
  osd?: boolean;
  /** Small tiles only need compact zone chips. */
  compact?: boolean;
  privacy?: boolean;
  className?: string;
  /** Shades where people have spent the most time. */
  heat?: boolean;
};

/** A live camera view: the picture underneath, with crisp analytics overlays on top. */
export function CameraFeed({ cameraId, boxes = true, labels = true, zones = true, osd = false, compact = false, privacy, className, heat = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const opts = useRef({ boxes, labels, zones, osd, compact, privacy, heat });
  opts.current = { boxes, labels, zones, osd, compact, privacy, heat };

  useEffect(() => {
    const el = canvasRef.current;
    const elCtx = el?.getContext("2d");
    if (!el || !elCtx) return;
    const canvas: HTMLCanvasElement = el;
    const ctx: CanvasRenderingContext2D = elCtx;
    const sensor = makeCanvas(640, 360);
    const sctx = sensor.getContext("2d")!;
    const heatLayer = document.createElement("canvas");
    let heatPaintedAt = -Infinity;
    let visible = true;

    /** Draws the heatmap over the picture, repainting it from the grid about once a second. */
    function drawHeat(w: number, h: number) {
      const t = performance.now();
      if (t - heatPaintedAt > 1000) {
        heatPaintedAt = t;
        paintHeat(getEngine().heatFor(cameraId), heatLayer);
      }
      ctx.save();
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(heatLayer, 0, 0, w, h);
      ctx.restore();
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (!w || !h || (canvas.width === w && canvas.height === h)) return;
      canvas.width = w;
      canvas.height = h;
      const sw = Math.min(VW, Math.max(360, Math.round(w * 0.72)));
      sensor.width = sw;
      sensor.height = Math.round((sw * 9) / 16);
      draw();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    io.observe(canvas);

    function draw() {
      if (!visible || !canvas.width) return;
      const e = getEngine();
      const cam = e.camera(cameraId);
      if (!cam || cam.offline) return;
      const o = opts.current;
      const privacyOn = o.privacy ?? e.settings.privacy;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const camZones = e.zonesFor(cameraId);
      const w = canvas.width;
      const h = canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingQuality = "high";

      if (cam instanceof LiveCamera) {
        const people: LiveBox[] = cam.active.map((t) => ({ id: t.id, box: t.box, score: t.score }));
        ctx.drawImage(cam.frame, 0, 0, w, h);
        if (privacyOn) pixelate(ctx, cam.frame, w, h, people);
        if (o.heat) drawHeat(w, h);
        if (o.zones) drawZones(ctx, w, h, dpr, camZones, performance.now());
        if (o.boxes) {
          const flagged = camZones.filter((z) => z.kind === "area" && (z.restricted || (z.capacity && z.count > z.capacity)));
          const colorOf = (b: LiveBox) => {
            if (cam.isStaff(b.id)) return STAFF_COLOR;
            const zone = flagged.find((z) => pointInPolygon(areaAnchor(b.box), z.points));
            return zone ? zoneColor(zone) : null;
          };
          drawTracks(ctx, w, h, dpr, people, o.labels, colorOf);
        }
      } else {
        const id = cam.def.sceneId;
        renderScene(sctx, sensor.width, sensor.height, id, cam.agents, { privacy: privacyOn, grain: true });
        ctx.drawImage(sensor, 0, 0, w, h);
        if (o.heat) drawHeat(w, h);
        if (o.zones) drawZones(ctx, w, h, dpr, camZones, performance.now());
        if (o.boxes) {
          const flagged = camZones.filter((z) => z.kind === "area" && (z.restricted || (z.capacity && z.count > z.capacity)));
          const hit = (a: FrameAgent) => {
            if (a.look === 12 && e.staffTracking) return STAFF_COLOR;
            const agent = cam.agents.find((p) => p.id === a.id);
            if (!agent) return null;
            const zone = flagged.find((z) => pointInPolygon(agent.foot, z.points));
            return zone ? zoneColor(zone) : null;
          };
          drawDetections(ctx, w, h, dpr, id, cam.agents, o.labels, hit);
        }
      }
      if (o.zones) drawZoneChips(ctx, w, h, dpr, camZones, o.compact);
      if (o.osd) drawOsd(ctx, w, h, dpr, cam.def.code, cam.def.name, fmtClock(e.now));
    }
    resize();
    draw();
    const off = feedTicker.add(draw);
    return () => {
      off();
      ro.disconnect();
      io.disconnect();
    };
  }, [cameraId]);

  return (
    <div className={cn("relative aspect-video w-full overflow-hidden bg-black", className)}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" role="img" aria-label="Live camera view with detection overlays" />
      <Cover cameraId={cameraId} compact={compact} />
    </div>
  );
}

function Cover({ cameraId, compact }: { cameraId: string; compact: boolean }) {
  const e = useEngine();
  const cam = e.camera(cameraId);
  if (!cam) return null;
  if (cam instanceof LiveCamera) return <LiveCover cam={cam} compact={compact} />;
  if (!cam.offline) return null;
  const retrying = cam.reconnectAt > 0;
  return (
    <div className={cn("absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#0d0f12] px-3 text-center", compact && "pb-7")}>
      <VideoOff size={compact ? 16 : 28} className="text-[#8b93a1]" aria-hidden />
      <p className="text-xs font-medium text-[#e8eaed] sm:text-sm">{retrying ? "Reconnecting…" : "No signal"}</p>
      {!compact && <p className="text-xs text-[#8b93a1]">Last frame {agoText(e.now - cam.offlineSince)}</p>}
      {!compact && !retrying && (
        <Button
          className="relative z-[2] mt-1"
          onClick={(ev) => {
            ev.preventDefault();
            e.reconnectCamera(cameraId);
          }}
        >
          <RefreshCw size={14} aria-hidden /> Retry connection
        </Button>
      )}
    </div>
  );
}

/** Everything a real source can be doing other than showing a picture with working detection. */
function LiveCover({ cam, compact }: { cam: LiveCamera; compact: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  if (cam.state === "running") {
    const { status } = cam.detector;
    if (status === "ready") return null;
    const failed = status === "error";
    return (
      <span className="absolute bottom-2 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-sm bg-black/75 px-2 py-1 text-2xs font-medium whitespace-nowrap text-[#e8eaed]" role="status">
        {failed ? <TriangleAlert size={12} className="text-[#fbbf24]" aria-hidden /> : <Loader2 size={12} className="animate-spin" aria-hidden />}
        {failed ? "Detection couldn't start" : "Loading detection…"}
      </span>
    );
  }
  const isFile = cam.def.source === "file";
  const isNetwork = cam.def.source === "network";
  const starting = cam.state === "starting";
  const retrying = cam.reconnecting;
  const title = starting
    ? isNetwork
      ? "Connecting to the camera…"
      : "Starting…"
    : retrying
      ? compact
        ? "Reconnecting…"
        : (cam.error ?? "Reconnecting…")
      : cam.state === "error"
        ? compact
          ? "Needs attention"
          : (cam.error ?? "Something went wrong")
        : isFile
          ? "No video loaded"
          : "Camera paused";
  const Icon = starting ? Loader2 : retrying ? RefreshCw : cam.state === "error" ? TriangleAlert : isFile ? FileVideo : VideoOff;
  const idleHint = isFile ? "Videos aren't kept after a reload. Choose it again to keep counting." : isNetwork ? "Press Start to connect to it again." : "Cameras only turn on when you ask.";
  return (
    <div className={cn("absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#0d0f12] px-4 text-center", compact && "pb-7")}>
      <Icon size={compact ? 16 : 26} className={cn("text-[#8b93a1]", (starting || retrying) && "animate-spin", cam.state === "error" && !retrying && "text-[#fbbf24]")} aria-hidden />
      <p className="max-w-sm text-xs font-medium text-[#e8eaed] sm:text-sm">{title}</p>
      {!compact && retrying && <p className="text-xs text-[#8b93a1]">Trying again by itself. Counting picks up as soon as the picture is back.</p>}
      {!compact && !starting && (
        <>
          {cam.state === "idle" && <p className="text-xs text-[#8b93a1]">{idleHint}</p>}
          <Button
            variant="primary"
            className="relative z-[2] mt-1"
            onClick={(ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              if (isFile) fileRef.current?.click();
              else cam.resume();
            }}
          >
            {isFile ? <FileVideo size={14} aria-hidden /> : <Play size={14} aria-hidden />} {isFile ? "Choose video" : retrying ? "Try now" : cam.state === "error" ? "Try again" : "Start camera"}
          </Button>
          {isFile && (
            <input
              ref={fileRef}
              type="file"
              accept="video/*"
              className="hidden"
              aria-label="Choose a video file"
              onChange={(ev) => {
                const file = ev.target.files?.[0];
                if (file) void cam.startFile(file);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
