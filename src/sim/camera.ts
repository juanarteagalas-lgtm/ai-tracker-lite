import { between, clamp, hash, mulberry32, pick, type Rng } from "./rng";
import { CAFE_TABLES, floorPt, isOccluded, LANE_GAP, LANE_HEAD_Z, LANES, SCENES, type SceneDef } from "./scenes";
import { pointInPolygon } from "@/vision/counting";
import type { CameraDef, Frame, FrameAgent, Pt, SimFrame, Zone } from "./types";

type Step = { x: number; z: number; wait?: number; sit?: boolean };

export type Agent = FrameAgent & {
  path: Step[];
  i: number;
  speed: number;
  wait: number;
  leaving: boolean;
  foot: Pt;
  prevFoot: Pt;
  staticPose?: boolean;
  lane?: number;
  slot?: number;
  service?: number;
  seat?: number;
  flowIn?: boolean;
};

export type CrossHandler = (zone: Zone, direction: "in" | "out", agent: Agent) => void;

const BUFFER_SECONDS = 24;
const CAPTURE_HZ = 5;
const LOOKS = 12;

function crossing(a0: Pt, a1: Pt, l0: Pt, l1: Pt): number {
  const d = (a1.x - a0.x) * (l1.y - l0.y) - (a1.y - a0.y) * (l1.x - l0.x);
  if (d === 0) return 0;
  const t = ((l0.x - a0.x) * (l1.y - l0.y) - (l0.y - a0.y) * (l1.x - l0.x)) / d;
  const u = ((l0.x - a0.x) * (a1.y - a0.y) - (l0.y - a0.y) * (a1.x - a0.x)) / d;
  if (t < 0 || t > 1 || u < 0 || u > 1) return 0;
  const lx = l1.x - l0.x;
  const ly = l1.y - l0.y;
  return lx * (a1.y - a0.y) - ly * (a1.x - a0.x) > 0 ? 1 : -1;
}

export class CameraSim {
  scene: SceneDef;
  agents: Agent[] = [];
  buffer: SimFrame[] = [];
  offline = false;
  offlineSince = 0;
  reconnectAt = 0;
  boost = 0;
  crowd = 0;
  exitQueue = 0;
  fps: number;
  latency: number;
  silent = false;
  onCross: CrossHandler | null = null;
  onCapture: ((frame: Frame) => void) | null = null;

  private rng: Rng;
  private nextId: number;
  private t = 0;
  private spawnAcc = 0;
  private crowdAcc = 0;
  private lastExit = 0;
  private captureAcc = 0;
  private nextVisit: number;
  private cageVisitAt: number | null = null;
  private lanes: Agent[][] = [[], []];
  private freeSeats: number[] = [];
  /** Checkout lanes whose cashier is away. A lane with nobody on the till doesn't move. */
  private cashierAway: (number | null)[] = [null, null];
  private nextFloorStaff = 20;

  constructor(
    public def: CameraDef,
    seed = 0,
  ) {
    this.scene = SCENES[def.sceneId];
    this.rng = mulberry32(hash(def.id) + seed);
    this.nextId = 100 + Math.floor(this.rng() * 400);
    this.fps = def.nominalFps;
    this.latency = between(this.rng, 28, 52);
    this.nextVisit = between(this.rng, 40, 90);
    if (def.sceneId === "cafe") this.freeSeats = Array.from({ length: CAFE_TABLES.length * 2 }, (_, i) => i);
    if (def.sceneId === "checkout") this.addCashiers();
    if (def.sceneId === "cafe") this.makeAgent([{ x: 6.25, z: 11.8 }], { staticPose: true, alpha: 1, h: 1.68, look: 12, conf: 0.9 });
    if (def.sceneId === "dock") this.spawnDockWorker();
  }

