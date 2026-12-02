import { BaseEngine, makeZone } from "./base";
import { CameraSim } from "@/sim/camera";
import { hash, mulberry32 } from "@/sim/rng";
import { floorPt, SCENES } from "@/sim/scenes";
import { buildDay, daysAgo, DWELL_BINS, entryRate, SLOTS } from "@/sim/traffic";
import type { Alert, CameraDef, Frame, Pt, Rule, SceneId, Settings, Severity, SimFrame, Zone } from "@/sim/types";
import { pointInPolygon } from "@/vision/counting";

const STORE_KEY = "aitracker.state.v1";
const TICK_MS = 50;

const fp = (id: SceneId, x: number, z: number) => floorPt(SCENES[id].g, x, z);
const rect = (id: SceneId, x0: number, x1: number, z0: number, z1: number): Pt[] => [
  fp(id, x0, z1),
  fp(id, x1, z1),
  fp(id, x1, z0),
  fp(id, x0, z0),
];

const CAMERA_DEFS: CameraDef[] = [
  {
    id: "cam-01",
    code: "CAM-01",
    name: "Main Entrance",
    sceneId: "entrance",
    location: "Front of store",
    lenses: ["people"],
    resolution: "1920 × 1080",
    nominalFps: 15,
    score: 94,
    quality: [
      { label: "Resolution", value: "1080p", level: "good" },
      { label: "Frame rate", value: "15 fps", level: "good" },
      { label: "Lighting", value: "Bright, slight backlight", level: "good" },
      { label: "View angle", value: "Clear view of doors", level: "good" },
    ],
  },
  {
    id: "cam-02",
    code: "CAM-02",
    name: "Sales Floor",
    sceneId: "floor",
    location: "Aisles 3–5",
    lenses: ["people"],
    resolution: "1920 × 1080",
    nominalFps: 15,
    score: 88,
    quality: [
      { label: "Resolution", value: "1080p", level: "good" },
      { label: "Frame rate", value: "15 fps", level: "good" },
      { label: "Lighting", value: "Even", level: "good" },
      { label: "View angle", value: "Shelves hide side aisles", level: "fair" },
    ],
  },
  {
    id: "cam-03",
    code: "CAM-03",
    name: "Checkout Lanes",
    sceneId: "checkout",
    location: "Lanes 1–3",
    lenses: ["people"],
    resolution: "2560 × 1440",
    nominalFps: 15,
    score: 96,
    quality: [
      { label: "Resolution", value: "1440p", level: "good" },
      { label: "Frame rate", value: "15 fps", level: "good" },
      { label: "Lighting", value: "Even", level: "good" },
      { label: "View angle", value: "Full view of queues", level: "good" },
    ],
  },
  {
    id: "cam-04",
    code: "CAM-04",
    name: "Café Seating",
    sceneId: "cafe",
    location: "Café",
    lenses: ["people"],
    resolution: "1920 × 1080",
    nominalFps: 12,
    score: 81,
    quality: [
      { label: "Resolution", value: "1080p", level: "good" },
      { label: "Frame rate", value: "12 fps", level: "fair" },
      { label: "Lighting", value: "Warm, low contrast", level: "fair" },
      { label: "View angle", value: "Full view of tables", level: "good" },
    ],
  },
  {
    id: "cam-05",
    code: "CAM-05",
    name: "Back Stockroom",
    sceneId: "stockroom",
    location: "Back of house",
    lenses: ["people"],
    resolution: "1920 × 1080",
    nominalFps: 15,
    score: 72,
    quality: [
      { label: "Resolution", value: "1080p", level: "good" },
      { label: "Frame rate", value: "15 fps", level: "good" },
      { label: "Lighting", value: "Dim in far corners", level: "fair" },
      { label: "View angle", value: "Racks block far left", level: "fair" },
    ],
  },
  {
    id: "cam-06",
    code: "CAM-06",
    name: "Loading Dock",
    sceneId: "dock",
    location: "Rear yard",
    lenses: ["people"],
    resolution: "1920 × 1080",
    nominalFps: 15,
    score: 85,
    quality: [
      { label: "Resolution", value: "1080p", level: "good" },
      { label: "Frame rate", value: "15 fps", level: "good" },
      { label: "Lighting", value: "Daylight only", level: "fair" },
      { label: "View angle", value: "Full view of apron", level: "good" },
    ],
  },
];

