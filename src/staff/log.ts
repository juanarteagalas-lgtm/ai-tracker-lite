/** 15 minute slots in a day, as in the traffic records. */
const SLOTS = 96;

/**
 * Team-level staffing for one day, in 15 minute slots. Everything is a total of seconds, so
 * averages are honest about how long the cameras actually watched. Nothing here is about any
 * one person.
 */
export type StaffDay = {
  /** Seconds the cameras were watched in each slot. */
  observed: number[];
  /** Staff-seconds on camera: two staff in view for a minute is 120. */
  staff: number[];
  /** Staff-seconds spent with at least one customer in the same view. */
  busy: number[];
  /** Seconds a queue had people waiting with no staff on that camera. */
  unattended: number[];
};

export const emptyStaffDay = (): StaffDay => ({
  observed: new Array(SLOTS).fill(0),
  staff: new Array(SLOTS).fill(0),
  busy: new Array(SLOTS).fill(0),
  unattended: new Array(SLOTS).fill(0),
});

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export type Gap = { kind: "understaffed" | "unattended"; from: number; to: number; worst: number };

export class StaffLog {
  day: StaffDay = emptyStaffDay();

  /** Adds `dt` seconds of watching. `busyStaff` is how many of the staff had customers with them. */
  record(slot: number, dt: number, o: { staff: number; busyStaff: number; unattended: boolean }) {
    this.day.observed[slot] += dt;
    this.day.staff[slot] += o.staff * dt;
    this.day.busy[slot] += o.busyStaff * dt;
    if (o.unattended) this.day.unattended[slot] += dt;
  }

  /** Average staff on camera in a slot, or null if it wasn't watched. */
  staffAt(slot: number) {
    const o = this.day.observed[slot];
    return o > 0 ? this.day.staff[slot] / o : null;
  }

  /** Staff-hours on camera so far today. */
  get staffHours() {
    return sum(this.day.staff) / 3600;
  }

  /** Share of staff time spent with customers in view, 0..1. */
  get busyShare() {
    const t = sum(this.day.staff);
    return t > 0 ? sum(this.day.busy) / t : null;
  }

  get unattendedSeconds() {
    return sum(this.day.unattended);
  }

  /** Customers per staff member in each slot, from the site's occupancy. Null where there's no data. */
  ratios(occupancy: number[], upTo: number) {
    return occupancy.slice(0, upTo + 1).map((c, i) => {
      const s = this.staffAt(i);
      if (s === null || c <= 0) return null;
      return c / Math.max(0.5, s);
    });
  }

  /**
   * Stretches of the day worth a second look: runs of slots over the target ratio, and slots
   * where a queue went unattended for more than a minute.
   */
  gaps(occupancy: number[], upTo: number, target: number): Gap[] {
    const out: Gap[] = [];
    const ratios = this.ratios(occupancy, upTo);
    let run: Gap | null = null;
    ratios.forEach((r, i) => {
      if (r !== null && r > target) {
        if (run && run.to === i) {
          run.to = i + 1;
          run.worst = Math.max(run.worst, r);
        } else {
          run = { kind: "understaffed", from: i, to: i + 1, worst: r };
          out.push(run);
        }
      } else run = null;
    });
    let q: Gap | null = null;
    for (let i = 0; i <= upTo; i++) {
      const u = this.day.unattended[i];
      if (u > 60) {
        if (q && q.to === i) {
          q.to = i + 1;
          q.worst += u;
        } else {
          q = { kind: "unattended", from: i, to: i + 1, worst: u };
          out.push(q);
        }
      } else q = null;
    }
    return out.sort((a, b) => b.from - a.from);
  }

  load(day: StaffDay | undefined) {
    const fresh = emptyStaffDay();
    this.day = day ? { observed: day.observed ?? fresh.observed, staff: day.staff ?? fresh.staff, busy: day.busy ?? fresh.busy, unattended: day.unattended ?? fresh.unattended } : fresh;
  }

  clear() {
    this.day = emptyStaffDay();
  }
}