  private makeAgent(path: Step[], over: Partial<Agent> = {}): Agent {
    const r = this.rng;
    const start = path[0];
    const foot = floorPt(this.scene.g, start.x, start.z);
    const agent: Agent = {
      id: this.nextId++,
      x: start.x,
      z: start.z,
      h: between(r, 1.58, 1.88),
      look: Math.floor(r() * LOOKS),
      phase: r() * 6,
      sit: false,
      alpha: 0,
      conf: 0.9,
      path,
      i: 1,
      speed: between(r, 0.95, 1.4),
      wait: 0,
      leaving: false,
      foot,
      prevFoot: foot,
      ...over,
    };
    this.agents.push(agent);
    return agent;
  }

  private addCashiers() {
    [[-2.95, 8.0], [3.3, 8.0]].forEach(([x, z]) => {
      this.makeAgent([{ x, z }], { staticPose: true, alpha: 1, h: 1.7, look: 12, conf: 0.96 });
    }); // prettier-ignore
  }

  /** Sends a cashier on a break. Their lane stops moving until they're back. */
  cashierBreak(lane: number, seconds: number) {
    const x = lane === 0 ? -2.95 : 3.3;
    const cashier = this.agents.find((a) => a.look === 12 && Math.abs(a.x - x) < 0.2 && Math.abs(a.z - 8) < 0.3 && !a.leaving);
    if (!cashier || this.cashierAway[lane] !== null) return;
    cashier.staticPose = false;
    cashier.path = [{ x, z: 8 }, { x: x + (lane === 0 ? -1.2 : 1.2), z: 9.6 }, { x: lane === 0 ? -9 : 9, z: 10.4 }];
    cashier.i = 1;
    cashier.speed = 1.1;
    cashier.wait = 0;
    this.cashierAway[lane] = this.t + seconds;
  }

  private returnCashiers() {
    this.cashierAway.forEach((back, lane) => {
      if (back === null || this.t < back) return;
      this.cashierAway[lane] = null;
      const x = lane === 0 ? -2.95 : 3.3;
      const side = lane === 0 ? -9 : 9;
      const a = this.makeAgent([{ x: side, z: 10.4 }, { x: x + (lane === 0 ? -1.2 : 1.2), z: 9.6 }, { x, z: 8, wait: Infinity }], { look: 12, h: 1.7, conf: 0.96, speed: 1.2 });
      a.staticPose = false;
    });
  }

  /** On the shop floor a member of staff walks the aisles now and then, helping and tidying. */
  private floorStaff() {
    if (this.t < this.nextFloorStaff || this.agents.some((a) => a.look === 12)) return;
    const r = this.rng;
    this.nextFloorStaff = this.t + between(r, 50, 120);
    const side = r() < 0.5 ? -1 : 1;
    const pts: Step[] = [{ x: side * 0.4, z: 16.5 }];
    for (let i = 0; i < 4; i++) pts.push({ x: between(r, -1.3, 1.3), z: between(r, 5, 15), wait: between(r, 4, 14) });
    pts.push({ x: side * 0.4, z: 16.8 });
    this.makeAgent(pts, { look: 12, speed: 0.9 });
  }

  private spawnDockWorker() {
    const r = this.rng;
    const pts: Step[] = [];
    pts.push({ x: between(r, -3, 8), z: between(r, 5, 12) });
    for (let i = 0; i < 12; i++) pts.push({ x: between(r, -4, 8), z: between(r, 4.5, 13), wait: between(r, 1, 7) });
    this.makeAgent(pts, { alpha: 1, look: 12 });
  }

  spawnEntering() {
    const r = this.rng;
    const side = r() < 0.5 ? -1 : 1;
    const x0 = between(r, -1.9, 1.9);
    this.makeAgent(
      [
        { x: x0, z: 10.9 },
        { x: x0 + between(r, -0.3, 0.3), z: 8.0 },
        { x: side * between(r, 0.8, 2.4), z: 5.3 },
        { x: side * 6.3, z: 4.4 },
      ],
      { flowIn: true },
    );
  }

