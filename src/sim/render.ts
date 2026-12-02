import { isOccluded, Painter, project, SCENES, shade, VH, VW } from "./scenes";
import { hash, mulberry32 } from "./rng";
import type { FrameAgent, LiveBox, SceneId, Zone } from "./types";

type Baked = {
  bg: HTMLCanvasElement;
  fg: HTMLCanvasElement;
  props: { z: number; img: HTMLCanvasElement; x: number; y: number }[];
};

const baked = new Map<SceneId, Baked>();
let noiseTile: HTMLCanvasElement | null = null;

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}

function bake(id: SceneId): Baked {
  const existing = baked.get(id);
  if (existing) return existing;
  const scene = SCENES[id];
  const bg = makeCanvas(VW, VH);
  const bgCtx = bg.getContext("2d")!;
  scene.paint(new Painter(bgCtx, scene.g));

  const fg = makeCanvas(VW, VH);
  const fgCtx = fg.getContext("2d")!;
  fgCtx.fillStyle = "rgba(12,28,34,0.16)";
  fgCtx.fillRect(0, 0, VW, VH);
  const vg = fgCtx.createRadialGradient(VW / 2, VH * 0.48, VH * 0.42, VW / 2, VH * 0.48, VW * 0.68);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,0.5)");
  fgCtx.fillStyle = vg;
  fgCtx.fillRect(0, 0, VW, VH);

  const scratch = makeCanvas(VW, VH);
  const sCtx = scratch.getContext("2d")!;
  const painter = new Painter(sCtx, scene.g);
  const props = scene.props().map((prop) => {
    sCtx.clearRect(0, 0, VW, VH);
    prop.paint(painter);
    let x0 = VW;
    let y0 = VH;
    let x1 = 0;
    let y1 = 0;
    for (const [x, y, z] of prop.corners) {
      const [sx, sy] = project(scene.g, x, y, z);
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy);
      y1 = Math.max(y1, sy);
    }
    x0 = Math.max(0, Math.floor(x0 - 2));
    y0 = Math.max(0, Math.floor(y0 - 2));
    x1 = Math.min(VW, Math.ceil(x1 + 2));
    y1 = Math.min(VH, Math.ceil(y1 + 2));
    const img = makeCanvas(x1 - x0, y1 - y0);
    img.getContext("2d")!.drawImage(scratch, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
    return { z: prop.zSort, img, x: x0, y: y0 };
  });
  props.sort((a, b) => b.z - a.z);
  const result = { bg, fg, props };
  baked.set(id, result);
  return result;
}

function getNoise() {
  if (noiseTile) return noiseTile;
  const size = 160;
  noiseTile = makeCanvas(size, size);
  const c = noiseTile.getContext("2d")!;
  const data = c.createImageData(size, size);
  const r = mulberry32(hash("grain"));
  for (let i = 0; i < data.data.length; i += 4) {
    const v = Math.floor(r() * 255);
    data.data[i] = v;
    data.data[i + 1] = v;
    data.data[i + 2] = v;
    data.data[i + 3] = 255;
  }
  c.putImageData(data, 0, 0);
  return noiseTile;
}

const LOOK_TABLE = [
  { shirt: "#8f5d4f", legs: "#2e3644", skin: "#b08c76", hair: "#2a2320" },
  { shirt: "#c3c0b6", legs: "#39404c", skin: "#c8a68e", hair: "#3a2a1f" },
  { shirt: "#4f6880", legs: "#26282c", skin: "#8c6a54", hair: "#16130f" },
  { shirt: "#5d7a60", legs: "#3e3a35", skin: "#c2a088", hair: "#6a543c" },
  { shirt: "#2f3338", legs: "#454c58", skin: "#a57f66", hair: "#1c1815" },
  { shirt: "#a58a4e", legs: "#2c3038", skin: "#d0b09a", hair: "#4b3a2c" },
  { shirt: "#764f70", legs: "#30343c", skin: "#7d5d49", hair: "#14110e" },
  { shirt: "#b08f8c", legs: "#4a4f58", skin: "#c6a58e", hair: "#a08a6a" },
  { shirt: "#3f6f73", legs: "#2a2d33", skin: "#b48f76", hair: "#2a2320" },
  { shirt: "#88898b", legs: "#2f3237", skin: "#8f6e58", hair: "#191512" },
  { shirt: "#6d4a44", legs: "#55504a", skin: "#caa992", hair: "#5a4632" },
  { shirt: "#49536b", legs: "#6b655b", skin: "#b4917a", hair: "#332820" },
  { shirt: "#2d6a5e", legs: "#23262b", skin: "#b08c76", hair: "#2a2320" },
];

