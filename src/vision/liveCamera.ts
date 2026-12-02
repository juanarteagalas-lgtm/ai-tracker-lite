// © 2026 Enrique Villegas. All rights reserved.
import { detectorStatus, loadDetector, loadedDetector } from "./detector";
import { areaAnchor, LineCounter, lineAnchor, pointInPolygon } from "./counting";
import { Tracker, type Detection, type Track } from "./tracker";
import { BridgeError, readStream, type StreamStatus } from "./bridge";
import { pixelate } from "@/sim/render";
import { matchesUniform, rgbToHex, StaffVoter, torsoColor, type Uniform } from "@/staff/uniform";

/** Shirt colors are read from a small copy of the frame, a few times a second. */
const SHIRT_W = 320;
const SHIRT_H = 180;
const SHIRT_EVERY_MS = 200;
import type { CameraInfo, Frame, LiveFrame, QualityItem, Zone } from "@/sim/types";

export type LiveSource = "webcam" | "file" | "network";
export type LiveState = "idle" | "starting" | "running" | "error";
export type LiveCameraDef = CameraInfo & {
  source: LiveSource;
  deviceId?: string;
  fileName?: string;
  /** For network cameras: the camera's id in the bridge, which holds its address and login. */
  bridgeId?: string;
  /** For network cameras: the camera's IP address or hostname, for display only. */
  host?: string;
};

const FRAME_W = 1280;
const FRAME_H = 720;
const TARGET_FPS = 15;
const CAPTURE_HZ = 5;
const BUFFER_SECONDS = 24;
const THUMB_W = 480;
const THUMB_H = 270;
/** A sighting has to last this long to count as a person seen (seconds). In a crowd, passing
 * behind someone breaks a track into fragments, and most of them are shorter than this. */
const COUNT_AFTER_SECONDS = 1;
/** A network camera that sends nothing for this long is treated as lost (ms). */
const STALL_MS = 6000;
/** Early hiccups while a network camera first connects aren't shown, unless they last this long (ms). */
const START_GRACE_MS = 8000;

export type LiveHandlers = {
  zones: () => Zone[];
  /** What staff wear, if the site has set it. */
  uniform: () => Uniform | null;
  privacy: () => boolean;
  onCross: (cam: LiveCamera, zone: Zone, direction: "in" | "out", track: Track) => void;
  onPersonStart: (cam: LiveCamera, track: Track) => void;
  onPersonEnd: (cam: LiveCamera, track: Track, seconds: number) => void;
  onCapture: (cam: LiveCamera, frame: Frame) => void;
  onChange: (cam: LiveCamera) => void;
};

const startError = (err: unknown) => {
  const name = (err as DOMException)?.name;
  if (name === "NotAllowedError") return "Camera access was blocked. Allow it in your browser's site settings, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device.";
  if (name === "NotReadableError") return "Another app is using this camera. Close it, then try again.";
  return "The camera couldn't be started.";
};

/**
 * A real video source running through the detection pipeline. Each step draws the source onto
 * one fixed 16:9 canvas, so detection, display, zones and clips all share a single coordinate
 * space no matter what shape the source is. A portrait phone video simply gets side bars.
 */
export class LiveCamera {
  readonly isLive = true;
  state: LiveState = "idle";
  error: string | null = null;
  offlineSince = 0;
  reconnectAt = 0;
  fps = 0;
  latency = 0;
  active: Track[] = [];
  buffer: Frame[] = [];
  frame: HTMLCanvasElement;
  deviceLabel = "";
  sourceSize = { width: 0, height: 0, frameRate: 0 };
  brightness: number | null = null;
  def: LiveCameraDef;

