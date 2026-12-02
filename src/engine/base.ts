// © 2026 Enrique Villegas. All rights reserved.
import type { DayRecord } from "@/sim/traffic";
import { SLOTS } from "@/sim/traffic";
import type { Alert, AlertStatus, CameraInfo, FeedEvent, Frame, Pt, Rule, Settings, Severity, Zone } from "@/sim/types";
import { pointInPolygon } from "@/vision/counting";
import { HeatGrid } from "@/vision/heat";
import { QueueTimer } from "@/vision/queue";
import { StaffLog } from "@/staff/log";

/** What every screen needs from a camera, whether it's simulated or a real video source. */
export type CameraSource = {
  def: CameraInfo;
  offline: boolean;
  /** True only when going offline deserves an alert. */
  alertableOffline: boolean;
  offlineSince: number;
  reconnectAt: number;
  fps: number;
  latency: number;
  buffer: Frame[];
  peopleInView(): number;
  /** Everyone detected right now, with the point that's tested against zones. */
  people(): { id: number; p: Pt; staff: boolean }[];
  confidence(): number | null;
};

export type Toast = { id: string; alertId: string };

export function makeZone(z: Pick<Zone, "id" | "cameraId" | "name" | "kind" | "points"> & Partial<Zone>): Zone {
  return { count: 0, in: 0, out: 0, series: [], flashAt: 0, ...z };
}

const plural = (v: number) => `${v} ${v === 1 ? "person" : "people"}`;

/**
 * Everything the screens read from, shared by the simulated demo site and the real one.
 * Subclasses decide where cameras and numbers come from. The rules, alerts, events and
 * zones behave the same either way, which is what lets real data drop into the same UI.
 */
export abstract class BaseEngine<C extends CameraSource = CameraSource> {
  abstract readonly mode: "demo" | "live";
  abstract site: { name: string };
  abstract settings: Settings;
  /** How the headline number is described, e.g. "People inside now". */
  abstract readonly insideLabel: string;
  /** The label for the day's main count, e.g. "Entries today". */
  abstract readonly countLabel: string;
  abstract readonly dwellBins: string[];
  abstract readonly actor: string;
  abstract dayRecord(date: Date): DayRecord;
  /** How many days hold real data, which decides whether trend views have anything to show. */
  abstract daysWithData(): number;
  abstract start(): void;
  abstract reconnectCamera(id: string): void;
  abstract removeCamera(id: string): void;
  abstract resetZones(cameraId: string): void;
  protected abstract persist(): void;
  protected abstract defaultCameraId(): string | undefined;

  ready = false;
  version = 0;
  now = 0;
  cameras: C[] = [];
  zones: Zone[] = [];
  rules: Rule[] = [];
  alerts: Alert[] = [];
  events: FeedEvent[] = [];
  toasts: Toast[] = [];
  today!: DayRecord;
  lastWeek!: DayRecord;
  inside = 0;
  entries = 0;
  exits = 0;
  lastEventAt = 0;

  /** Wait times for each queue zone, measured while this tab runs. */
  queues = new Map<string, QueueTimer>();
  /** Where people spend time, per camera. */
  heat = new Map<string, HeatGrid>();
  /** Today's staffing, for the whole team. Never per person. */
  staffLog = new StaffLog();
  /** Staff and customers on camera right now, overall and per camera. */
  staffNow = { staff: 0, customers: 0, cams: new Map<string, { staff: number; customers: number }>(), unattended: [] as string[] };

  protected counter = 0;
  private sampleAcc = 0;
  private listeners = new Set<() => void>();
  private ruleState = new Map<string, { since: number | null; lastFired: number }>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getVersion = () => this.version;

  protected notify() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  camera(id: string) {
    return this.cameras.find((c) => c.def.id === id);
  }

  zonesFor(cameraId: string) {
    return this.zones.filter((z) => z.cameraId === cameraId);
  }

  get visibleCameras() {
    return this.cameras.filter((c) => !c.def.draft);
  }

  get onlineCount() {
    return this.visibleCameras.filter((c) => !c.offline).length;
  }

  get avgFps() {
    const on = this.visibleCameras.filter((c) => !c.offline);
    return on.reduce((a, c) => a + c.fps, 0) / Math.max(1, on.length);
  }

  get avgLatency() {
    const on = this.visibleCameras.filter((c) => !c.offline);
    return on.reduce((a, c) => a + c.latency, 0) / Math.max(1, on.length);
  }

  get openAlerts() {
    return this.alerts.filter((a) => a.status === "open");
  }

