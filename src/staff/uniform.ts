/**
 * Telling staff from customers by what they wear. The torso of each detected person is
 * sampled and compared with the site's uniform color. No faces, no identities: a person is
 * "staff" or "customer" for as long as they stay in view, and nothing else is kept.
 */

export type Uniform = {
  /** The uniform's color, as hex. */
  color: string;
  /** How far a shirt can be from it and still match, 0..1. Higher accepts more. */
  tolerance: number;
};

export type Rgb = [number, number, number];
type Box = { x: number; y: number; w: number; h: number };

export const DEFAULT_TOLERANCE = 0.2;

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: Rgb) {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** Hue (0..1), saturation and value. */
export function rgbToHsv([r, g, b]: Rgb): [number, number, number] {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rr) h = ((gg - bb) / d) % 6;
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

/**
 * How different two colors look, 0 (same) to about 1. Hue matters most for colorful
 * uniforms. For black, white or gray ones there's no hue to go by, so brightness decides.
 */
export function colorDistance(a: Rgb, b: Rgb) {
  const [h1, s1, v1] = rgbToHsv(a);
  const [h2, s2, v2] = rgbToHsv(b);
  const dv = Math.abs(v1 - v2);
  const ds = Math.abs(s1 - s2);
  if (Math.min(s1, s2) < 0.16) {
    // At least one is close to gray: compare how gray and how bright.
    return Math.hypot(ds * 1.2, dv * 0.9);
  }
  const dh = Math.min(Math.abs(h1 - h2), 1 - Math.abs(h1 - h2)) * 2; // 0..1
  // Lighting changes brightness much more than hue, so brightness counts for less.
  return Math.hypot(dh * 1.6, ds * 0.6, dv * 0.35);
}

export const matchesUniform = (shirt: Rgb, u: Uniform) => colorDistance(shirt, hexToRgb(u.color)) <= u.tolerance;

/**
 * The typical color of someone's upper body: the middle of the box, below the head and above
 * the waist. Median per channel, so a bag strap or a logo doesn't throw it off.
 */
export function torsoColor(rgba: ArrayLike<number>, w: number, h: number, box: Box): Rgb | null {
  const x0 = Math.max(0, Math.floor((box.x + box.w * 0.3) * w));
  const x1 = Math.min(w, Math.ceil((box.x + box.w * 0.7) * w));
  const y0 = Math.max(0, Math.floor((box.y + box.h * 0.24) * h));
  const y1 = Math.min(h, Math.ceil((box.y + box.h * 0.5) * h));
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 400)));
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const i = (y * w + x) * 4;
      rs.push(rgba[i]);
      gs.push(rgba[i + 1]);
      bs.push(rgba[i + 2]);
    }
  }
  const med = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
  return [med(rs), med(gs), med(bs)];
}

/**
 * Each person is checked many times while in view, and only called staff once most checks
 * agree. One frame where they turn, or walk past a colored sign, can't flip them.
 */
export class StaffVoter {
  private votes = new Map<number, { yes: number; n: number }>();

  vote(id: number, isStaff: boolean) {
    const v = this.votes.get(id) ?? { yes: 0, n: 0 };
    // Older votes fade, so a decision can still change if someone puts on a vest.
    v.yes = v.yes * 0.92 + (isStaff ? 1 : 0);
    v.n = v.n * 0.92 + 1;
    this.votes.set(id, v);
  }

  isStaff(id: number) {
    const v = this.votes.get(id);
    return !!v && v.n >= 3 && v.yes / v.n >= 0.6;
  }

  forget(id: number) {
    this.votes.delete(id);
  }

  clear() {
    this.votes.clear();
  }
}