  private handlers: LiveHandlers;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private objectUrl: string | null = null;
  private frameCtx: CanvasRenderingContext2D;
  private thumb: HTMLCanvasElement;
  private probe: CanvasRenderingContext2D;
  private shirtCtx: CanvasRenderingContext2D | null = null;
  private lastShirtAt = 0;
  private voter = new StaffVoter();
  private tracker = new Tracker();
  private counters = new Map<string, LineCounter>();
  private announced = new Set<number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastStepAt = 0;
  private lastVideoTime = 0;
  private lastCaptureAt = 0;
  private lastProbeAt = 0;
  private lost = false;
  // Network cameras: frames arrive as JPEGs from the bridge and are decoded into a bitmap.
  private abort: AbortController | null = null;
  private bitmap: ImageBitmap | null = null;
  private bitmapFresh = false;
  private decoding = false;
  private pendingJpeg: Blob | null = null;
  private lastFrameAt = 0;
  private lastArrivalAt = 0;
  private arrivalGap = 0;
  private startGrace: ReturnType<typeof setTimeout> | null = null;
  private graceError: string | null = null;
  private bridgeInfo: StreamStatus | null = null;

  constructor(def: LiveCameraDef, handlers: LiveHandlers) {
    this.def = def;
    this.handlers = handlers;
    this.frame = document.createElement("canvas");
    this.frame.width = FRAME_W;
    this.frame.height = FRAME_H;
    this.frameCtx = this.frame.getContext("2d")!;
    this.thumb = document.createElement("canvas");
    this.thumb.width = THUMB_W;
    this.thumb.height = THUMB_H;
    const probe = document.createElement("canvas");
    probe.width = 32;
    probe.height = 18;
    this.probe = probe.getContext("2d", { willReadFrequently: true })!;
  }

  get offline() {
    return this.state !== "running";
  }

  /** Only an unexpected loss should alert. Someone pressing stop isn't an incident. */
  get alertableOffline() {
    return this.lost && this.state === "error";
  }

  /** A network camera that dropped out and is trying again by itself. */
  get reconnecting() {
    return this.state === "error" && !!this.abort;
  }

  /** Starts the source again the way it was set up: the same webcam, or the same network camera. */
  resume() {
    if (this.def.source === "webcam") void this.startWebcam();
    else if (this.def.source === "network") this.startNetwork();
  }

  get detector() {
    return { status: detectorStatus(), loaded: loadedDetector() };
  }

  /** True once someone has been seen in the staff uniform for long enough. */
  isStaff(id: number) {
    return !!this.handlers.uniform() && this.voter.isStaff(id);
  }

  /** Customers in view. Staff in uniform are counted apart. */
  peopleInView() {
    return this.state === "running" ? this.active.filter((t) => !this.isStaff(t.id)).length : 0;
  }

  people() {
    return this.state === "running" ? this.active.map((t) => ({ id: t.id, p: areaAnchor(t.box), staff: this.isStaff(t.id) })) : [];
  }

  confidence() {
    if (!this.active.length) return null;
    return this.active.reduce((a, t) => a + t.score, 0) / this.active.length;
  }