  spawnExiting() {
    const r = this.rng;
    const side = r() < 0.5 ? -1 : 1;
    const x0 = between(r, -1.9, 1.9);
    this.makeAgent(
      [
        { x: side * 6.3, z: 4.4 },
        { x: side * between(r, 0.8, 2.4), z: 5.3 },
        { x: x0 + between(r, -0.3, 0.3), z: 8.0 },
        { x: x0, z: 10.9 },
      ],
      {},
    );
  }

  private spawnShopper() {
    const r = this.rng;
    const kind = r();
    const side = r() < 0.5 ? -1 : 1;
    if (kind < 0.55) {
      const xa = between(r, -0.5, 0.5);
      const stops = Math.floor(between(r, 1, 4));
      const path: Step[] = [{ x: side * 5, z: 3.6 }, { x: xa, z: 4 }];
      let z = 5;
      for (let i = 0; i < stops; i++) {
        z += between(r, 1.2, 3.4);
        path.push({ x: pick(r, [-1.1, 1.1]) + between(r, -0.1, 0.1), z, wait: between(r, 3, 9) });
      }
      if (r() < 0.5) {
        path.push({ x: xa, z: 16.9 }, { x: side * 8.2, z: 16.9 });
      } else {
        path.push({ x: xa, z: 4 }, { x: -side * 5, z: 3.6 });
      }
      this.makeAgent(path);
    } else if (kind < 0.85) {
      const aisle = side * 3.95;
      this.makeAgent([
        { x: side * 7.5, z: 3.7 },
        { x: aisle, z: 4 },
        { x: aisle + between(r, -0.5, 0.5), z: between(r, 7, 11), wait: between(r, 3, 8) },
        { x: aisle, z: 16.9 },
        { x: side * 8.2, z: 16.9 },
      ]);
    } else {
      this.makeAgent([
        { x: side * 8.2, z: 16.9 + between(r, -0.2, 0.2) },
        { x: -side * 8.2, z: 16.9 + between(r, -0.2, 0.2) },
      ]);
    }
  }