  peopleOn(cameraId: string) {
    return this.camera(cameraId)?.peopleInView() ?? 0;
  }

  slotNow() {
    const d = new Date(this.now);
    return Math.min(SLOTS - 1, Math.floor((d.getHours() * 60 + d.getMinutes()) / 15));
  }

  /** Occupancy at this time of day, on the same weekday last week. */
  insideLastWeek() {
    const d = new Date(this.now);
    const f = (d.getHours() * 60 + d.getMinutes()) / 15;
    const s = Math.min(SLOTS - 1, Math.floor(f));
    const prev = s > 0 ? this.lastWeek.occupancy[s - 1] : 0;
    return Math.round(prev + (this.lastWeek.occupancy[s] - prev) * (f - s));
  }

  /** Samples where everyone is, about twice a second, for queue times and heatmaps. */
  protected sampleZones(dt: number) {
    this.sampleAcc += dt;
    if (this.sampleAcc < 0.5) return;
    const step = Math.min(this.sampleAcc, 2);
    this.sampleAcc = 0;
    let staff = 0;
    let busyStaff = 0;
    let customers = 0;
    let watched = false;
    const cams = new Map<string, { staff: number; customers: number }>();
    const unattended: string[] = [];
    for (const cam of this.visibleCameras) {
      if (cam.offline || !cam.def.lenses.includes("people")) continue;
      watched = true;
      const everyone = cam.people();
      // Heatmaps and queue times are about customers, so staff at a till don't swamp them.
      const people = everyone.filter((p) => !p.staff);
      const camStaff = everyone.length - people.length;
      staff += camStaff;
      customers += people.length;
      if (people.length > 0) busyStaff += camStaff;
      cams.set(cam.def.id, { staff: camStaff, customers: people.length });
      const grid = this.heatFor(cam.def.id);
      grid.seconds += step;
      for (const { p } of people) grid.add(p.x, p.y, step);
      for (const z of this.zonesFor(cam.def.id)) {
        if (!z.queue || z.kind !== "area") continue;
        const waiting = people.filter(({ p }) => pointInPolygon(p, z.points));
        this.queueFor(z.id).update(
          waiting.map(({ id }) => id),
          this.now,
        );
        if (this.staffTracking && waiting.length >= 2 && camStaff === 0) unattended.push(z.id);
      }
    }
    this.staffNow = { staff, customers, cams, unattended };
    if (this.staffTracking && watched) this.staffLog.record(this.slotNow(), step, { staff, busyStaff, unattended: unattended.length > 0 });
  }

  /** Staff are only told apart once the site knows what they wear. */
  get staffTracking() {
    return !!this.settings.staffUniform;
  }

  /** Customers on site for every member of staff on camera. Infinity with customers and no staff. */
  get customersPerStaff() {
    if (!this.staffTracking) return null;
    const { staff } = this.staffNow;
    if (staff === 0) return this.inside > 0 ? Infinity : null;
    return this.inside / staff;
  }

  heatFor(cameraId: string) {
    let grid = this.heat.get(cameraId);
    if (!grid) {
      grid = new HeatGrid();
      this.heat.set(cameraId, grid);
    }
    return grid;
  }

  clearHeat(cameraId: string) {
    this.heat.get(cameraId)?.clear();
    this.heatChanged();
    this.notify();
  }

  /** A hook for saving heatmaps. */
  protected heatChanged() {}

  private queueFor(zoneId: string) {
    let q = this.queues.get(zoneId);
    if (!q) {
      q = new QueueTimer();
      this.queues.set(zoneId, q);
    }
    return q;
  }

  /** Queue zones that count people, on cameras that are part of the site. */
  get queueZones() {
    return this.zones.filter((z) => z.queue && z.kind === "area" && !this.camera(z.cameraId)?.def.draft);
  }

  queueStats(zoneId: string) {
    return this.queueFor(zoneId).stats(this.now);
  }

  pushEvent(e: Omit<FeedEvent, "id" | "at"> & { at?: number }) {
    const event: FeedEvent = { ...e, id: `e${++this.counter}`, at: e.at ?? this.now };
    this.events.unshift(event);
    if (this.events.length > 50) this.events.pop();
    this.lastEventAt = Math.max(this.lastEventAt, event.at);
  }

  private state(id: string) {
    let s = this.ruleState.get(id);
    if (!s) {
      s = { since: null, lastFired: -Infinity };
      this.ruleState.set(id, s);
    }
    return s;
  }

