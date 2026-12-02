// © 2026 Enrique Villegas. All rights reserved.
import { BaseEngine, makeZone } from "./base";
import { LIVE_DWELL_BINS, LiveHistory } from "./liveHistory";
import { daysAgo, dayKey } from "@/sim/traffic";
import type { Alert, Rule, Settings, Zone } from "@/sim/types";
import type { StaffDay } from "@/staff/log";
import { keepScreenOn } from "@/lib/wakeLock";
import { forgetBridgeCamera, keepBridgeCamera } from "@/vision/bridge";
import { LiveCamera, type LiveCameraDef, type LiveHandlers, type LiveSource } from "@/vision/liveCamera";

const STORE_KEY = "aitracker.live.v1";
/** Heatmaps: where people stood, per camera. Positions only, never pictures. */
const HEAT_KEY = "aitracker.live.heat.v1";
/** Today's team-level staffing. Totals only, nothing about any one person. */
const STAFF_KEY = "aitracker.live.staff.v1";
const TICK_MS = 250;
const MAX_STORED_ALERTS = 50;

type StoredZone = Omit<Zone, "count" | "series" | "flashAt">;
type Persisted = {
  siteName?: string;
  zones?: StoredZone[];
  zonesDay?: string;
  cameras?: LiveCameraDef[];
  rules?: { id: string; enabled: boolean; threshold: number | null }[];
  settings?: Partial<Settings>;
  alerts?: Omit<Alert, "frames" | "captureLeft" | "marker">[];
};

/**
 * The real site. Every number here comes from an actual video source running in this browser.
 * It starts empty and stays honest about it: no invented history, and no comparisons until
 * there's real data to compare against.
 */
export class LiveEngine extends BaseEngine<LiveCamera> {
  readonly mode = "live" as const;
  readonly dwellBins = LIVE_DWELL_BINS;
  readonly actor = "you";
  site = { name: "My Space" };
  settings: Settings = { privacy: false, retentionDays: 14, capacity: 50, staffUniform: null };
  history = new LiveHistory();

  private timer: ReturnType<typeof setInterval> | null = null;
  private notifyAcc = 0;
  private rulesAcc = 0;
  private seriesAcc = 0;
  private saveAcc = 0;
  private dayNow = "";
  private lastPersonEventAt = 0;
  private savedRules: Persisted["rules"] = [];
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  get hasLine() {
    return this.zones.some((z) => z.primary && z.kind === "line" && !this.camera(z.cameraId)?.def.draft);
  }

  get insideLabel() {
    return this.hasLine ? "People inside now" : "People in view now";
  }

  get countLabel() {
    return this.hasLine ? "Entries today" : "People seen today";
  }

  /** The day's main count: entries if there's an entrance line, otherwise people seen. */
  get countToday() {
    return this.hasLine ? this.entries : this.history.seen(new Date(this.now));
  }

  dayRecord(date: Date) {
    return this.history.record(date);
  }

  daysWithData() {
    return this.history.daysWithData();
  }

  protected defaultCameraId() {
    return this.zones.find((z) => z.primary)?.cameraId ?? this.visibleCameras[0]?.def.id;
  }

  start() {
    if (this.ready) return;
    this.now = Date.now();
    this.history.load();
    const stored = this.load();
    if (stored.siteName) this.site = { name: stored.siteName };
    if (stored.settings) this.settings = { ...this.settings, ...stored.settings };
    this.savedRules = stored.rules ?? [];
    this.cameras = (stored.cameras ?? []).map((def) => new LiveCamera(def, this.handlersFor(def.id)));
    const sameDay = stored.zonesDay === dayKey(new Date(this.now));
    this.zones = (stored.zones ?? []).map((z) => {
      const zone = makeZone(z);
      zone.series = Array.from({ length: 12 }, () => 0);
      if (!sameDay) {
        zone.in = 0;
        zone.out = 0;
      }
      return zone;
    });
    this.alerts = (stored.alerts ?? []).map((a) => ({ ...a, frames: [], marker: 0, captureLeft: 0 }));
    try {
      const heat = JSON.parse(localStorage.getItem(HEAT_KEY) ?? "{}") as Record<string, { c?: number[]; s?: number }>;
      for (const cam of this.cameras) this.heatFor(cam.def.id).load(heat[cam.def.id]);
    } catch {}
    try {
      const staff = JSON.parse(localStorage.getItem(STAFF_KEY) ?? "null") as { day: string; data: StaffDay } | null;
      if (staff?.day === dayKey(new Date(this.now))) this.staffLog.load(staff.data);
    } catch {}
    this.syncRules();
    this.loadDay(new Date(this.now));
    this.ready = true;
    this.timer = setInterval(this.tick, TICK_MS);
    this.notify();
    // Network cameras are meant to be always on, so they reconnect by themselves. Webcams stay
    // off until someone presses Start, because they're usually pointed at a person.
    setTimeout(() => {
      for (const cam of this.cameras) if (cam.def.source === "network" && cam.state === "idle") cam.startNetwork();
    }, 0);
  }