  private behaveEntrance(dt: number, rate: number) {
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this.spawnEntering();
    }
    if (this.crowd > 0) {
      this.crowdAcc += dt;
      if (this.crowdAcc > 0.36) {
        this.crowdAcc = 0;
        this.crowd--;
        this.spawnEntering();
      }
    }
    if (this.exitQueue > 0 && this.t - this.lastExit > 0.7) {
      this.exitQueue--;
      this.lastExit = this.t;
      this.spawnExiting();
    }
  }

  private behaveFloor(dt: number) {
    this.floorStaff();
    const target = this.boost > 0 ? 18 : 11;
    this.spawnAcc += dt;
    if (this.agents.length < target && this.spawnAcc > 1.6) {
      this.spawnAcc = 0;
      this.spawnShopper();
    }
  }

  private behaveCheckout(dt: number) {
    const r = this.rng;
    this.returnCashiers();
    const arrival = this.boost > 0 ? 0.42 : 0.078;
    this.spawnAcc += arrival * dt;
    if (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this.joinQueue();
    }
    this.lanes.forEach((queue, lane) => {
      queue.forEach((agent, slot) => {
        agent.slot = slot;
        const tx = LANES[lane];
        const tz = LANE_HEAD_Z - slot * LANE_GAP;
        const dx = tx - agent.x;
        const dz = tz - agent.z;
        const dist = Math.hypot(dx, dz);
        const step = agent.speed * dt;
        if (dist > step) {
          agent.x += (dx / dist) * step;
          agent.z += (dz / dist) * step;
          agent.phase += dt * agent.speed * 4.2;
        } else if (slot === 0 && this.cashierAway[lane] === null) {
          agent.service = (agent.service ?? 0) - dt;
          if ((agent.service ?? 0) <= 0) {
            queue.shift();
            agent.lane = undefined;
            agent.path = [
              { x: agent.x, z: agent.z },
              { x: tx, z: 10.1 },
              { x: lane === 0 ? -9 : 9, z: 11 },
            ];
            agent.i = 1;
          }
        }
      });
    });
  }

  private joinQueue() {
    const lane = this.lanes[0].length <= this.lanes[1].length ? 0 : 1;
    if (this.lanes[lane].length >= 8) return false;
    const side = lane === 0 ? -1 : 1;
    const agent = this.makeAgent([{ x: side * 5.2, z: 3.9 }], { lane, slot: this.lanes[lane].length });
    agent.service = between(this.rng, 14, 26);
    this.lanes[lane].push(agent);
    return true;
  }

  private seatPosition(seat: number): Step {
    const [tx, tz] = CAFE_TABLES[Math.floor(seat / 2)];
    return { x: tx, z: tz + (seat % 2 === 0 ? -0.66 : 0.66) };
  }

  private behaveCafe(dt: number) {
    const target = (this.boost > 0 ? 16 : 8) + Math.round(3 * Math.sin(this.t / 70));
    const seated = CAFE_TABLES.length * 2 - this.freeSeats.length;
    this.spawnAcc += dt;
    if (seated < target && this.freeSeats.length > 0 && this.spawnAcc > 2) {
      this.spawnAcc = 0;
      this.seatSomeone();
    }
  }

  private seatSomeone() {
    const r = this.rng;
    if (this.freeSeats.length === 0) return false;
    {
      const idx = Math.floor(r() * this.freeSeats.length);
      const seat = this.freeSeats.splice(idx, 1)[0];
      const pos = this.seatPosition(seat);
      const aisle = Math.round(pos.x / 2.4) * 2.4 + (pos.x < 0 ? 1.2 : -1.2);
      this.makeAgent(
        [
          { x: 8, z: 4.6 },
          { x: aisle, z: 4.6 },
          { x: aisle, z: pos.z },
          { x: pos.x, z: pos.z, wait: between(r, 35, 110), sit: true },
          { x: aisle, z: pos.z },
          { x: aisle, z: 4.6 },
          { x: 8, z: 4.6 },
        ],
        { seat },
      );
    }
    return true;
  }

  visitStock(toCage = true) {
    const r = this.rng;
    const stop: Step = toCage
      ? { x: between(r, -4.2, -2), z: between(r, 8, 11), wait: between(r, 9, 16) }
      : { x: between(r, 2, 4), z: between(r, 6, 9), wait: between(r, 6, 12) };
    this.makeAgent(
      [
        { x: 1.5, z: 13.3 },
        { x: 0.2, z: between(r, 10, 12) },
        stop,
        { x: 0.2, z: 11 },
        { x: 1.5, z: 13.3 },
      ],
      { look: 12 },
    );
  }

  /** Schedules a walk into the restricted cage, so a past clip can show it mid-visit. */
  queueVisit(afterSeconds: number) {
    this.cageVisitAt = this.t + afterSeconds;
  }

  private behaveStock() {
    if (this.cageVisitAt !== null && this.t > this.cageVisitAt) {
      this.cageVisitAt = null;
      this.visitStock(true);
    }
    if (this.t > this.nextVisit) {
      this.nextVisit = this.t + between(this.rng, 45, 120);
      this.visitStock(false);
    }
  }

  private advance(a: Agent, dt: number) {
    a.alpha = a.leaving ? a.alpha - dt * 3 : Math.min(1, a.alpha + dt * 2.6);
    if (a.staticPose || a.lane !== undefined) return;
    if (a.wait > 0) {
      a.wait -= dt;
      return;
    }
    const wp = a.path[a.i];
    if (!wp) {
      a.leaving = true;
      return;
    }
    a.sit = false;
    const dx = wp.x - a.x;
    const dz = wp.z - a.z;
    const dist = Math.hypot(dx, dz);
    const step = a.speed * dt;
    if (dist <= step) {
      a.x = wp.x;
      a.z = wp.z;
      a.i++;
      a.wait = wp.wait ?? 0;
      a.sit = !!wp.sit;
    } else {
      a.x += (dx / dist) * step;
      a.z += (dz / dist) * step;
      a.phase += dt * a.speed * 4.2;
    }
  }

  step(dt: number, rate: number, zones: Zone[]) {
    this.t += dt;
    if (this.boost > 0) this.boost -= dt;
    const id = this.def.sceneId;
    if (id === "entrance") this.behaveEntrance(dt, rate);
    else if (id === "floor") this.behaveFloor(dt);
    else if (id === "checkout") this.behaveCheckout(dt);
    else if (id === "cafe") this.behaveCafe(dt);
    else if (id === "stockroom") this.behaveStock();
    else if (id === "dock" && this.agents.length === 0) this.spawnDockWorker();

    const g = this.scene.g;
    for (const a of this.agents) {
      this.advance(a, dt);
      a.prevFoot = a.foot;
      a.foot = floorPt(g, a.x, a.z);
      const target = clamp(1.03 - a.z * 0.019, 0.62, 0.99) + Math.sin(this.t * 0.9 + a.id) * 0.015;
      a.conf += (target - a.conf) * Math.min(1, dt * 1.5);
    }
    for (const z of zones) {
      if (z.kind === "line" && z.points.length === 2) {
        for (const a of this.agents) {
          if (a.alpha < 0.5 || a.staticPose) continue;
          const dir = crossing(a.prevFoot, a.foot, z.points[0], z.points[1]);
          if (dir === 0) continue;
          const isIn = z.flip ? dir < 0 : dir > 0;
          if (!this.silent) this.onCross?.(z, isIn ? "in" : "out", a);
        }
      } else if (z.kind === "area") {
        let count = 0;
        for (const a of this.agents) {
          if (a.alpha > 0.4 && pointInPolygon(a.foot, z.points)) count++;
        }
        z.count = count;
      }
    }
    this.agents = this.agents.filter((a) => {
      if (!(a.leaving && a.alpha <= 0)) return true;
      if (a.seat !== undefined) this.freeSeats.push(a.seat);
      return false;
    });

    this.captureAcc += dt;
    if (this.captureAcc >= 1 / CAPTURE_HZ) {
      this.captureAcc = 0;
      const frame = this.capture();
      this.buffer.push(frame);
      if (this.buffer.length > BUFFER_SECONDS * CAPTURE_HZ) this.buffer.shift();
      this.onCapture?.(frame);
    }
    this.fps = this.def.nominalFps - 0.25 + Math.sin(this.t * 0.7 + this.latency) * 0.25;
  }

  capture(wallTime = this.t): SimFrame {
    return {
      t: wallTime,
      sceneId: this.def.sceneId,
      agents: this.agents.map((a) => ({
        id: a.id,
        x: a.x,
        z: a.z,
        h: a.h,
        look: a.look,
        phase: a.phase,
        sit: a.sit,
        alpha: a.alpha,
        conf: a.conf,
      })),
    };
  }

  get alertableOffline() {
    return this.offline;
  }

  peopleInView() {
    if (this.offline) return 0;
    const id = this.def.sceneId;
    // Customers only: staff in uniform are counted separately.
    return this.agents.filter((a) => a.alpha > 0.4 && a.look !== 12 && a.foot.x > -0.02 && a.foot.x < 1.02 && a.foot.y < 1.25 && !isOccluded(id, a.x, a.z)).length;
  }

  people() {
    if (this.offline) return [];
    return this.agents.filter((a) => a.alpha > 0.4).map((a) => ({ id: a.id, p: a.foot, staff: a.look === 12 }));
  }

  confidence() {
    const people = this.agents.filter((a) => a.alpha > 0.4);
    return people.length ? people.reduce((a, p) => a + p.conf, 0) / people.length : null;
  }

  warmUp(seconds: number, zones: Zone[], onStep?: (dt: number) => void) {
    this.silent = true;
    for (let i = 0; i < seconds * 5; i++) {
      this.step(0.2, 0.05, zones);
      onStep?.(0.2);
    }
    this.silent = false;
  }
}

export const CAPTURE_INTERVAL_S = 1 / CAPTURE_HZ;