  protected evalRules() {
    for (const rule of this.rules) {
      if (!rule.enabled) {
        this.state(rule.id).since = null;
        continue;
      }
      if (rule.kind === "offline") {
        this.evalOffline(rule);
        continue;
      }
      if (rule.kind === "unattended") {
        this.evalUnattended(rule);
        continue;
      }
      const zone = rule.zoneId ? this.zones.find((z) => z.id === rule.zoneId) : undefined;
      let active = false;
      let value = 0;
      if (rule.kind === "occupancy") {
        value = (this.inside / this.settings.capacity) * 100;
        active = value > (rule.threshold ?? 100);
      } else if (rule.kind === "staff_ratio") {
        value = this.customersPerStaff ?? 0;
        active = value > (rule.threshold ?? 30);
      } else if (zone) {
        value = zone.count;
        active = rule.kind === "restricted" ? value > 0 : value > (rule.threshold ?? 0);
      }
      const s = this.state(rule.id);
      if (!active) {
        s.since = null;
        continue;
      }
      s.since ??= this.now;
      const cooldown = rule.kind === "restricted" ? 5 * 60 * 1000 : 2 * 60 * 1000;
      if (this.now - s.since < rule.forSec * 1000 || this.now - s.lastFired < cooldown) continue;
      s.lastFired = this.now;
      this.fire(rule, zone, value);
    }
  }

  private evalOffline(rule: Rule) {
    for (const cam of this.visibleCameras) {
      if (!cam.alertableOffline || this.now - cam.offlineSince < (rule.threshold ?? 10) * 1000) continue;
      if (this.alerts.some((a) => a.ruleId === rule.id && a.cameraId === cam.def.id && a.status !== "resolved")) continue;
      this.raise({
        ruleId: rule.id,
        severity: rule.severity,
        title: `Camera offline: ${cam.def.name}`,
        why: `No frames received from ${cam.def.code} for more than ${rule.threshold} seconds.`,
        cameraId: cam.def.id,
        metricLabel: "Stream",
        metricValue: "No frames",
        metricLimit: `Limit ${rule.threshold} s`,
        confidence: null,
        withClip: false,
      });
    }
  }

  private evalUnattended(rule: Rule) {
    for (const z of this.queueZones) {
      const s = this.state(`${rule.id}:${z.id}`);
      if (!this.staffNow.unattended.includes(z.id)) {
        s.since = null;
        continue;
      }
      s.since ??= this.now;
      if (this.now - s.since < (rule.threshold ?? 30) * 1000 || this.now - s.lastFired < 3 * 60 * 1000) continue;
      s.lastFired = this.now;
      const waiting = this.queueStats(z.id).waiting;
      this.raise({
        ruleId: rule.id,
        severity: rule.severity,
        title: `${z.name} unattended`,
        why: `People have been waiting in ${z.name} for ${rule.threshold ?? 30} seconds with no staff on ${this.camera(z.cameraId)?.def.name ?? "that camera"}.`,
        cameraId: z.cameraId,
        metricLabel: "Waiting",
        metricValue: plural(waiting || z.count),
        metricLimit: "Staff on camera: 0",
        confidence: this.camera(z.cameraId)?.confidence() ?? null,
        withClip: true,
      });
    }
  }

  private fire(rule: Rule, zone: Zone | undefined, value: number) {
    const cameraId = zone?.cameraId ?? this.defaultCameraId();
    if (!cameraId) return;
    const n = Math.round(value);
    const texts: Record<string, { title: string; why: string; label: string; val: string; limit: string }> = {
      queue: {
        title: `Queue building at ${rule.subject.replace(" queue", "").toLowerCase()}`,
        why: `${rule.subject} held above ${rule.threshold} people for ${rule.forSec} seconds.`,
        label: "Queue length",
        val: plural(n),
        limit: `Limit ${rule.threshold}`,
      },
      occupancy: {
        title: "Site nearing capacity",
        why: `Site occupancy passed ${rule.threshold}% of the ${this.settings.capacity} person capacity.`,
        label: "Occupancy",
        val: `${n}%`,
        limit: `Limit ${rule.threshold}%`,
      },
      zone_capacity: {
        title: `${rule.subject} over capacity`,
        why: `${rule.subject} held above ${rule.threshold} people for ${rule.forSec} seconds.`,
        label: "People in zone",
        val: plural(n),
        limit: `Limit ${rule.threshold}`,
      },
      staff_ratio: {
        title: this.staffNow.staff ? `Understaffed: ${Math.round(value)} customers per staff member` : "Understaffed: no staff on camera",
        why: this.staffNow.staff
          ? `${this.inside} customers on site and ${this.staffNow.staff} staff on camera, above your limit of ${rule.threshold} per staff member for ${rule.forSec} seconds.`
          : `${this.inside} customers on site and no staff seen on any camera for ${rule.forSec} seconds.`,
        label: "Customers per staff",
        val: Number.isFinite(value) ? `${Math.round(value)}` : "No staff",
        limit: `Limit ${rule.threshold}`,
      },
      restricted: {
        title: `Person in ${rule.subject}`,
        why: `A person was detected inside the restricted ${rule.subject} zone.`,
        label: "People in zone",
        val: plural(n),
        limit: "Limit 0",
      },
    };
    const text = texts[rule.kind];
    this.raise({
      ruleId: rule.id,
      severity: rule.severity,
      title: text.title,
      why: text.why,
      cameraId,
      metricLabel: text.label,
      metricValue: text.val,
      metricLimit: text.limit,
      confidence: rule.kind === "staff_ratio" ? null : (this.camera(cameraId)?.confidence() ?? null),
      // Understaffing is about the whole site, so no one camera's clip explains it.
      withClip: rule.kind !== "staff_ratio",
    });
  }

