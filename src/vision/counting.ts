import type { Box } from "./tracker";

export type Pt = { x: number; y: number };

export function pointInPolygon(p: Pt, poly: readonly Pt[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * The point on a person tested against a line. It sits below their middle rather than at
 * the feet because a webcam often cuts people off at the frame edge, and a point tied to the
 * box bottom would jump the moment they became fully visible, which reads as a false crossing.
 */
export function lineAnchor(box: Box): Pt {
  return { x: box.x + box.w / 2, y: box.y + box.h * 0.75 };
}

/** The point tested against an area: the feet when visible, otherwise the middle of the body. */
export function areaAnchor(box: Box): Pt {
  const clipped = box.y + box.h >= 0.97;
  return { x: box.x + box.w / 2, y: clipped ? box.y + box.h / 2 : box.y + box.h };
}

export type CrossingOptions = {
  /** How far past the line someone must be before they count as on the other side. */
  margin: number;
  /** Side changes this soon after a counted crossing are treated as jitter (seconds). */
  minInterval: number;
  aspect: number;
};

const DEFAULT_CROSSING: CrossingOptions = { margin: 0.015, minInterval: 0.8, aspect: 16 / 9 };

/**
 * Counts one person crossing one line. Instead of testing whether a movement segment hit
 * the line, it remembers which side each person is on, with a dead zone around the line,
 * so someone standing on the line and swaying can't rack up crossings.
 */
export class LineCounter {
  private opts: CrossingOptions;
  private sides = new Map<number, { side: number; countedAt: number }>();

  constructor(options: Partial<CrossingOptions> = {}) {
    this.opts = { ...DEFAULT_CROSSING, ...options };
  }

  /** Returns 1 for a crossing toward the line's positive side, -1 for the reverse, 0 for none. */
  update(trackId: number, p: Pt, a: Pt, b: Pt, t: number): 1 | -1 | 0 {
    const { aspect, margin, minInterval } = this.opts;
    const lx = (b.x - a.x) * aspect;
    const ly = b.y - a.y;
    const len = Math.hypot(lx, ly);
    if (len < 1e-6) return 0;
    const px = (p.x - a.x) * aspect;
    const py = p.y - a.y;
    const distance = (lx * py - ly * px) / len;
    const side = distance > margin ? 1 : distance < -margin ? -1 : 0;
    if (side === 0) return 0;

    const state = this.sides.get(trackId);
    if (!state) {
      // First sighting only sets the side. Appearing past the line isn't a crossing.
      this.sides.set(trackId, { side, countedAt: -Infinity });
      return 0;
    }
    if (side === state.side) return 0;
    if (t - state.countedAt < minInterval) return 0;

    state.side = side;
    const along = (px * lx + py * ly) / (len * len);
    if (along < -0.1 || along > 1.1) return 0; // Walked around the end of the line.
    state.countedAt = t;
    return side as 1 | -1;
  }

  forget(trackId: number) {
    this.sides.delete(trackId);
  }

  clear() {
    this.sides.clear();
  }
}
