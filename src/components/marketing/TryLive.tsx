"use client";

import { ArrowLeftRight, Camera, EyeOff, Loader2, ShieldCheck, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Toggle } from "@/components/ui/primitives";
import { cn } from "@/lib/format";
import { drawTracks, pixelate } from "@/sim/render";
import type { LiveBox } from "@/sim/types";
import { LineCounter, lineAnchor } from "@/vision/counting";
import { loadDetector } from "@/vision/detector";
import { Tracker } from "@/vision/tracker";

const W = 960;
const H = 540;
const FPS = 15;
/** Someone has to stay this long to count as seen, as in the app. */
const SEEN_AFTER_S = 1;
const LINE = [
  { x: 0.5, y: 0.08 },
  { x: 0.5, y: 0.92 },
];

type Stats = { inView: number; seen: number; toLeft: number; toRight: number };
type State = "idle" | "loading" | "running" | "error";

const startError = (err: unknown) => {
  const name = (err as DOMException)?.name;
  if (name === "NotAllowedError") return "Camera access was blocked. Allow it in your browser's site settings, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device.";
  if (name === "NotReadableError") return "Another app is using your camera. Close it, then try again.";
  return "Your camera couldn't be started.";
};

/**
 * The real people counter on a visitor's own webcam, right on the page. Detection runs in their
 * browser; the picture is never uploaded or saved, and nothing is kept once they stop.
 */
export function TryLive() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stopRef = useRef<() => void>(() => {});
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats>({ inView: 0, seen: 0, toLeft: 0, toRight: 0 });
  const [privacy, setPrivacy] = useState(false);
  const privacyRef = useRef(privacy);
  privacyRef.current = privacy;

  useEffect(() => () => stopRef.current(), []);

  async function start() {
    setError(null);
    setState("loading");
    let stream: MediaStream | null = null;
    try {
      const [detector, media] = await Promise.all([loadDetector(), navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })]);
      stream = media;
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();

      const frame = document.createElement("canvas");
      frame.width = W;
      frame.height = H;
      const fctx = frame.getContext("2d")!;
      const tracker = new Tracker();
      const line = new LineCounter({ aspect: W / H });
      const counted = new Set<number>();
      const totals = { seen: 0, toLeft: 0, toRight: 0 };
      let raf = 0;
      let last = 0;
      let lastStats = 0;

      const loop = (t: number) => {
        raf = requestAnimationFrame(loop);
        if (t - last < 1000 / FPS || video.readyState < 2) return;
        last = t;
        // Mirrored, like looking in a mirror, so walking right moves you right on screen.
        const scale = Math.min(W / video.videoWidth, H / video.videoHeight);
        const dw = video.videoWidth * scale;
        const dh = video.videoHeight * scale;
        fctx.fillStyle = "#000";
        fctx.fillRect(0, 0, W, H);
        fctx.save();
        fctx.translate(W, 0);
        fctx.scale(-1, 1);
        fctx.drawImage(video, (W - dw) / 2, (H - dh) / 2, dw, dh);
        fctx.restore();

        const seconds = t / 1000;
        const { active, ended } = tracker.update(detector.detect(frame, t), seconds);
        for (const tr of active) {
          if (!counted.has(tr.id) && seconds - tr.firstSeen >= SEEN_AFTER_S) {
            counted.add(tr.id);
            totals.seen++;
          }
          const sign = line.update(tr.id, lineAnchor(tr.box), LINE[0], LINE[1], seconds);
          // With the line drawn top to bottom, its positive side is the left of the picture.
          if (sign > 0) totals.toLeft++;
          else if (sign < 0) totals.toRight++;
        }
        for (const tr of ended) line.forget(tr.id);

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.round(canvas.clientWidth * dpr);
        const h = Math.round(canvas.clientHeight * dpr);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const boxes: LiveBox[] = active.map((tr) => ({ id: tr.id, box: tr.box, score: tr.score }));
        ctx.drawImage(frame, 0, 0, w, h);
        if (privacyRef.current) pixelate(ctx, frame, w, h, boxes);
        ctx.save();
        ctx.setLineDash([8 * dpr, 6 * dpr]);
        ctx.strokeStyle = "rgba(34,211,238,0.9)";
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.moveTo(LINE[0].x * w, LINE[0].y * h);
        ctx.lineTo(LINE[1].x * w, LINE[1].y * h);
        ctx.stroke();
        ctx.restore();
        drawTracks(ctx, w, h, dpr, boxes, true);

        if (t - lastStats > 200) {
          lastStats = t;
          setStats({ inView: active.length, ...totals });
        }
      };
      raf = requestAnimationFrame(loop);

      stopRef.current = () => {
        cancelAnimationFrame(raf);
        stream?.getTracks().forEach((tr) => tr.stop());
        video.srcObject = null;
        stopRef.current = () => {};
      };
      setState("running");
    } catch (err) {
      stream?.getTracks().forEach((tr) => tr.stop());
      setError(err instanceof DOMException ? startError(err) : "The people detector couldn't be loaded. Check your connection and try again.");
      setState("error");
    }
  }

  function stop() {
    stopRef.current();
    setState("idle");
  }

  const running = state === "running";

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div className="relative aspect-video w-full bg-black">
        <canvas ref={canvasRef} className={cn("absolute inset-0 h-full w-full", !running && "invisible")} role="img" aria-label="Your camera, with each detected person boxed" />
        {!running && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-[rgba(34,211,238,0.12)] text-[#22d3ee]">
              {state === "loading" ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <Camera size={22} aria-hidden />}
            </span>
            <p className="max-w-sm text-sm text-[#e8eaed]">{state === "loading" ? "Loading the people detector and starting your camera…" : "Turn on your camera and walk across the dotted line. Watch the counts change."}</p>
            {error && <p className="max-w-sm text-sm text-[#f87171]">{error}</p>}
            {state !== "loading" && (
              <Button variant="primary" onClick={start}>
                <Camera size={14} aria-hidden /> {error ? "Try again" : "Turn on my camera"}
              </Button>
            )}
          </div>
        )}
        {running && (
          <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-xs font-medium text-[#e8eaed]">
            <span className="live-dot text-[#34d399]" aria-hidden /> Live, on your device
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-px border-t border-line bg-line sm:grid-cols-4" aria-live="polite">
        {[
          { label: "In view now", value: stats.inView },
          { label: "People seen", value: stats.seen },
          { label: "Crossed to the right", value: stats.toRight },
          { label: "Crossed to the left", value: stats.toLeft },
        ].map((s) => (
          <div key={s.label} className="bg-surface p-4">
            <p className="text-xs text-muted">{s.label}</p>
            <p className="mt-1 text-3xl font-semibold tracking-[-0.02em] tnum">{s.value}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line px-4 py-3 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <ShieldCheck size={14} className="text-ok" aria-hidden /> Runs in your browser. Nothing is uploaded or saved.
        </span>
        <span className="flex items-center gap-1.5">
          <ArrowLeftRight size={14} aria-hidden /> The dotted line counts crossings in each direction.
        </span>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-2">
          <EyeOff size={14} aria-hidden /> Blur people
          <Toggle checked={privacy} onChange={setPrivacy} label="Blur people" />
        </label>
        {running && (
          <Button variant="ghost" className="h-7 px-2 text-xs" onClick={stop}>
            <Square size={12} aria-hidden /> Stop
          </Button>
        )}
      </div>
    </div>
  );
}