/** The top color someone is wearing, so the same person can be recognized in lists and on the map. */
export const lookColor = (look: number) => (look === 12 ? "#2d6a5e" : LOOK_TABLE[look % LOOK_TABLE.length].shirt);
const LOOK_NAMES = ["rust top", "light gray top", "blue top", "green top", "black top", "mustard top", "plum top", "pink top", "teal top", "gray top", "brown top", "navy top"];
export const lookName = (look: number) => (look === 12 ? "staff uniform" : LOOK_NAMES[look % LOOK_NAMES.length]);

function drawPerson(c: CanvasRenderingContext2D, id: SceneId, a: FrameAgent, privacy: boolean) {
  const g = SCENES[id].g;
  const [sx, sy] = project(g, a.x, 0, a.z);
  const s = g.f / Math.max(a.z, 0.25);
  const h = (a.sit ? 1.26 : a.h) * s;
  const look = LOOK_TABLE[a.look % LOOK_TABLE.length];
  const silhouette = "#8e989f";
  const shirt = privacy ? silhouette : look.shirt;
  const legs = privacy ? "#7c868d" : look.legs;
  const skin = privacy ? silhouette : look.skin;
  const hair = privacy ? silhouette : look.hair;
  const swing = a.sit ? 0 : Math.sin(a.phase);

  c.save();
  c.globalAlpha = a.alpha;
  c.fillStyle = "rgba(0,0,0,0.32)";
  c.beginPath();
  c.ellipse(sx, sy, 0.34 * s, 0.12 * s * Math.min(1, g.camH / a.z + 0.3), 0, 0, Math.PI * 2);
  c.fill();

  const hipY = sy - h * 0.5;
  const shoulderY = sy - h * 0.82;
  const headY = sy - h * 0.925;
  c.lineCap = "round";
  c.strokeStyle = legs;
  c.lineWidth = 0.135 * s;
  c.beginPath();
  if (a.sit) {
    c.moveTo(sx - 0.08 * s, hipY);
    c.lineTo(sx - 0.1 * s, sy - 0.08 * s);
    c.moveTo(sx + 0.08 * s, hipY);
    c.lineTo(sx + 0.1 * s, sy - 0.08 * s);
  } else {
    c.moveTo(sx - 0.07 * s, hipY);
    c.lineTo(sx - 0.07 * s + swing * 0.15 * s, sy - 0.03 * s);
    c.moveTo(sx + 0.07 * s, hipY);
    c.lineTo(sx + 0.07 * s - swing * 0.15 * s, sy - 0.03 * s);
  }
  c.stroke();

  c.strokeStyle = shirt;
  c.lineWidth = 0.095 * s;
  c.beginPath();
  c.moveTo(sx - 0.23 * s, shoulderY + 0.04 * s);
  c.lineTo(sx - 0.25 * s - swing * 0.08 * s, hipY + 0.02 * s);
  c.moveTo(sx + 0.23 * s, shoulderY + 0.04 * s);
  c.lineTo(sx + 0.25 * s + swing * 0.08 * s, hipY + 0.02 * s);
  c.stroke();

  c.fillStyle = shirt;
  const tw = 0.42 * s;
  const tTop = shoulderY - 0.02 * s;
  const tBot = hipY + 0.06 * s;
  c.beginPath();
  c.roundRect(sx - tw / 2, tTop, tw, tBot - tTop, 0.07 * s);
  c.fill();

  c.fillStyle = skin;
  c.beginPath();
  c.arc(sx, headY, 0.105 * s, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = hair;
  c.beginPath();
  c.arc(sx, headY - 0.012 * s, 0.108 * s, Math.PI, 0);
  c.fill();
  c.restore();
}

export type RenderOpts = {
  privacy?: boolean;
  grain?: boolean;
  /** Renders just this part of the scene (in 960 × 540 units), for close-ups. */
  view?: { x: number; y: number; w: number; h: number };
};

/** Paints the scene and its people into `c`, as seen by the camera sensor (no overlays). */
export function renderScene(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  id: SceneId,
  agents: readonly FrameAgent[],
  opts: RenderOpts = {},
) {
  const b = bake(id);
  const v = opts.view;
  if (v) c.setTransform(w / v.w, 0, 0, h / v.h, (-v.x * w) / v.w, (-v.y * h) / v.h);
  else c.setTransform(w / VW, 0, 0, h / VH, 0, 0);
  c.globalAlpha = 1;
  c.drawImage(b.bg, 0, 0);
  // People depth-sort against the scene's furniture.
  const items = agents.map((a) => ({ z: a.z, draw: () => drawPerson(c, id, a, !!opts.privacy) })).sort((p, q) => q.z - p.z);
  let i = 0;
  for (const prop of b.props) {
    while (i < items.length && items[i].z > prop.z) {
      items[i].draw();
      i++;
    }
    c.drawImage(prop.img, prop.x, prop.y);
  }
  for (; i < items.length; i++) items[i].draw();
  c.drawImage(b.fg, 0, 0);
  if (opts.grain) {
    const noise = getNoise();
    c.globalAlpha = 0.055;
    const ox = Math.random() * 160;
    const oy = Math.random() * 160;
    for (let x = -ox; x < VW; x += 160) {
      for (let y = -oy; y < VH; y += 160) c.drawImage(noise, x, y);
    }
    c.globalAlpha = 1;
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
}

let monoFamily: string | null = null;
function mono(px: number, weight = 500) {
  if (monoFamily === null) {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim();
    monoFamily = v ? `${v}, ui-monospace, monospace` : "ui-monospace, monospace";
  }
  return `${weight} ${px}px ${monoFamily}`;
}

export const ACCENT = "#22d3ee";
const WARN = "#fbbf24";
const CRIT = "#f87171";

export function personBox(id: SceneId, a: FrameAgent) {
  const g = SCENES[id].g;
  const [sx, sy] = project(g, a.x, 0, a.z);
  const s = g.f / Math.max(a.z, 0.25);
  const h = (a.sit ? 1.3 : a.h + 0.05) * s;
  const w = 0.68 * s;
  return { x: (sx - w / 2) / VW, y: (sy - h) / VH, w: w / VW, h: (h + 0.06 * s) / VH };
}

function chip(c: CanvasRenderingContext2D, x: number, y: number, text: string, px: number, dpr: number, fill = "rgba(8,10,12,0.82)", ink = "#e8eaed") {
  c.font = mono(px);
  const pad = 4 * dpr;
  const tw = c.measureText(text).width;
  const h = px + pad * 1.2;
  c.fillStyle = fill;
  c.beginPath();
  c.roundRect(x, y, tw + pad * 2, h, 3 * dpr);
  c.fill();
  c.fillStyle = ink;
  c.textBaseline = "middle";
  c.fillText(text, x + pad, y + h / 2 + 0.5 * dpr);
  return { w: tw + pad * 2, h };
}

export type OverlayOpts = {
  boxes: boolean;
  labels: boolean;
  zones: boolean;
  now: number;
};

export function drawDetections(c: CanvasRenderingContext2D, w: number, h: number, dpr: number, id: SceneId, agents: readonly FrameAgent[], labels: boolean, zonesHit?: (a: FrameAgent) => string | null) {
  const px = Math.round(9.5 * dpr);
  for (const a of agents) {
    if (a.alpha < 0.4 || isOccluded(id, a.x, a.z)) continue;
    const b = personBox(id, a);
    const jitterX = Math.sin(a.phase * 1.7 + a.id) * 0.0007;
    const x = (b.x + jitterX) * w;
    const y = b.y * h;
    const bw = b.w * w;
    const bh = b.h * h;
    if (x + bw < 0 || x > w || y > h) continue;
    const color = zonesHit?.(a) ?? ACCENT;
    c.globalAlpha = a.alpha * (a.conf < 0.72 ? 0.65 : 0.95);
    c.strokeStyle = color;
    c.lineWidth = Math.max(1, dpr * (w / dpr > 520 ? 1.25 : 1));
    c.strokeRect(x, y, bw, bh);
    if (labels && bh > 58 * dpr) {
      const text = `#${a.id} ${Math.round(a.conf * 100)}%`;
      c.font = mono(px);
      const tw = c.measureText(text).width + 6 * dpr;
      c.fillStyle = color;
      c.fillRect(x - 0.5 * dpr, y - px - 4 * dpr, tw, px + 4 * dpr);
      c.fillStyle = "#04181c";
      c.textBaseline = "middle";
      c.fillText(text, x + 2.5 * dpr, y - px / 2 - 1.5 * dpr);
    }
    c.globalAlpha = 1;
  }
}

/** Draws real detections. Same look as the simulated ones, but read straight from image space. */
export function drawTracks(c: CanvasRenderingContext2D, w: number, h: number, dpr: number, boxes: readonly LiveBox[], labels: boolean, colorOf?: (b: LiveBox) => string | null) {
  const px = Math.round(9.5 * dpr);
  for (const b of boxes) {
    const x = b.box.x * w;
    const y = b.box.y * h;
    const bw = b.box.w * w;
    const bh = b.box.h * h;
    const color = colorOf?.(b) ?? ACCENT;
    c.strokeStyle = color;
    c.lineWidth = Math.max(1, dpr * (w / dpr > 520 ? 1.5 : 1));
    c.strokeRect(x, y, bw, bh);
    if (labels && bh > 40 * dpr) {
      const text = `#${b.id} ${Math.round(b.score * 100)}%`;
      c.font = mono(px);
      const tw = c.measureText(text).width + 6 * dpr;
      const lh = px + 4 * dpr;
      const ly = y - lh < 0 ? y : y - lh; // Someone close to the camera can fill the frame.
      c.fillStyle = color;
      c.fillRect(x - 0.5 * dpr, ly, tw, lh);
      c.fillStyle = "#04181c";
      c.textBaseline = "middle";
      c.fillText(text, x + 2.5 * dpr, ly + lh / 2 + 0.5 * dpr);
    }
  }
}

let pixelCanvas: HTMLCanvasElement | null = null;

/** Blocks out each detected person, for privacy mode. Works on the pixels, so it's real anonymizing. */
export function pixelate(c: CanvasRenderingContext2D, source: HTMLCanvasElement, w: number, h: number, boxes: readonly LiveBox[]) {
  pixelCanvas ??= makeCanvas(8, 8);
  const pctx = pixelCanvas.getContext("2d")!;
  for (const { box } of boxes) {
    const x0 = Math.max(0, box.x);
    const y0 = Math.max(0, box.y);
    const bw = Math.min(1, box.x + box.w) - x0;
    const bh = Math.min(1, box.y + box.h) - y0;
    if (bw <= 0 || bh <= 0) continue;
    const cells = Math.max(3, Math.round((bw * source.width) / 40));
    pixelCanvas.width = cells;
    pixelCanvas.height = Math.max(3, Math.round((cells * bh * source.height) / (bw * source.width)));
    pctx.drawImage(source, x0 * source.width, y0 * source.height, bw * source.width, bh * source.height, 0, 0, pixelCanvas.width, pixelCanvas.height);
    c.imageSmoothingEnabled = false;
    c.drawImage(pixelCanvas, 0, 0, pixelCanvas.width, pixelCanvas.height, x0 * w, y0 * h, bw * w, bh * h);
    c.imageSmoothingEnabled = true;
  }
}

export function zoneColor(z: Zone) {
  if (z.restricted) return CRIT;
  if (z.capacity && z.count > z.capacity) return WARN;
  return ACCENT;
}

/** Chips sit nearest the camera, where the frame is least crowded. */
function areaChip(c: CanvasRenderingContext2D, z: Zone, w: number, h: number, dpr: number, px: number, compact: boolean) {
  const label = compact ? `${z.count}` : `${z.name}  ${z.count}${z.capacity ? `/${z.capacity}` : ""}`;
  const low = [...z.points].sort((a, b) => b.y - a.y).slice(0, 2);
  const x = Math.min(low[0].x, low[1]?.x ?? low[0].x) * w + 8 * dpr;
  const y = Math.min(h - px - 12 * dpr, low[0].y * h - px - 12 * dpr);
  c.font = mono(px);
  const tw = c.measureText(label).width + 8 * dpr;
  chip(c, Math.max(4 * dpr, Math.min(x, w - tw - 4 * dpr)), Math.max(4 * dpr, y), label, px, dpr);
}

export function drawZoneChips(c: CanvasRenderingContext2D, w: number, h: number, dpr: number, zones: readonly Zone[], compact: boolean) {
  const px = Math.round((compact ? 9.5 : 11) * dpr);
  for (const z of zones) {
    if (z.points.length < 2) continue;
    if (z.kind === "area") {
      areaChip(c, z, w, h, dpr, px, compact);
    } else {
      const [a, b] = z.points;
      const label = compact ? `↓${z.in.toLocaleString()} ↑${z.out.toLocaleString()}` : `${z.name}  IN ${z.in.toLocaleString()}  OUT ${z.out.toLocaleString()}`;
      chip(c, Math.max(4 * dpr, Math.min(a.x, b.x) * w), Math.max(4 * dpr, Math.min(a.y, b.y) * h - px - 10 * dpr), label, px, dpr);
    }
  }
}

export function drawZones(c: CanvasRenderingContext2D, w: number, h: number, dpr: number, zones: readonly Zone[], wallMs: number) {
  for (const z of zones) {
    if (z.points.length < 2) continue;
    const color = zoneColor(z);
    c.beginPath();
    z.points.forEach((p, i) => {
      if (i === 0) c.moveTo(p.x * w, p.y * h);
      else c.lineTo(p.x * w, p.y * h);
    });
    if (z.kind === "area") {
      c.closePath();
      c.globalAlpha = 0.09;
      c.fillStyle = color;
      c.fill();
      c.globalAlpha = 0.85;
      c.strokeStyle = color;
      c.lineWidth = 1.25 * dpr;
      c.stroke();
      c.globalAlpha = 1;
    } else {
      const flash = wallMs > 0 && wallMs - z.flashAt < 500;
      c.strokeStyle = flash ? "#ffffff" : color;
      c.lineWidth = (flash ? 3.5 : 2) * dpr;
      c.stroke();
      const [a, b] = z.points;
      const ax = a.x * w;
      const ay = a.y * h;
      const bx = b.x * w;
      const by = b.y * h;
      c.fillStyle = color;
      [[ax, ay], [bx, by]].forEach(([x, y]) => {
        c.beginPath();
        c.arc(x, y, 3 * dpr, 0, Math.PI * 2);
        c.fill();
      }); // prettier-ignore
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      let nx = -(by - ay);
      let ny = bx - ax;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      if (z.flip) {
        nx = -nx;
        ny = -ny;
      }
      if (nx !== 0 || ny !== 0) {
        const tip = 13 * dpr;
        c.strokeStyle = color;
        c.lineWidth = 1.75 * dpr;
        c.beginPath();
        c.moveTo(mx, my);
        c.lineTo(mx + nx * tip, my + ny * tip);
        c.moveTo(mx + nx * tip - ny * 4 * dpr - nx * 4 * dpr, my + ny * tip + nx * 4 * dpr - ny * 4 * dpr);
        c.lineTo(mx + nx * tip, my + ny * tip);
        c.lineTo(mx + nx * tip + ny * 4 * dpr - nx * 4 * dpr, my + ny * tip - nx * 4 * dpr - ny * 4 * dpr);
        c.stroke();
      }
    }
  }
}

export function drawOsd(c: CanvasRenderingContext2D, w: number, h: number, dpr: number, code: string, name: string, clock: string) {
  const px = Math.round(11 * dpr);
  const m = 8 * dpr;
  chip(c, m, m, `${code}  ${name.toUpperCase()}`, px, dpr, "rgba(0,0,0,0.6)");
  c.font = mono(px);
  const tw = c.measureText(clock).width + 8 * dpr;
  chip(c, w - tw - m, m, clock, px, dpr, "rgba(0,0,0,0.6)");
}

/** Drives every visible feed from one loop, at CCTV frame rate. */
class FeedTicker {
  private fns = new Set<() => void>();
  private raf = 0;
  private last = 0;
  add(fn: () => void) {
    this.fns.add(fn);
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
    return () => {
      this.fns.delete(fn);
      if (this.fns.size === 0 && this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
    };
  }
  private loop = (t: number) => {
    this.raf = requestAnimationFrame(this.loop);
    if (t - this.last < 62) return;
    this.last = t;
    this.fns.forEach((fn) => fn());
  };
}

export const feedTicker = new FeedTicker();
export { makeCanvas };