  protected raise(o: {
    ruleId: string;
    severity: Severity;
    title: string;
    why: string;
    cameraId: string;
    metricLabel: string;
    metricValue: string;
    metricLimit: string;
    confidence: number | null;
    withClip: boolean;
  }) {
    const cam = this.camera(o.cameraId);
    const frames = o.withClip && cam ? cam.buffer.slice() : [];
    const alert: Alert = {
      id: `a${++this.counter}`,
      ruleId: o.ruleId,
      severity: o.severity,
      title: o.title,
      why: o.why,
      cameraId: o.cameraId,
      at: this.now,
      status: "open",
      metricLabel: o.metricLabel,
      metricValue: o.metricValue,
      metricLimit: o.metricLimit,
      confidence: o.confidence,
      frames,
      marker: Math.max(0, frames.length - 1),
      captureLeft: frames.length ? 40 : 0,
      log: [{ at: this.now, text: "Alert fired" }],
    };
    this.alerts.unshift(alert);
    this.pushEvent({ cameraId: o.cameraId, kind: "alert", text: o.title, conf: o.confidence, frame: frames[frames.length - 1] ?? null });
    this.toasts.push({ id: `t${alert.id}`, alertId: alert.id });
    this.alertsChanged();
    this.notify();
  }

  /** Keeps extending an alert's clip for a few seconds after it fires. */
  protected extendClips(cameraId: string, frame: Frame) {
    for (const a of this.alerts) {
      if (a.cameraId === cameraId && a.captureLeft > 0) {
        a.frames.push(frame);
        a.captureLeft--;
      }
    }
  }

  dismissToast(id: string) {
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.notify();
  }

  setAlertStatus(id: string, status: Exclude<AlertStatus, "open">) {
    const alert = this.alerts.find((a) => a.id === id);
    if (!alert || alert.status === status) return;
    alert.status = status;
    alert.log.push({ at: this.now, text: `${status === "acknowledged" ? "Acknowledged" : "Resolved"} by ${this.actor}` });
    this.alertsChanged();
    this.notify();
  }

  addZone(z: Pick<Zone, "cameraId" | "name" | "kind" | "points"> & Partial<Zone>) {
    const zone = makeZone({ ...z, id: z.id ?? `z${Date.now().toString(36)}${++this.counter}` });
    zone.series = Array.from({ length: 12 }, () => 0);
    this.zones.push(zone);
    this.zonesChanged();
    this.persist();
    this.notify();
    return zone.id;
  }

  updateZone(id: string, patch: Partial<Zone>) {
    const zone = this.zones.find((z) => z.id === id);
    if (!zone) return;
    Object.assign(zone, patch);
    this.zonesChanged();
    this.persist();
    this.notify();
  }

  removeZone(id: string) {
    this.zones = this.zones.filter((z) => z.id !== id);
    this.zonesChanged();
    this.persist();
    this.notify();
  }

  /** Start of today on this site's clock, for "today" figures. */
  dayStart() {
    const d = new Date(this.now);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  /** A hook for engines whose rules are derived from zones. */
  protected zonesChanged() {}
  protected alertsChanged() {}

  updateRule(id: string, patch: Partial<Pick<Rule, "enabled" | "threshold">>) {
    const rule = this.rules.find((r) => r.id === id);
    if (!rule) return;
    Object.assign(rule, patch);
    this.persist();
    this.notify();
  }

  updateSettings(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch };
    this.persist();
    this.notify();
  }
}
