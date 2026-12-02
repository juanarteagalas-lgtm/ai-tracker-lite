/** Someone has to stay in a queue zone this long to count as queuing, not walking past (ms). */
export const MIN_QUEUE_MS = 4000;
/** A person missing for less than this is assumed hidden for a moment, not gone (ms). */
const GONE_AFTER_MS = 2500;
/** Finished waits are averaged over this window (ms). */
export const QUEUE_WINDOW_MS = 30 * 60 * 1000;

export type QueueStats = {
  /** People waiting now: in the zone long enough to count as queuing. */
  waiting: number;
  /** The longest anyone in the queue right now has been waiting (seconds). */
  longestNow: number;
  /** Average wait of people who left the queue in the window (seconds), or null if nobody has yet. */
  avgWait: number | null;
  /** People who finished queuing in the window. */
  served: number;
  /**
   * How long someone joining now can expect to wait (seconds), from the people ahead of them and
   * how quickly the queue has been moving. Null until there's enough to go on.
   */
  expectedWait: number | null;
};

/**
 * Times how long people spend in a queue zone. It only needs the ids of the people inside on
 * each update, so it works the same for simulated people and for real tracked ones.
 */
export class QueueTimer {
  private inside = new Map<number, { since: number; lastSeen: number }>();
  private done: { at: number; ms: number }[] = [];

  update(ids: Iterable<number>, t: number) {
    for (const id of ids) {
      const p = this.inside.get(id);
      if (p) p.lastSeen = t;
      else this.inside.set(id, { since: t, lastSeen: t });
    }
    for (const [id, p] of this.inside) {
      if (t - p.lastSeen < GONE_AFTER_MS) continue;
      this.inside.delete(id);
      const ms = p.lastSeen - p.since;
      if (ms >= MIN_QUEUE_MS) this.done.push({ at: p.lastSeen, ms });
    }
    while (this.done.length && t - this.done[0].at > QUEUE_WINDOW_MS) this.done.shift();
  }

  stats(t: number): QueueStats {
    let waiting = 0;
    let longest = 0;
    for (const p of this.inside.values()) {
      const ms = p.lastSeen - p.since;
      if (ms < MIN_QUEUE_MS || t - p.lastSeen >= GONE_AFTER_MS) continue;
      waiting++;
      longest = Math.max(longest, ms);
    }
    const recent = this.done.filter((d) => t - d.at <= QUEUE_WINDOW_MS);
    const served = recent.length;
    const avgWait = served ? recent.reduce((a, d) => a + d.ms, 0) / served / 1000 : null;
    let expectedWait: number | null = null;
    if (served >= 3) {
      // Little's law: the time to clear the queue ahead is its length over the rate people leave it.
      const span = Math.max(60_000, t - recent[0].at);
      const perSecond = served / (span / 1000);
      expectedWait = waiting === 0 ? 0 : waiting / perSecond;
    } else if (avgWait !== null) {
      expectedWait = waiting === 0 ? 0 : avgWait;
    }
    return { waiting, longestNow: longest / 1000, avgWait, served, expectedWait };
  }

  clear() {
    this.inside.clear();
    this.done = [];
  }
}