function defaultZones(): Zone[] {
  return [
    makeZone({
      id: "z-entrance",
      cameraId: "cam-01",
      name: "Entrance line",
      kind: "line",
      primary: true,
      points: [fp("entrance", -2.75, 7.6), fp("entrance", 2.75, 7.6)],
    }),
    makeZone({ id: "z-aisle", cameraId: "cam-02", name: "Aisle 4", kind: "area", capacity: 8, points: rect("floor", -1.5, 1.5, 4.5, 15.5) }),
    makeZone({ id: "z-queue", cameraId: "cam-03", name: "Checkout queue", kind: "area", queue: true, points: rect("checkout", -1.5, 1.92, 3.25, 8.85) }),
    makeZone({ id: "z-cafe", cameraId: "cam-04", name: "Café seating", kind: "area", capacity: 14, points: rect("cafe", -4.7, 4.7, 5.1, 10.3) }),
    makeZone({ id: "z-cage", cameraId: "cam-05", name: "Stock cage", kind: "area", restricted: true, points: rect("stockroom", -4.7, -1.6, 7.2, 12) }),
    makeZone({ id: "z-apron", cameraId: "cam-06", name: "Dock apron", kind: "area", points: rect("dock", -3.5, 8.5, 4.6, 13.5) }),
  ];
}

const defaultRules = (): Rule[] => [
  { id: "r-queue", kind: "queue", subject: "Checkout queue", condition: "exceeds", unit: "people", threshold: 6, forSec: 12, severity: "warning", enabled: true, zoneId: "z-queue" },
  { id: "r-occupancy", kind: "occupancy", subject: "Site occupancy", condition: "exceeds", unit: "% of capacity", threshold: 75, forSec: 5, severity: "critical", enabled: true },
  { id: "r-cafe", kind: "zone_capacity", subject: "Café seating", condition: "exceeds", unit: "people", threshold: 14, forSec: 20, severity: "warning", enabled: true, zoneId: "z-cafe" },
  { id: "r-cage", kind: "restricted", subject: "Stock cage", condition: "is entered by anyone", unit: "", threshold: null, forSec: 2, severity: "critical", enabled: true, zoneId: "z-cage" },
  { id: "r-offline", kind: "offline", subject: "Any camera", condition: "goes offline for", unit: "seconds", threshold: 10, forSec: 0, severity: "warning", enabled: true },
  { id: "r-staff-ratio", kind: "staff_ratio", subject: "Customers per staff member", condition: "exceeds", unit: "", threshold: 45, forSec: 45, severity: "warning", enabled: true },
  { id: "r-unattended", kind: "unattended", subject: "A checkout queue", condition: "has people waiting with no staff for", unit: "seconds", threshold: 20, forSec: 0, severity: "warning", enabled: true },
];

type Persisted = {
  zones?: Omit<Zone, "count" | "in" | "out" | "series" | "flashAt">[];
  cameras?: CameraDef[];
  rules?: { id: string; enabled: boolean; threshold: number | null }[];
  settings?: Partial<Settings>;
};

/** The simulated site: invented cameras and traffic, for demos and for showing what the product does. */
export class DemoEngine extends BaseEngine<CameraSim> {
  readonly mode = "demo" as const;
  readonly insideLabel = "People inside now";
  readonly countLabel = "Entries today";
  readonly dwellBins = DWELL_BINS;
  readonly actor = "Demo Manager";
  site = { name: "Harbor Street Market" };
  settings: Settings = { privacy: false, retentionDays: 14, capacity: 350, staffUniform: { color: "#2d6a5e", tolerance: 0.2 } };
  paused = false;