  private loadDay(date: Date) {
    this.dayNow = dayKey(date);
    const raw = this.history.raw(date);
    this.entries = raw.e.reduce((a, b) => a + b, 0);
    this.exits = raw.x.reduce((a, b) => a + b, 0);
    this.today = this.history.record(date);
    this.lastWeek = this.history.record(daysAgo(date, 7));
  }

  private handlersFor(cameraId: string): LiveHandlers {
    return {
      zones: () => this.zonesFor(cameraId),
      uniform: () => this.settings.staffUniform,
      privacy: () => this.settings.privacy,
      onChange: (cam) => {
        keepScreenOn(this.cameras.some((c) => c.state === "running" || c.state === "starting" || c.reconnecting));
        if (cam.state === "running") {
          for (const a of this.alerts) {
            if (a.ruleId === "r-offline" && a.cameraId === cameraId && a.status !== "resolved") {
              a.status = "resolved";
              a.log.push({ at: Date.now(), text: "Resolved: camera reconnected" });
            }
          }
        }
        this.notify();
      },
      onCapture: (_cam, frame) => this.extendClips(cameraId, frame),
      onPersonStart: (cam, track) => {
        const date = new Date();
        this.history.raw(date).s[this.slotAt(date)]++;
        this.personEvent(cam, "Person detected", track.score);
      },
      onPersonEnd: (cam, track, seconds) => {
        this.history.recordDwell(new Date(), seconds);
        this.personEvent(cam, `Person left view after ${formatSeconds(seconds)}`, track.score);
      },
      onCross: (cam, zone, direction, track) => {
        if (direction === "in") zone.in++;
        else zone.out++;
        zone.flashAt = performance.now();
        if (zone.primary) {
          const date = new Date();
          const raw = this.history.raw(date);
          const slot = this.slotAt(date);
          if (direction === "in") {
            raw.e[slot]++;
            this.entries++;
          } else {
            raw.x[slot]++;
            this.exits++;
          }
        }
        this.now = Date.now();
        this.pushEvent({
          cameraId,
          kind: zone.primary ? (direction === "in" ? "entry" : "exit") : "line",
          text: zone.primary ? (direction === "in" ? "Entry counted" : "Exit counted") : `${zone.name}: crossed ${direction}`,
          conf: track.score,
          frame: cam.snapshot(),
        });
      },
    };
  }

  private personEvent(cam: LiveCamera, text: string, conf: number) {
    const t = Date.now();
    if (t - this.lastPersonEventAt < 400) return; // A crowd shouldn't flood the feed.
    this.lastPersonEventAt = t;
    this.now = t;
    this.pushEvent({ cameraId: cam.def.id, kind: "line", text, conf, frame: cam.snapshot() });
  }

  private slotAt(date: Date) {
    return Math.floor((date.getHours() * 60 + date.getMinutes()) / 15);
  }

  private tick = () => {
    this.now = Date.now();
    const date = new Date(this.now);
    if (dayKey(date) !== this.dayNow) this.rollOver(date);

    const inView = this.visibleCameras.reduce((a, c) => a + c.peopleInView(), 0);
    this.inside = this.hasLine ? Math.max(0, this.entries - this.exits) : inView;
    const raw = this.history.raw(date);
    const slot = this.slotAt(date);
    raw.o[slot] = Math.max(raw.o[slot], this.inside);
    this.history.recordMinute(date, this.inside);

    const dt = TICK_MS / 1000;
    this.sampleZones(dt);
    this.rulesAcc += dt;
    if (this.rulesAcc >= 0.5) {
      this.rulesAcc = 0;
      this.evalRules();
    }
    this.seriesAcc += dt;
    if (this.seriesAcc >= 10) {
      this.seriesAcc = 0;
      for (const z of this.zones) {
        z.series.push(z.kind === "area" ? z.count : z.in + z.out);
        if (z.series.length > 60) z.series.shift();
      }
    }
    this.saveAcc += dt;
    if (this.saveAcc >= 10) {
      this.saveAcc = 0;
      this.history.save();
      this.saveHeat();
      this.saveStaff();
      this.persist();
    }
    this.notifyAcc += TICK_MS;
    if (this.notifyAcc >= 500) {
      this.notifyAcc = 0;
      this.today = this.history.record(date);
      this.notify();
    }
  };

