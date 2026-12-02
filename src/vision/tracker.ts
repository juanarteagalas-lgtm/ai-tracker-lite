/** A box in frame coordinates, where 0..1 spans the width and height of the frame. */
export type Box = { x: number; y: number; w: number; h: number };
export type Detection = Box & { score: number };

export type Track = {
  id: number;
  box: Box;
  score: number;
  vx: number;
  vy: number;
  hits: number;
  confirmed: boolean;
  /** Started from weak detections, so it has more to prove before it counts as a person. */
  weak: boolean;
  firstSeen: number;
  lastSeen: number;
};

export type TrackerResult = {
  /** Confirmed people considered in view right now. */
  active: Track[];
  /** Tracks that were confirmed during this update. */
  started: Track[];
  /** Confirmed tracks that were given up on during this update. */
  ended: Track[];
};

export type TrackerOptions = {
  /** Detections at or above this can start a new track straight away. */
  highScore: number;
  /** Detections down to this can keep an established track alive. */
  lowScore: number;
  /** Detections down to this can start a track, but only one that has to keep proving itself. */
  weakScore: number;
  /** Matches needed before a track counts as a person, which filters one-off false positives. */
  confirmHits: number;
  /** How long a track started from weak detections must persist (seconds). Real people do, flickers don't. */
  weakConfirmSeconds: number;
  /** An unconfirmed track is dropped if it goes unmatched for this long (seconds). */
  tentativeGap: number;
  /** A confirmed track survives unmatched for this long (seconds), riding out brief occlusions. */
  maxCoast: number;
  /** A person stays "in view" this long after their last match (seconds), so counts don't flicker. */
  visibleHold: number;
  /** Someone standing still who the detector loses is the same person if they reappear within this (seconds). */
  reviveWindow: number;
  aspect: number;
};

const DEFAULTS: TrackerOptions = {
  highScore: 0.45,
  lowScore: 0.2,
  weakScore: 0.25,
  confirmHits: 3,
  weakConfirmSeconds: 0.5,
  tentativeGap: 0.4,
  maxCoast: 1.2,
  visibleHold: 0.5,
  reviveWindow: 15,
  aspect: 16 / 9,
};

const POSITION_SMOOTHING = 0.7;
const VELOCITY_SMOOTHING = 0.5;
const MAX_SPEED = 1.6;
const MAX_AREA_RATIO = 5;
/** Below this speed (frame widths per second) someone is standing still, not walking away. */
const STATIONARY_SPEED = 0.04;
const REVIVE_MIN_IOU = 0.4;
const FRAME_EDGE = 0.02;

export function iou(a: Box, b: Box) {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const overlap = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.w * a.h + b.w * b.h - overlap;
  return union > 0 ? overlap / union : 0;
}

/**
 * Follows people between frames with a ByteTrack-style two-pass match: confident detections
 * claim tracks first, then weak ones extend what's left. A weak detection can also start a track,
 * but one that needs many more sightings, because real people persist and false positives flicker.
 */
export class Tracker {
  private opts: TrackerOptions;
  private tracks: Track[] = [];
  /** People the detector lost while they stood still, who may well still be there. */
  private parked: { track: Track; until: number }[] = [];
  private nextId = 1;
  private lastT: number | null = null;

  constructor(options: Partial<TrackerOptions> = {}) {
    this.opts = { ...DEFAULTS, ...options };
  }

  private predicted(track: Track, dt: number): Box {
    const { box } = track;
    return { ...box, x: box.x + track.vx * dt, y: box.y + track.vy * dt };
  }

  /** Higher is a better match, and 0 means they can't be the same person. */
  private affinity(pred: Box, det: Box) {
    const ratio = (pred.w * pred.h) / Math.max(1e-6, det.w * det.h);
    if (ratio > MAX_AREA_RATIO || ratio < 1 / MAX_AREA_RATIO) return 0;
    const overlap = iou(pred, det);
    const size = Math.max(pred.h, pred.w * this.opts.aspect, 0.02);
    const dx = (pred.x + pred.w / 2 - (det.x + det.w / 2)) * this.opts.aspect;
    const dy = pred.y + pred.h / 2 - (det.y + det.h / 2);
    const proximity = Math.max(0, 1 - Math.hypot(dx, dy) / size);
    if (overlap < 0.05 && proximity < 0.35) return 0;
    return overlap + 0.35 * proximity;
  }