  /**
   * Starts a webcam: built in, plugged in over USB, or a phone acting as one. A camera picked by
   * hand must be that exact one; a remembered one falls back to another if it's unplugged.
   */
  async startWebcam(deviceId = this.def.deviceId, exact = false) {
    this.beginStart();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // With no camera chosen yet, prefer the one facing away from the screen: on a phone that's
        // the back camera, which is the one pointed at the room. Computers just use their webcam.
        video: { width: { ideal: FRAME_W }, height: { ideal: FRAME_H }, frameRate: { ideal: 30 }, ...(deviceId ? { deviceId: exact ? { exact: deviceId } : { ideal: deviceId } } : { facingMode: { ideal: "environment" } }) },
      });
      this.stream = stream;
      const track = stream.getVideoTracks()[0];
      this.deviceLabel = track?.label ?? "";
      track?.addEventListener("ended", () => this.handleLost());
      await this.attachVideo((v) => {
        v.srcObject = stream;
      });
      this.def.deviceId = track?.getSettings().deviceId ?? deviceId;
    } catch (err) {
      this.fail(startError(err));
    }
  }

  /** Runs the pipeline on a recording. The video is only read in this browser, never uploaded. */
  async startFile(file: File | string) {
    this.beginStart();
    try {
      const url = typeof file === "string" ? file : URL.createObjectURL(file);
      if (typeof file !== "string") this.objectUrl = url;
      this.def.fileName = typeof file === "string" ? file.split("/").pop() : file.name;
      this.deviceLabel = this.def.fileName ?? "";
      await this.attachVideo((v) => {
        v.loop = true;
        v.src = url;
      });
    } catch {
      this.fail("This video couldn't be played. Try an MP4 or WebM file.");
    }
  }

  /**
   * Starts a network camera through the bridge. If the camera or the bridge drops out, it keeps
   * trying by itself, and counting picks up again as soon as frames come back.
   */
  startNetwork() {
    const id = this.def.bridgeId;
    this.beginStart();
    this.deviceLabel = this.def.host ?? "";
    if (!id) return this.fail("This camera isn't linked to the camera bridge. Remove it and add it again.");
    const abort = new AbortController();
    this.abort = abort;
    // Some cameras take a moment to accept a new viewer right after the connection test.
    this.startGrace = setTimeout(() => {
      this.startGrace = null;
      if (this.state === "starting" && this.graceError) this.networkLost(this.graceError);
    }, START_GRACE_MS);
    void this.pump(id, abort.signal);
  }

  private async pump(id: string, signal: AbortSignal) {
    let delay = 1000;
    while (!signal.aborted) {
      try {
        for await (const msg of readStream(id, signal)) {
          if (msg.kind === "frame") {
            delay = 1000;
            this.receive(msg.jpeg, signal);
          } else {
            this.bridgeInfo = msg.status.width ? msg.status : this.bridgeInfo;
            if (msg.status.state === "reconnecting" || (msg.status.error && msg.status.state !== "live")) this.networkLost(msg.status.error ?? "Reconnecting to the camera…");
          }
        }
        if (!signal.aborted) this.networkLost("The camera bridge closed the connection. Reconnecting…");
      } catch (err) {
        if (signal.aborted) return;
        if (err instanceof BridgeError && err.status === 404) {
          this.abort = null;
          return this.fail("This camera is no longer set up in the camera bridge. Remove it and add it again.");
        }
        this.networkLost(err instanceof Error ? err.message : "Lost the connection to the camera bridge.");
      }
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 10000);
    }
  }

  /** Decodes the newest frame. If frames arrive faster than they decode, the extras are skipped. */
  private receive(jpeg: Blob, signal: AbortSignal) {
    const now = performance.now();
    // Frames can arrive in bursts, so average the gaps between them rather than the rates.
    if (this.lastArrivalAt) {
      const gap = Math.min(now - this.lastArrivalAt, 2000);
      this.arrivalGap = this.arrivalGap ? this.arrivalGap * 0.95 + gap * 0.05 : gap;
    }
    this.lastArrivalAt = now;
    if (this.decoding) {
      this.pendingJpeg = jpeg;
      return;
    }
    this.decoding = true;
    createImageBitmap(jpeg)
      .then((bmp) => {
        if (signal.aborted) return bmp.close();
        this.bitmap?.close();
        this.bitmap = bmp;
        this.bitmapFresh = true;
        this.lastFrameAt = performance.now();
        if (this.state !== "running") this.networkLive(bmp);
      })
      .catch(() => {})
      .finally(() => {
        this.decoding = false;
        const next = this.pendingJpeg;
        this.pendingJpeg = null;
        if (next && !signal.aborted) this.receive(next, signal);
      });
  }

  private networkLive(bmp: ImageBitmap) {
    this.state = "running";
    this.error = null;
    this.lost = false;
    this.offlineSince = 0;
    this.lastStepAt = 0;
    const info = this.bridgeInfo;
    this.sourceSize = { width: info?.width ?? bmp.width, height: info?.height ?? bmp.height, frameRate: 0 };
    this.handlers.onChange(this);
    loadDetector()
      .catch(() => {})
      .finally(() => this.handlers.onChange(this));
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(this.step, 0);
  }

  /** The picture stopped. Counting pauses, and the camera keeps trying to reconnect. */
  private networkLost(message: string) {
    if (!this.abort) return;
    if (this.state === "starting" && this.startGrace) {
      this.graceError = message;
      return;
    }
    if (this.state === "error" && this.error === message) return;
    // A camera that's set up is meant to be always on, so any outage is worth an alert.
    if (this.state === "running" || !this.def.draft) this.lost = true;
    if (this.state !== "error") this.offlineSince = Date.now();
    if (this.state === "running") this.closeTracks();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.state = "error";
    this.error = message;
    this.fps = 0;
    this.handlers.onChange(this);
  }

  private beginStart() {
    this.teardownSource();
    this.state = "starting";
    this.error = null;
    this.lost = false;
    this.handlers.onChange(this);
  }

  private async attachVideo(configure: (v: HTMLVideoElement) => void) {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    // Safari only keeps decoding video that's in the document, so it stays in, out of sight.
    v.style.cssText = "position:fixed;left:-1px;top:-1px;width:1px;height:1px;opacity:0;pointer-events:none";
    v.setAttribute("aria-hidden", "true");
    document.body.appendChild(v);
    this.video = v;
    configure(v);
    await v.play();
    const settings = this.stream?.getVideoTracks()[0]?.getSettings();
    this.sourceSize = { width: v.videoWidth, height: v.videoHeight, frameRate: settings?.frameRate ?? 0 };
    this.state = "running";
    this.offlineSince = 0;
    this.lastStepAt = 0;
    this.lastVideoTime = 0;
    this.handlers.onChange(this);
    loadDetector()
      .catch(() => {})
      .finally(() => this.handlers.onChange(this));
    this.timer = setTimeout(this.step, 0);
  }

  private handleLost() {
    if (this.state !== "running") return;
    this.lost = true;
    this.fail("The camera was disconnected.");
  }

  private fail(message: string) {
    if (this.state === "running") this.closeTracks();
    this.teardownSource();
    this.state = "error";
    this.error = message;
    this.offlineSince = Date.now();
    this.handlers.onChange(this);
  }

  stop() {
    this.closeTracks();
    this.teardownSource();
    this.state = "idle";
    this.error = null;
    this.offlineSince = Date.now();
    this.fps = 0;
    this.latency = 0;
    this.handlers.onChange(this);
  }

  private closeTracks() {
    this.restartTracking();
    for (const z of this.handlers.zones()) if (z.kind === "area") z.count = 0;
  }

  private teardownSource() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video.removeAttribute("src");
      this.video.remove();
      this.video = null;
    }
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.abort?.abort();
    this.abort = null;
    this.bitmap?.close();
    this.bitmap = null;
    this.bitmapFresh = false;
    this.pendingJpeg = null;
    this.lastArrivalAt = 0;
    this.arrivalGap = 0;
    if (this.startGrace) clearTimeout(this.startGrace);
    this.startGrace = null;
    this.graceError = null;
  }

  /** Puts the newest picture on the frame canvas. Returns false if there's nothing new. */
  private drawSource() {
    const video = this.video;
    if (video) {
      if (video.readyState < 2 || video.videoWidth === 0 || video.paused) return false;
      if (video.currentTime < this.lastVideoTime - 0.5) this.restartTracking(); // A file looped.
      this.lastVideoTime = video.currentTime;
      drawContained(this.frameCtx, video, video.videoWidth, video.videoHeight, FRAME_W, FRAME_H);
      return true;
    }
    if (!this.bitmap || !this.bitmapFresh) return false;
    this.bitmapFresh = false;
    drawContained(this.frameCtx, this.bitmap, this.bitmap.width, this.bitmap.height, FRAME_W, FRAME_H);
    return true;
  }

  private step = () => {
    if (this.state !== "running") return;
    const started = performance.now();
    if (this.abort && started - this.lastFrameAt > STALL_MS) return this.networkLost("No picture from the camera for a few seconds. Reconnecting…");
    const drew = this.drawSource();
    if (drew) {
      const detector = loadedDetector();
      if (detector) this.analyze(detector.detect(this.frame, started), started);
      this.maybeProbe(started);
      this.maybeCapture(started);
    }
    const elapsed = performance.now() - started;
    // Never let detection take more than about two thirds of the main thread, so the UI stays responsive.
    // With nothing new from a network camera yet, look again soon rather than missing the next frame.
    const delay = drew || !this.abort ? Math.max(1000 / TARGET_FPS - elapsed, elapsed * 0.5, 4) : 8;
    this.timer = setTimeout(this.step, delay);
  };

  private analyze(dets: Detection[], startedAt: number) {
    const now = performance.now();
    const seconds = now / 1000;
    this.latency = this.latency ? this.latency * 0.9 + (now - startedAt) * 0.1 : now - startedAt;
    if (this.lastStepAt) {
      const rate = 1000 / Math.max(1, startedAt - this.lastStepAt);
      this.fps = this.fps ? this.fps * 0.9 + rate * 0.1 : rate;
    }
    this.lastStepAt = startedAt;

    const result = this.tracker.update(dets, seconds);
    this.active = result.active;
    this.readShirts(now);
    for (const track of this.active) {
      // Staff aren't customers, so they don't add to people seen or time in view.
      if (this.isStaff(track.id)) continue;
      if (!this.announced.has(track.id) && seconds - track.firstSeen >= COUNT_AFTER_SECONDS) {
        this.announced.add(track.id);
        this.handlers.onPersonStart(this, track);
      }
    }

    for (const zone of this.handlers.zones()) {
      if (zone.kind === "area") {
        zone.count = this.active.filter((t) => !this.isStaff(t.id) && pointInPolygon(areaAnchor(t.box), zone.points)).length;
      } else if (zone.points.length === 2) {
        let counter = this.counters.get(zone.id);
        if (!counter) {
          counter = new LineCounter();
          this.counters.set(zone.id, counter);
        }
        for (const track of this.active) {
          const sign = counter.update(track.id, lineAnchor(track.box), zone.points[0], zone.points[1], seconds);
          if (sign === 0 || this.isStaff(track.id)) continue;
          this.handlers.onCross(this, zone, (zone.flip ? -sign : sign) > 0 ? "in" : "out", track);
        }
      }
    }
    for (const track of result.ended) this.endPerson(track, track.lastSeen - track.firstSeen);
  }

  private endPerson(track: Track, seconds: number) {
    this.counters.forEach((c) => c.forget(track.id));
    this.voter.forget(track.id);
    if (this.announced.delete(track.id)) this.handlers.onPersonEnd(this, track, seconds);
  }

  private shirtPixels() {
    if (!this.shirtCtx) {
      const c = document.createElement("canvas");
      c.width = SHIRT_W;
      c.height = SHIRT_H;
      this.shirtCtx = c.getContext("2d", { willReadFrequently: true })!;
    }
    this.shirtCtx.drawImage(this.frame, 0, 0, SHIRT_W, SHIRT_H);
    return this.shirtCtx.getImageData(0, 0, SHIRT_W, SHIRT_H).data;
  }

  /** Checks what everyone in view is wearing against the staff uniform. */
  private readShirts(now: number) {
    const uniform = this.handlers.uniform();
    if (!uniform || !this.active.length || now - this.lastShirtAt < SHIRT_EVERY_MS) return;
    this.lastShirtAt = now;
    const px = this.shirtPixels();
    for (const t of this.active) {
      const shirt = torsoColor(px, SHIRT_W, SHIRT_H, t.box);
      if (shirt) this.voter.vote(t.id, matchesUniform(shirt, uniform));
    }
  }

  /** The shirt color of the biggest person in view, for setting the staff uniform. */
  sampleShirt(): string | null {
    if (this.state !== "running" || !this.active.length) return null;
    const biggest = [...this.active].sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
    const shirt = torsoColor(this.shirtPixels(), SHIRT_W, SHIRT_H, biggest.box);
    if (!shirt) return null;
    this.voter.clear();
    return rgbToHex(shirt);
  }

  private restartTracking() {
    const t = performance.now() / 1000;
    for (const track of this.tracker.reset()) this.endPerson(track, t - track.firstSeen);
    this.counters.forEach((c) => c.clear());
    this.voter.clear();
    this.active = [];
  }

  private maybeProbe(now: number) {
    if (now - this.lastProbeAt < 1000) return;
    this.lastProbeAt = now;
    this.probe.drawImage(this.frame, 0, 0, 32, 18);
    const px = this.probe.getImageData(0, 0, 32, 18).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    this.brightness = sum / (px.length / 4);
  }

  /** Grabs the current frame as a small JPEG, for event thumbnails and alert clips. */
  snapshot(): LiveFrame {
    const ctx = this.thumb.getContext("2d")!;
    ctx.drawImage(this.frame, 0, 0, THUMB_W, THUMB_H);
    const boxes = this.active.map((t) => ({ id: t.id, box: { ...t.box }, score: t.score }));
    if (this.handlers.privacy()) pixelate(ctx, this.frame, THUMB_W, THUMB_H, boxes);
    return { t: performance.now() / 1000, image: this.thumb.toDataURL("image/jpeg", 0.6), boxes };
  }

  private maybeCapture(now: number) {
    if (now - this.lastCaptureAt < 1000 / CAPTURE_HZ) return;
    this.lastCaptureAt = now;
    const frame = this.snapshot();
    this.buffer.push(frame);
    if (this.buffer.length > BUFFER_SECONDS * CAPTURE_HZ) this.buffer.shift();
    this.handlers.onCapture(this, frame);
  }

  /** Quality checks measured from the actual stream. */
  qualityChecks(): QualityItem[] {
    const { width, height } = this.sourceSize;
    // For a network camera, the camera's own frame rate. The bridge only passes on 15 a second.
    const frameRate = this.def.source === "network" ? (this.bridgeInfo?.fps ?? (this.arrivalGap ? 1000 / this.arrivalGap : 0)) : this.sourceSize.frameRate;
    const items: QualityItem[] = [];
    if (height) items.push({ label: "Resolution", value: `${width} × ${height}`, level: height >= 720 ? "good" : height >= 480 ? "fair" : "poor" });
    if (frameRate) items.push({ label: "Frame rate", value: `${Math.round(frameRate)} fps`, level: frameRate >= 15 ? "good" : frameRate >= 8 ? "fair" : "poor" });
    if (this.brightness !== null) {
      const b = this.brightness;
      items.push({ label: "Lighting", value: b < 40 ? "Too dark" : b < 70 ? "Dim" : b > 220 ? "Very bright" : "Good", level: b < 40 ? "poor" : b < 70 || b > 220 ? "fair" : "good" });
    }
    if (this.fps > 0) items.push({ label: "Detection speed", value: `${this.fps.toFixed(1)} fps`, level: this.fps >= 8 ? "good" : this.fps >= 4 ? "fair" : "poor" });
    return items;
  }

  qualityScore(items = this.qualityChecks()) {
    if (!items.length) return 0;
    const value = { good: 100, fair: 68, poor: 30 };
    return Math.round(items.reduce((a, i) => a + value[i.level], 0) / items.length);
  }
}

/** Fits a picture inside a canvas with black bars, keeping its shape. */
export function drawContained(ctx: CanvasRenderingContext2D, src: CanvasImageSource, srcW: number, srcH: number, w: number, h: number) {
  const scale = Math.min(w / srcW, h / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
}
