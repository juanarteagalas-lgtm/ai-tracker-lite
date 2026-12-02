import { LineCounter, lineAnchor, type Pt } from "./counting";
import { createDetector, type ModelKey, type PersonDetector } from "./detector";
import { Tracker, type Detection, type TrackerOptions } from "./tracker";

export type EvalOptions = {
  url: string;
  model?: ModelKey;
  /** Frames per second to analyze, which should match what real use achieves. */
  fps?: number;
  line?: [Pt, Pt];
  /** Stop after this many seconds of video. */
  maxSeconds?: number;
  tracker?: Partial<TrackerOptions>;
};

export type EvalResult = {
  model: string;
  backend: string;
  durationSeconds: number;
  frames: number;
  avgDetectMs: number;
  maxDetectMs: number;
  /** Everyone the tracker decided was a person, with when they were followed. */
  people: { id: number; from: number; to: number; meanScore: number; path: string }[];
  crossings: { t: number; direction: "positive" | "negative"; id: number }[];
  /** People in view at each whole second of video. */
  perSecond: number[];
  /** The detector's strongest score at each whole second, as a percentage, to see near misses. */
  bestScores: number[];
};

type Recording = { model: string; backend: string; duration: number; frames: Detection[][]; avgMs: number; maxMs: number };

const detectors = new Map<ModelKey, Promise<PersonDetector>>();
// Kept on the window so tuning the tracker with hot reload doesn't throw away minutes of detections.
const store = globalThis as unknown as { __aitrackerRecordings?: Map<string, Promise<Recording>> };
const recordings: Map<string, Promise<Recording>> = (store.__aitrackerRecordings ??= new Map());

async function record(url: string, model: ModelKey, fps: number, maxSeconds?: number): Promise<Recording> {
  if (!detectors.has(model)) detectors.set(model, createDetector(model));
  const detector = await detectors.get(model)!;

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error(`Could not load ${url}`));
  });

  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext("2d")!;
  const duration = Math.min(video.duration, maxSeconds ?? Infinity);
  const count = Math.floor(duration * fps);
  const frames: Detection[][] = [];
  let totalMs = 0;
  let maxMs = 0;

  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
      video.currentTime = i / fps;
    });
    const scale = Math.min(1280 / video.videoWidth, 720 / video.videoHeight);
    const w = video.videoWidth * scale;
    const h = video.videoHeight * scale;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 1280, 720);
    ctx.drawImage(video, (1280 - w) / 2, (720 - h) / 2, w, h);
    const before = performance.now();
    frames.push(detector.detect(canvas, before));
    const ms = performance.now() - before;
    totalMs += ms;
    maxMs = Math.max(maxMs, ms);
  }
  return { model: detector.modelName, backend: detector.backend, duration, frames, avgMs: totalMs / Math.max(1, count), maxMs };
}

/**
 * Measures counting against a known recording, frame by frame, so results don't depend on how
 * busy the machine is. Detections are kept, so re-running with different tracker settings is
 * instant. Developer tool: available as `__aitracker.evaluate` while running `npm run dev`.
 */
export async function evaluate(o: EvalOptions): Promise<EvalResult> {
  const model = o.model ?? "lite0";
  const fps = o.fps ?? 15;
  const key = `${o.url}|${model}|${fps}|${o.maxSeconds ?? ""}`;
  if (!recordings.has(key)) recordings.set(key, record(o.url, model, fps, o.maxSeconds));
  const rec = await recordings.get(key)!;

  const tracker = new Tracker(o.tracker);
  const counter = new LineCounter();
  const seen = new Map<number, { from: number; to: number; total: number; n: number; path: Pt[] }>();
  const crossings: EvalResult["crossings"] = [];
  const perSecond: number[] = [];
  const bestScores: number[] = [];

  rec.frames.forEach((dets, i) => {
    const t = i / fps;
    const { active } = tracker.update(dets, t);
    for (const track of active) {
      const entry = seen.get(track.id) ?? { from: t, to: t, total: 0, n: 0, path: [] };
      entry.to = t;
      entry.total += track.score;
      entry.n++;
      entry.path.push(lineAnchor(track.box));
      seen.set(track.id, entry);
      if (o.line) {
        const sign = counter.update(track.id, lineAnchor(track.box), o.line[0], o.line[1], t);
        if (sign !== 0) crossings.push({ t, direction: sign > 0 ? "positive" : "negative", id: track.id });
      }
    }
    if (i % fps === 0) {
      perSecond.push(active.length);
      bestScores.push(Math.round(dets.reduce((best, d) => Math.max(best, d.score), 0) * 100));
    }
  });

  return {
    model: rec.model,
    backend: rec.backend,
    durationSeconds: rec.duration,
    frames: rec.frames.length,
    avgDetectMs: Math.round(rec.avgMs * 10) / 10,
    maxDetectMs: Math.round(rec.maxMs),
    people: [...seen.entries()].map(([id, v]) => {
      const at = (f: number) => {
        const p = v.path[Math.floor((v.path.length - 1) * f)];
        return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
      };
      return { id, from: v.from, to: v.to, meanScore: Math.round((v.total / v.n) * 100) / 100, path: `${at(0)} > ${at(0.5)} > ${at(1)}` };
    }),
    crossings,
    perSecond,
    bestScores,
  };
}