  private assign(tracks: Track[], dets: Detection[], t: number, usedTracks: Set<Track>, usedDets: Set<Detection>, minIou = 0) {
    const pairs: { track: Track; det: Detection; score: number }[] = [];
    for (const track of tracks) {
      const pred = this.predicted(track, t - track.lastSeen);
      for (const det of dets) {
        if (minIou > 0 && iou(pred, det) < minIou) continue;
        const score = this.affinity(pred, det);
        if (score > 0) pairs.push({ track, det, score });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    for (const { track, det } of pairs) {
      if (usedTracks.has(track) || usedDets.has(det)) continue;
      usedTracks.add(track);
      usedDets.add(det);
      this.absorb(track, det, t);
    }
  }

  private absorb(track: Track, det: Detection, t: number) {
    const dt = Math.max(1e-3, t - track.lastSeen);
    const old = track.box;
    const a = POSITION_SMOOTHING;
    const box: Box = {
      x: old.x + (det.x - old.x) * a,
      y: old.y + (det.y - old.y) * a,
      w: old.w + (det.w - old.w) * a,
      h: old.h + (det.h - old.h) * a,
    };
    const clampSpeed = (v: number) => Math.min(MAX_SPEED, Math.max(-MAX_SPEED, v));
    const instVx = clampSpeed((box.x + box.w / 2 - (old.x + old.w / 2)) / dt);
    const instVy = clampSpeed((box.y + box.h / 2 - (old.y + old.h / 2)) / dt);
    track.vx += (instVx - track.vx) * VELOCITY_SMOOTHING;
    track.vy += (instVy - track.vy) * VELOCITY_SMOOTHING;
    track.box = box;
    track.score += (det.score - track.score) * 0.4;
    track.hits++;
    track.lastSeen = t;
  }

  update(dets: readonly Detection[], t: number): TrackerResult {
    this.lastT = t;
    const usedTracks = new Set<Track>();
    const usedDets = new Set<Detection>();
    const high = dets.filter((d) => d.score >= this.opts.highScore);
    const low = dets.filter((d) => d.score < this.opts.highScore && d.score >= this.opts.lowScore);

    // Established tracks choose first, so a new false positive can't steal someone's identity.
    const confirmed = this.tracks.filter((tr) => tr.confirmed);
    const tentative = this.tracks.filter((tr) => !tr.confirmed);
    this.assign(confirmed, high, t, usedTracks, usedDets);
    this.assign(tentative, high, t, usedTracks, usedDets);
    for (const track of tentative) {
      if (usedTracks.has(track)) track.weak = false; // One confident sighting is enough to vouch for it.
    }
    const unmatched = this.tracks.filter((tr) => !usedTracks.has(tr));
    this.assign(unmatched, low, t, usedTracks, usedDets, 0.3);

    const started: Track[] = [];
    for (const track of this.tracks) {
      if (track.confirmed || track.hits < this.opts.confirmHits) continue;
      if (track.weak && t - track.firstSeen < this.opts.weakConfirmSeconds) continue;
      track.confirmed = true;
      if (!this.revive(track)) started.push(track);
    }

    for (const det of dets) {
      if (usedDets.has(det) || det.score < this.opts.weakScore) continue;
      this.tracks.push({
        id: this.nextId++,
        box: { x: det.x, y: det.y, w: det.w, h: det.h },
        score: det.score,
        vx: 0,
        vy: 0,
        hits: 1,
        confirmed: false,
        weak: det.score < this.opts.highScore,
        firstSeen: t,
        lastSeen: t,
      });
    }

    const ended: Track[] = [];
    this.tracks = this.tracks.filter((track) => {
      const gap = t - track.lastSeen;
      if (track.confirmed ? gap <= this.opts.maxCoast : gap <= this.opts.tentativeGap) return true;
      if (track.confirmed) {
        if (this.mayStillBeThere(track)) this.parked.push({ track, until: t + this.opts.reviveWindow });
        else ended.push(track);
      }
      return false;
    });
    this.parked = this.parked.filter((p) => {
      if (t <= p.until) return true;
      ended.push(p.track);
      return false;
    });

    return { active: this.activeAt(t), started, ended };
  }

  /** Someone walking away or leaving the frame is gone. Someone standing still probably isn't. */
  private mayStillBeThere(track: Track) {
    const { box } = track;
    const atEdge = box.x < FRAME_EDGE || box.y < FRAME_EDGE || box.x + box.w > 1 - FRAME_EDGE;
    return !atEdge && Math.hypot(track.vx, track.vy) < STATIONARY_SPEED;
  }

  /** Reconnects a new track to a parked person in the same spot, so they aren't counted twice. */
  private revive(track: Track) {
    let best: { track: Track; until: number } | null = null;
    let bestOverlap = REVIVE_MIN_IOU;
    for (const p of this.parked) {
      const overlap = iou(p.track.box, track.box);
      if (overlap >= bestOverlap) {
        best = p;
        bestOverlap = overlap;
      }
    }
    if (!best) return false;
    track.id = best.track.id;
    track.firstSeen = best.track.firstSeen;
    this.parked = this.parked.filter((p) => p !== best);
    return true;
  }

  private activeAt(t: number) {
    return this.tracks.filter((tr) => tr.confirmed && t - tr.lastSeen <= this.opts.visibleHold);
  }

  /** Clears everything, returning anyone still being followed so their visit can be closed out. */
  reset(): Track[] {
    const remaining = [...this.tracks.filter((tr) => tr.confirmed), ...this.parked.map((p) => p.track)];
    this.tracks = [];
    this.parked = [];
    this.lastT = null;
    return remaining;
  }
}