  private saveStaff() {
    try {
      localStorage.setItem(STAFF_KEY, JSON.stringify({ day: this.dayNow, data: this.staffLog.day }));
    } catch {}
  }

  override updateSettings(patch: Partial<Settings>) {
    super.updateSettings(patch);
    if ("staffUniform" in patch) {
      this.syncRules();
      this.persist();
      this.notify();
    }
  }

  /** Reads the shirt color of the most prominent person on a camera, to use as the staff uniform. */
  sampleUniform(cameraId: string) {
    const color = this.camera(cameraId)?.sampleShirt() ?? null;
    if (color) this.updateSettings({ staffUniform: { color, tolerance: this.settings.staffUniform?.tolerance ?? 0.2 } });
    return color;
  }

  private saveHeat() {
    const data: Record<string, unknown> = {};
    for (const cam of this.cameras) {
      const grid = this.heat.get(cam.def.id);
      if (!cam.def.draft && grid && grid.seconds > 0) data[cam.def.id] = grid;
    }
    try {
      localStorage.setItem(HEAT_KEY, JSON.stringify(data));
    } catch {}
  }

  protected override heatChanged() {
    this.saveHeat();
  }

  private rollOver(date: Date) {
    this.staffLog.clear();
    for (const z of this.zones) {
      z.in = 0;
      z.out = 0;
    }
    this.history.save();
    this.loadDay(date);
    this.persist();
  }

  addCamera(o: { name: string; source: LiveSource; bridgeId?: string; host?: string }) {
    const n = this.cameras.length + 1;
    const def: LiveCameraDef = {
      id: `live-${Date.now().toString(36)}`,
      code: `CAM-${String(n).padStart(2, "0")}`,
      name: o.name,
      location: o.source === "webcam" ? "This device" : o.source === "network" ? "Network camera" : "Video file",
      lenses: ["people"],
      resolution: "",
      nominalFps: 15,
      score: 0,
      quality: [],
      userAdded: true,
      draft: true,
      source: o.source,
      ...(o.bridgeId ? { bridgeId: o.bridgeId, host: o.host } : {}),
    };
    const cam = new LiveCamera(def, this.handlersFor(def.id));
    this.cameras.push(cam);
    this.notify();
    return cam;
  }

  /** Records what was measured about the source and adds the camera to the site. */
  finishCamera(id: string) {
    const cam = this.camera(id);
    if (!cam) return;
    cam.def.draft = false;
    if (cam.def.bridgeId) keepBridgeCamera(cam.def.bridgeId).catch(() => {});
    this.measure(cam);
    this.syncRules();
    this.persist();
    this.notify();
  }

  private measure(cam: LiveCamera) {
    const items = cam.qualityChecks();
    if (!items.length) return;
    cam.def.quality = items;
    cam.def.score = cam.qualityScore(items);
    if (cam.sourceSize.height) cam.def.resolution = `${cam.sourceSize.width} × ${cam.sourceSize.height}`;
  }

  removeCamera(id: string) {
    const cam = this.camera(id);
    cam?.stop();
    // The bridge holds the camera's address and login, so it forgets them too.
    if (cam?.def.bridgeId) void forgetBridgeCamera(cam.def.bridgeId);
    this.cameras = this.cameras.filter((c) => c.def.id !== id);
    this.zones = this.zones.filter((z) => z.cameraId !== id);
    this.heat.delete(id);
    this.saveHeat();
    this.syncRules();
    this.persist();
    this.notify();
  }

  reconnectCamera(id: string) {
    const cam = this.camera(id);
    cam?.resume();
  }

  resetZones(cameraId: string) {
    this.zones = this.zones.filter((z) => z.cameraId !== cameraId);
    this.syncRules();
    this.persist();
    this.notify();
  }

  override addZone(z: Parameters<BaseEngine["addZone"]>[0]) {
    // The first line drawn is almost always the doorway, so it becomes the site's entrance.
    const isFirstLine = z.kind === "line" && !this.zones.some((other) => other.primary);
    return super.addZone(isFirstLine ? { ...z, primary: true } : z);
  }

  setEntranceLine(zoneId: string, on: boolean) {
    for (const z of this.zones) z.primary = on && z.id === zoneId;
    this.syncRules();
    this.persist();
    this.notify();
  }

  renameSite(name: string) {
    this.site = { name };
    this.persist();
    this.notify();
  }

  protected override zonesChanged() {
    this.syncRules();
  }