  private pool: number[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private notifyAcc = 0;
  private rulesAcc = 0;
  private seriesAcc = 0;
  private elapsed = 0;
  private beats: { at: number; run: () => void }[] = [];
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private rng = mulberry32(hash("engine"));

  dayRecord(date: Date) {
    return buildDay(date);
  }

  daysWithData() {
    return 60;
  }

  protected defaultCameraId() {
    return "cam-01";
  }

  start() {
    if (this.ready) return;
    const real = new Date();
    const h = real.getHours();
    const clock = h >= 9 && h < 19 ? real : new Date(real.getFullYear(), real.getMonth(), real.getDate(), 14, 20, 0);
    this.now = clock.getTime();

    const stored = this.load();
    if (stored.settings) this.settings = { ...this.settings, ...stored.settings };

    const fresh = buildDay(clock);
    this.today = { ...fresh, entries: [...fresh.entries], exits: [...fresh.exits], occupancy: [...fresh.occupancy] };
    this.lastWeek = buildDay(daysAgo(clock, 7));
    this.seedCounters();

    const defs = [...CAMERA_DEFS, ...(stored.cameras ?? [])];
    this.cameras = defs.map((d) => this.makeSim(d));

    this.zones = stored.zones ? stored.zones.map((z) => makeZone(z)) : defaultZones();
    const primary = this.zones.find((z) => z.primary);
    if (primary) {
      primary.in = this.entries;
      primary.out = this.exits;
    }
    this.rules = defaultRules().map((r) => {
      const saved = stored.rules?.find((s) => s.id === r.id);
      return saved ? { ...r, enabled: saved.enabled, threshold: saved.threshold } : r;
    });

    for (const cam of this.cameras) {
      // The demo opens with a few minutes' worth of heatmap, so it isn't blank on every visit.
      const grid = this.heatFor(cam.def.id);
      const weight = 6;
      cam.warmUp(40, this.zonesFor(cam.def.id), (dt) => {
        grid.seconds += dt * weight;
        for (const { p } of cam.people()) grid.add(p.x, p.y, dt * weight);
      });
    }
    for (const z of this.zones) {
      const base = z.kind === "area" ? z.count : 0;
      z.series = Array.from({ length: 36 }, (_, i) => Math.max(0, Math.round(base + 2.2 * Math.sin(i / 4 + hash(z.id) % 7) + (this.rng() - 0.5) * 2)));
    }

    this.seedStaff();
    this.seedEvents();
    this.seedAlerts();

    this.beats = [
      { at: 26, run: () => this.boostCheckout(38) },
      { at: 140, run: () => this.camera("cam-05")?.visitStock(true) },
      // Both cashiers step away at once, so the checkout queue goes unattended for a while.
      { at: 55, run: () => this.camera("cam-03")?.cashierBreak(1, 100) },
      { at: 70, run: () => this.camera("cam-03")?.cashierBreak(0, 70) },
      { at: 600, run: () => this.camera("cam-03")?.cashierBreak(1, 80) },
      { at: 330, run: () => this.boostCheckout(38) },
      { at: 720, run: () => this.boostCheckout(38) },
    ].sort((a, b) => a.at - b.at); // They run in time order, so the list must be too.

    this.ready = true;
    this.lastTick = performance.now();
    this.timer = setInterval(this.tick, TICK_MS);
    this.notify();
  }

  /**
   * Today's staffing so far, so the Staff page has a day to show: a steady morning, a lunch
   * rush with people on break, and a stronger afternoon team.
   */
  private seedStaff() {
    const d = new Date(this.now);
    const slotF = (d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60) / 15;
    const nowSlot = Math.floor(slotF);
    const r = mulberry32(hash(`staff-${d.toDateString()}`));
    const rota = (h: number) => (h < 8 || h >= 21 ? 0 : h < 10 ? 4 : h < 12 ? 6 : h < 14 ? 4 : h < 17 ? 6 : 7);
    const log = this.staffLog;
    log.clear();
    for (let slot = 0; slot <= nowSlot; slot++) {
      const staff = rota(Math.floor(slot / 4));
      if (!staff) continue;
      const seconds = slot < nowSlot ? 900 : Math.round((slotF - nowSlot) * 900);
      const onCamera = Math.max(1, staff - (r() < 0.3 ? 1 : 0) + (r() < 0.15 ? 1 : 0));
      const occ = this.today.occupancy[slot] ?? 0;
      const busy = Math.min(0.94, 0.3 + occ / 260 + (r() - 0.5) * 0.08);
      log.day.observed[slot] = seconds;
      log.day.staff[slot] = onCamera * seconds;
      log.day.busy[slot] = onCamera * seconds * busy;
      const lunch = slot >= 49 && slot <= 52;
      log.day.unattended[slot] = Math.round(seconds * (lunch ? 0.08 + r() * 0.12 : r() < 0.2 ? r() * 0.05 : 0));
    }
  }

  private seedCounters() {
    const clock = new Date(this.now);
    const slotF = (clock.getHours() * 60 + clock.getMinutes() + clock.getSeconds() / 60) / 15;
    const slot = Math.floor(slotF);
    const frac = slotF - slot;
    const t = this.today;
    let entries = 0;
    for (let s = 0; s < slot; s++) entries += t.entries[s];
    entries += Math.round(t.entries[slot] * frac);
    const prev = slot > 0 ? t.occupancy[slot - 1] : 0;
    const inside = Math.round(prev + (t.occupancy[slot] - prev) * frac);
    this.entries = entries;
    this.inside = Math.max(0, inside);
    this.exits = Math.max(0, entries - this.inside);
    t.entries[slot] = Math.round(t.entries[slot] * frac);
    t.exits[slot] = Math.round(t.exits[slot] * frac);
    t.occupancy[slot] = this.inside;
    for (let s = slot + 1; s < SLOTS; s++) {
      t.entries[s] = 0;
      t.exits[s] = 0;
      t.occupancy[s] = 0;
    }
    this.pool = Array.from({ length: this.inside }, () => this.now + this.visitLength(true));
  }

  private visitLength(already = false) {
    const mean = (already ? 16 : 24) * 60 * 1000;
    return Math.min(70 * 60 * 1000, 25000 - Math.log(1 - this.rng()) * mean);
  }

  private makeSim(def: CameraDef) {
    const cam = new CameraSim(def);
    cam.onCross = (zone, dir, agent) => this.handleCross(cam, zone, dir, agent.conf);
    cam.onCapture = (frame) => this.extendClips(def.id, frame);
    if (def.id === "cam-06") {
      cam.offline = true;
      cam.offlineSince = this.now - 6 * 60 * 1000;
    }
    return cam;
  }

  private handleCross(cam: CameraSim, zone: Zone, dir: "in" | "out", conf: number) {
    if (dir === "in") zone.in++;
    else zone.out++;
    zone.flashAt = performance.now();
    if (zone.primary) {
      const slot = this.slotNow();
      if (dir === "in") {
        this.entries++;
        this.inside++;
        this.today.entries[slot]++;
        this.pool.push(this.now + this.visitLength());
      } else {
        this.exits++;
        this.inside = Math.max(0, this.inside - 1);
        this.today.exits[slot]++;
      }
      this.today.occupancy[slot] = this.inside;
    }
    this.pushEvent({
      cameraId: cam.def.id,
      kind: zone.primary ? (dir === "in" ? "entry" : "exit") : "line",
      text: zone.primary ? (dir === "in" ? "Entry counted" : "Exit counted") : `${zone.name}: crossed ${dir}`,
      conf,
      frame: cam.capture(),
    });
  }

  private seedEvents() {
    const cam = this.camera("cam-01");
    if (!cam) return;
    const count = 9;
    for (let i = count; i >= 1; i--) {
      const frame = cam.buffer[Math.max(0, cam.buffer.length - 1 - i * 10)] ?? cam.capture();
      const isEntry = i % 3 !== 0;
      this.pushEvent({
        cameraId: "cam-01",
        kind: isEntry ? "entry" : "exit",
        text: isEntry ? "Entry counted" : "Exit counted",
        conf: 0.88 + this.rng() * 0.1,
        frame,
        at: this.now - i * 7000,
      });
    }
  }

  /** Runs a throwaway copy of a camera so a past alert still has a real clip to scrub. */
  private pastClip(def: CameraDef, prep: (sim: CameraSim) => void): { frames: SimFrame[]; marker: number } {
    const sim = new CameraSim(def, 7 + this.counter++);
    prep(sim);
    sim.warmUp(46, []);
    const frames = sim.buffer.slice();
    return { frames, marker: Math.floor(frames.length * 0.66) };
  }

  private seedAlerts() {
    const def = (id: string) => this.camera(id)!.def;
    const min = 60 * 1000;
    const past = (o: {
      ruleId: string;
      severity: Severity;
      title: string;
      why: string;
      cameraId: string;
      minsAgo: number;
      zoneId: string;
      metricLabel: string;
      metricLimit: string;
      confidence: number;
      prep: (sim: CameraSim) => void;
      note: string;
    }) => {
      const at = this.now - o.minsAgo * min;
      const clip = this.pastClip(def(o.cameraId), o.prep);
      const zone = this.zones.find((z) => z.id === o.zoneId);
      const g = SCENES[def(o.cameraId).sceneId].g;
      const atMarker = clip.frames[clip.marker]?.agents ?? [];
      const inZone = zone ? atMarker.filter((a) => pointInPolygon(floorPt(g, a.x, a.z), zone.points)).length : atMarker.length;
      const alert: Alert = {
        id: `a${++this.counter}`,
        ruleId: o.ruleId,
        severity: o.severity,
        title: o.title,
        why: o.why,
        cameraId: o.cameraId,
        at,
        status: "resolved",
        metricLabel: o.metricLabel,
        metricValue: `${inZone} ${inZone === 1 ? "person" : "people"}`,
        metricLimit: o.metricLimit,
        confidence: o.confidence,
        frames: clip.frames,
        marker: clip.marker,
        captureLeft: 0,
        log: [
          { at, text: "Alert fired" },
          { at: at + 2 * min, text: "Acknowledged by Demo Manager" },
          { at: at + 7 * min, text: o.note },
        ],
      };
      this.alerts.push(alert);
    };
    past({
      ruleId: "r-queue",
      severity: "warning",
      title: "Queue building at checkout",
      why: "Checkout queue held above 6 people for 12 seconds.",
      cameraId: "cam-03",
      minsAgo: 41,
      zoneId: "z-queue",
      metricLabel: "Queue length",
      metricLimit: "Limit 6",
      confidence: 0.93,
      prep: (s) => (s.boost = 60),
      note: "Resolved: lane 3 opened",
    });
    past({
      ruleId: "r-cafe",
      severity: "warning",
      title: "Café seating over capacity",
      why: "Café seating held above 14 people for 20 seconds.",
      cameraId: "cam-04",
      minsAgo: 108,
      zoneId: "z-cafe",
      metricLabel: "People in zone",
      metricLimit: "Limit 14",
      confidence: 0.86,
      prep: (s) => (s.boost = 60),
      note: "Resolved: cleared on its own",
    });
    past({
      ruleId: "r-cage",
      severity: "critical",
      title: "Person in Stock cage",
      why: "A person was detected inside the restricted Stock cage zone.",
      cameraId: "cam-05",
      minsAgo: 184,
      zoneId: "z-cage",
      metricLabel: "People in zone",
      metricLimit: "Limit 0",
      confidence: 0.82,
      prep: (s) => s.queueVisit(30),
      note: "Resolved: scheduled restock, marked as expected",
    });
    const dock = this.camera("cam-06");
    if (dock) {
      this.alerts.unshift({
        id: `a${++this.counter}`,
        ruleId: "r-offline",
        severity: "warning",
        title: "Camera offline: Loading Dock",
        why: "No frames received from CAM-06 for more than 10 seconds.",
        cameraId: "cam-06",
        at: dock.offlineSince,
        status: "open",
        metricLabel: "Stream",
        metricValue: "No frames",
        metricLimit: "Limit 10 s",
        confidence: null,
        frames: [],
        marker: 0,
        captureLeft: 0,
        log: [{ at: dock.offlineSince, text: "Alert fired" }],
      });
    }
  }

  get avgLatency() {
    return super.avgLatency + Math.sin(this.elapsed / 3) * 3;
  }

  private boostCheckout(seconds: number) {
    const cam = this.camera("cam-03");
    if (cam) cam.boost = seconds;
  }

  private tick = () => {
    const t = performance.now();
    const real = t - this.lastTick;
    this.lastTick = t;
    if (this.paused) return;
    this.now += real;
    this.elapsed += real / 1000;
    const dt = Math.min(real / 1000, 0.5);

    // Browsers slow timers in background tabs, so catch up in small steps to keep people walking smoothly.
    const catchUp = Math.min(real / 1000, 5);
    const steps = Math.max(1, Math.ceil(catchUp / 0.1));
    const rate = entryRate(new Date(this.now));
    for (const cam of this.cameras) {
      if (cam.offline) {
        if (cam.reconnectAt && t >= cam.reconnectAt) this.bringOnline(cam);
        continue;
      }
      const zones = this.zonesFor(cam.def.id);
      for (let i = 0; i < steps; i++) cam.step(catchUp / steps, rate, zones);
    }

    const entrance = this.camera("cam-01");
    if (entrance && !entrance.offline) {
      let queued = 0;
      this.pool = this.pool.filter((at) => {
        if (at <= this.now) {
          queued++;
          return false;
        }
        return true;
      });
      entrance.exitQueue += queued;
    }

    while (this.beats.length && this.elapsed >= this.beats[0].at) this.beats.shift()!.run();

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
    this.notifyAcc += real;
    if (this.notifyAcc >= 500) {
      this.notifyAcc = 0;
      this.notify();
    }
  };

  sendCrowd() {
    const cam = this.camera("cam-01");
    if (cam) cam.crowd += 160;
    this.boostCheckout(60);
    const cafe = this.camera("cam-04");
    if (cafe) cafe.boost = 90;
    const floor = this.camera("cam-02");
    if (floor) floor.boost = 90;
  }

  dropCamera(id: string) {
    const cam = this.camera(id);
    if (!cam) return;
    cam.offline = true;
    cam.reconnectAt = 0;
    cam.offlineSince = this.now - 11000;
    this.pushEvent({ cameraId: id, kind: "system", text: `${cam.def.name} lost connection`, conf: null, frame: null });
    this.notify();
  }

  reconnectCamera(id: string) {
    const cam = this.camera(id);
    if (!cam || !cam.offline) return;
    cam.reconnectAt = performance.now() + 1800;
    this.notify();
  }

  private bringOnline(cam: CameraSim) {
    cam.offline = false;
    cam.reconnectAt = 0;
    cam.warmUp(10, []);
    for (const a of this.alerts) {
      if (a.ruleId === "r-offline" && a.cameraId === cam.def.id && a.status !== "resolved") {
        a.status = "resolved";
        a.log.push({ at: this.now, text: "Resolved: camera reconnected" });
      }
    }
    this.pushEvent({ cameraId: cam.def.id, kind: "system", text: `${cam.def.name} back online`, conf: null, frame: cam.capture() });
    this.notify();
  }

  addCamera(o: { name: string; location: string; sceneId: SceneId; draft?: boolean; resolution?: string; fps?: number }) {
    const n = this.cameras.length + 1;
    const def: CameraDef = {
      id: `cam-u${Date.now().toString(36)}`,
      code: `CAM-${String(n).padStart(2, "0")}`,
      name: o.name,
      sceneId: o.sceneId,
      location: o.location,
      lenses: ["people"],
      resolution: o.resolution ?? "1920 × 1080",
      nominalFps: o.fps ?? 15,
      score: 87,
      quality: [
        { label: "Resolution", value: "1080p", level: "good" },
        { label: "Frame rate", value: `${o.fps ?? 15} fps`, level: "good" },
        { label: "Lighting", value: "Even", level: "good" },
        { label: "View angle", value: "Good coverage", level: "good" },
      ],
      userAdded: true,
      draft: o.draft,
    };
    const cam = this.makeSim(def);
    cam.warmUp(30, []);
    this.cameras.push(cam);
    this.persist();
    this.notify();
    return def.id;
  }

  updateCamera(id: string, patch: Partial<CameraDef>) {
    const cam = this.camera(id);
    if (!cam) return;
    Object.assign(cam.def, patch);
    this.persist();
    this.notify();
  }

  removeCamera(id: string) {
    this.cameras = this.cameras.filter((c) => c.def.id !== id);
    this.zones = this.zones.filter((z) => z.cameraId !== id);
    this.persist();
    this.notify();
  }

  resetZones(cameraId: string) {
    this.zones = this.zones.filter((z) => z.cameraId !== cameraId);
    const fresh = defaultZones().filter((z) => z.cameraId === cameraId);
    for (const z of fresh) {
      z.series = Array.from({ length: 12 }, () => 0);
      if (z.primary) {
        z.in = this.entries;
        z.out = this.exits;
      }
    }
    this.zones.push(...fresh);
    this.persist();
    this.notify();
  }

  resetDemo() {
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {}
    window.location.assign("/");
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
        zones: this.zones
          .filter((z) => !this.camera(z.cameraId)?.def.draft)
          .map(({ count: _c, in: _i, out: _o, series: _s, flashAt: _f, ...rest }) => rest),
        cameras: this.cameras.filter((c) => c.def.userAdded && !c.def.draft).map((c) => c.def),
        rules: this.rules.map((r) => ({ id: r.id, enabled: r.enabled, threshold: r.threshold })),
        settings: this.settings,
      };
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(data));
      } catch {}
    }, 250);
  }
}