  /** Alert rules follow from how zones are set up: a capacity or a restriction creates one. */
  private syncRules() {
    const prev = new Map([...(this.savedRules ?? []), ...this.rules].map((r) => [r.id, r]));
    const withSaved = (rule: Rule): Rule => {
      const old = prev.get(rule.id);
      if (!old) return rule;
      // A zone's capacity is the source of truth for its limit.
      return { ...rule, enabled: old.enabled, threshold: rule.kind === "zone_capacity" ? rule.threshold : old.threshold };
    };
    const next: Rule[] = [];
    for (const z of this.zones) {
      if (z.kind !== "area") continue;
      if (z.capacity) next.push(withSaved({ id: `cap-${z.id}`, kind: "zone_capacity", subject: z.name, condition: "exceeds", unit: "people", threshold: z.capacity, forSec: 5, severity: "warning", enabled: true, zoneId: z.id }));
      if (z.restricted) next.push(withSaved({ id: `res-${z.id}`, kind: "restricted", subject: z.name, condition: "is entered by anyone", unit: "", threshold: null, forSec: 2, severity: "critical", enabled: true, zoneId: z.id }));
    }
    if (this.hasLine) next.push(withSaved({ id: "r-occupancy", kind: "occupancy", subject: "Site occupancy", condition: "exceeds", unit: "% of capacity", threshold: 90, forSec: 5, severity: "critical", enabled: true }));
    if (this.settings.staffUniform) {
      next.push(withSaved({ id: "r-staff-ratio", kind: "staff_ratio", subject: "Customers per staff member", condition: "exceeds", unit: "", threshold: 20, forSec: 60, severity: "warning", enabled: true }));
      if (this.zones.some((z) => z.queue && z.kind === "area")) next.push(withSaved({ id: "r-unattended", kind: "unattended", subject: "A queue", condition: "has people waiting with no staff for", unit: "seconds", threshold: 30, forSec: 0, severity: "warning", enabled: true }));
    }
    next.push(withSaved({ id: "r-offline", kind: "offline", subject: "A camera", condition: "disconnects for", unit: "seconds", threshold: 10, forSec: 0, severity: "warning", enabled: true }));
    this.rules = next;
  }

  override updateRule(id: string, patch: Partial<Pick<Rule, "enabled" | "threshold">>) {
    const rule = this.rules.find((r) => r.id === id);
    if (rule?.kind === "zone_capacity" && patch.threshold) {
      const zone = this.zones.find((z) => z.id === rule.zoneId);
      if (zone) zone.capacity = patch.threshold;
    }
    super.updateRule(id, patch);
  }

  protected override alertsChanged() {
    // Clips are real footage held in memory, so only the newest few are kept.
    this.alerts.slice(10).forEach((a) => {
      a.frames = [];
    });
    this.persist();
  }

  /** Forgets all counts and alerts, keeping cameras and zones. */
  clearData() {
    this.history.clear();
    this.staffLog.clear();
    this.saveStaff();
    this.heat.clear();
    this.queues.forEach((q) => q.clear());
    try {
      localStorage.removeItem(HEAT_KEY);
    } catch {}
    this.alerts = [];
    this.events = [];
    this.toasts = [];
    this.entries = 0;
    this.exits = 0;
    this.lastEventAt = 0;
    for (const z of this.zones) {
      z.in = 0;
      z.out = 0;
      z.series = Array.from({ length: 12 }, () => 0);
    }
    this.loadDay(new Date(this.now));
    this.persist();
    this.notify();
  }

  private load(): Persisted {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? (JSON.parse(raw) as Persisted) : {};
    } catch {
      return {};
    }
  }

  protected persist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      const data: Persisted = {
        siteName: this.site.name,
        zones: this.zones.filter((z) => !this.camera(z.cameraId)?.def.draft).map(({ count: _c, series: _s, flashAt: _f, ...rest }) => rest),
        zonesDay: dayKey(new Date(this.now)),
        cameras: this.cameras.filter((c) => !c.def.draft).map((c) => c.def),
        rules: this.rules.map((r) => ({ id: r.id, enabled: r.enabled, threshold: r.threshold })),
        settings: this.settings,
        // Never footage: clips only ever live in this tab's memory.
        alerts: this.alerts.slice(0, MAX_STORED_ALERTS).map(({ frames: _f, captureLeft: _c, marker: _m, ...rest }) => rest),
      };
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(data));
      } catch {}
    }, 250);
  }
}

function formatSeconds(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds - m * 60);
  return s ? `${m}m ${s}s` : `${m}m`;
}
