import { between, hash, mulberry32, pick, type Rng } from "./rng";
import type { Pt, SceneId } from "./types";

/** Scenes are painted in this space, then scaled to whatever size a feed needs. */
export const VW = 960;
export const VH = 540;

export type V3 = [number, number, number];
export type SceneGeom = { f: number; camH: number; hy: number; camX: number };

export function project(g: SceneGeom, x: number, y: number, z: number): [number, number] {
  const zz = Math.max(z, 0.25);
  return [VW / 2 + (g.f * (x - g.camX)) / zz, g.hy + (g.f * (g.camH - y)) / zz];
}

export function floorPt(g: SceneGeom, x: number, z: number): Pt {
  const [sx, sy] = project(g, x, 0, z);
  return { x: sx / VW, y: sy / VH };
}

const toRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function shade(hex: string, f: number) {
  const [r, g, b] = toRgb(hex);
  const c = (v: number) => Math.round(Math.min(255, v * f));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

const PRODUCT = [
  "#a8584a",
  "#b5803f",
  "#b5a35a",
  "#6a8c5f",
  "#4c7f80",
  "#566d98",
  "#7d6491",
  "#b7b3a8",
  "#98948b",
  "#bb7f68",
  "#6f92a8",
  "#9c4c5a",
];

export class Painter {
  constructor(
    public c: CanvasRenderingContext2D,
    public g: SceneGeom,
  ) {}

  pt(x: number, y: number, z: number) {
    return project(this.g, x, y, z);
  }

  quad(pts: V3[], fill: string | CanvasGradient) {
    const { c } = this;
    c.beginPath();
    pts.forEach(([x, y, z], i) => {
      const [sx, sy] = this.pt(x, y, z);
      if (i === 0) c.moveTo(sx, sy);
      else c.lineTo(sx, sy);
    });
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }

  floorRect(x0: number, x1: number, z0: number, z1: number, fill: string | CanvasGradient) {
    this.quad([[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]], fill); // prettier-ignore
  }

  wallRect(x0: number, x1: number, y0: number, y1: number, z: number, fill: string | CanvasGradient) {
    this.quad([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], fill); // prettier-ignore
  }

  vGrad(y0: number, y1: number, a: string, b: string) {
    const gr = this.c.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, a);
    gr.addColorStop(1, b);
    return gr;
  }

  room(o: {
    x0: number;
    x1: number;
    zBack: number;
    h: number;
    floorNear: string;
    floorFar: string;
    wallNear: string;
    wallFar: string;
    ceilNear: string;
    ceilFar: string;
    back: string;
  }) {
    const { c } = this;
    const zF = 0.7;
    const [, topBack] = this.pt(o.x0, o.h, o.zBack);
    const [, botBack] = this.pt(o.x0, 0, o.zBack);
    c.fillStyle = this.vGrad(0, topBack, o.ceilNear, o.ceilFar);
    c.fillRect(0, 0, VW, topBack + 1);
    c.fillStyle = this.vGrad(botBack, VH, o.floorFar, o.floorNear);
    c.fillRect(0, botBack - 1, VW, VH - botBack + 1);
    this.wallRect(o.x0, o.x1, 0, o.h, o.zBack, o.back);
    const [lNear] = this.pt(o.x0, 0, zF);
    const [lFar] = this.pt(o.x0, 0, o.zBack);
    const lg = c.createLinearGradient(lNear, 0, lFar, 0);
    lg.addColorStop(0, o.wallNear);
    lg.addColorStop(1, o.wallFar);
    this.quad([[o.x0, 0, zF], [o.x0, 0, o.zBack], [o.x0, o.h, o.zBack], [o.x0, o.h, zF]], lg); // prettier-ignore
    const [rNear] = this.pt(o.x1, 0, zF);
    const [rFar] = this.pt(o.x1, 0, o.zBack);
    const rg = c.createLinearGradient(rNear, 0, rFar, 0);
    rg.addColorStop(0, o.wallNear);
    rg.addColorStop(1, o.wallFar);
    this.quad([[o.x1, 0, zF], [o.x1, 0, o.zBack], [o.x1, o.h, o.zBack], [o.x1, o.h, zF]], rg); // prettier-ignore
  }

  tiles(x0: number, x1: number, z0: number, z1: number, size: number, tint: string, line: string) {
    const { c } = this;
    let row = 0;
    for (let z = z0; z < z1; z += size, row++) {
      let col = 0;
      for (let x = x0; x < x1; x += size, col++) {
        if ((row + col) % 2 === 0) this.floorRect(x, x + size, z, z + size, tint);
      }
    }
    c.strokeStyle = line;
    c.lineWidth = 1;
    c.beginPath();
    for (let z = z0; z <= z1; z += size) {
      const [ax, ay] = this.pt(x0, 0, z);
      const [bx, by] = this.pt(x1, 0, z);
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
    }
    for (let x = x0; x <= x1; x += size) {
      const [ax, ay] = this.pt(x, 0, z0);
      const [bx, by] = this.pt(x, 0, z1);
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
    }
    c.stroke();
  }

  glow(x: number, z: number, radius: number, color: string, alpha: number) {
    const { c, g } = this;
    const [sx, sy] = this.pt(x, 0, z);
    const r = (g.f * radius) / z;
    c.save();
    c.translate(sx, sy);
    c.scale(1, Math.min(0.9, (g.camH / z) * 0.95));
    const rg = c.createRadialGradient(0, 0, 0, 0, 0, r);
    rg.addColorStop(0, color);
    rg.addColorStop(1, "transparent");
    c.globalCompositeOperation = "screen";
    c.globalAlpha = alpha;
    c.fillStyle = rg;
    c.fillRect(-r, -r, r * 2, r * 2);
    c.restore();
  }

  ceilingLight(x: number, z: number, w: number, d: number, y: number) {
    this.quad(
      [
        [x - w / 2, y, z - d / 2],
        [x + w / 2, y, z - d / 2],
        [x + w / 2, y, z + d / 2],
        [x - w / 2, y, z + d / 2],
      ],
      "#e9eff0",
    );
  }

  box(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, top: string, front: string, side: string) {
    const { g } = this;
    if (g.camX < x0) this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], side); // prettier-ignore
    else if (g.camX > x1) this.quad([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], side); // prettier-ignore
    if (y1 < g.camH) this.quad([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], top); // prettier-ignore
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], front); // prettier-ignore
  }

  /** Stocked shelving on a face that runs along z, seen from the aisle. */
  shelfSide(x: number, z0: number, z1: number, h: number, levels: number, r: Rng) {
    const step = (h - 0.14) / levels;
    for (let l = 0; l < levels; l++) {
      const y = 0.14 + l * step;
      const lit = 0.72 + (l / levels) * 0.34;
      this.quad([[x, y - 0.03, z0], [x, y - 0.03, z1], [x, y, z1], [x, y, z0]], "#8d9499"); // prettier-ignore
      let z = z0 + 0.02;
      while (z < z1 - 0.06) {
        const color = pick(r, PRODUCT);
        const facings = Math.floor(between(r, 2, 6));
        const ph = between(r, 0.5, 0.9) * (step - 0.05);
        for (let f = 0; f < facings && z < z1 - 0.06; f++) {
          const w = Math.min(between(r, 0.1, 0.16), z1 - z - 0.01);
          const v = lit * between(r, 0.88, 1.08);
          this.quad([[x, y, z], [x, y, z + w], [x, y + ph, z + w], [x, y + ph, z]], shade(color, v)); // prettier-ignore
          z += w + 0.012;
        }
        z += 0.01;
      }
    }
  }

  /** Stocked shelving on a face that looks straight back at the camera. */
  shelfFront(x0: number, x1: number, z: number, h: number, levels: number, r: Rng) {
    const step = (h - 0.14) / levels;
    for (let l = 0; l < levels; l++) {
      const y = 0.14 + l * step;
      const lit = 0.74 + (l / levels) * 0.34;
      this.wallRect(x0, x1, y - 0.03, y, z, "#8d9499");
      let x = x0 + 0.02;
      while (x < x1 - 0.06) {
        const color = pick(r, PRODUCT);
        const facings = Math.floor(between(r, 2, 5));
        const ph = between(r, 0.5, 0.9) * (step - 0.05);
        for (let f = 0; f < facings && x < x1 - 0.06; f++) {
          const w = Math.min(between(r, 0.1, 0.16), x1 - x - 0.01);
          this.wallRect(x, x + w, y, y + ph, z, shade(color, lit * between(r, 0.88, 1.08)));
          x += w + 0.012;
        }
        x += 0.01;
      }
    }
  }
}

export type Prop = { zSort: number; corners: V3[]; paint: (p: Painter) => void };

const corners = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): V3[] => [
  [x0, y0, z0],
  [x1, y0, z0],
  [x0, y1, z0],
  [x1, y1, z0],
  [x0, y0, z1],
  [x1, y0, z1],
  [x0, y1, z1],
  [x1, y1, z1],
];

function boxProp(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
  colors: [string, string, string],
  extra?: (p: Painter) => void,
): Prop {
  return {
    zSort: (z0 + z1) / 2,
    corners: corners(x0, x1, z0, z1, y0, y1),
    paint: (p) => {
      p.box(x0, x1, z0, z1, y0, y1, colors[0], colors[1], colors[2]);
      extra?.(p);
    },
  };
}

const STEEL: [string, string, string] = ["#5c6166", "#3f4347", "#2f3236"];

/** A long shelving run, cut into short segments so people depth-sort against it correctly. */
function shelfRun(x0: number, x1: number, z0: number, z1: number, h: number, seed: string, camX: number): Prop[] {
  const props: Prop[] = [];
  const seg = 1.3;
  for (let z = z0; z < z1 - 0.01; z += seg) {
    const za = z;
    const zb = Math.min(z + seg, z1);
    const isFirst = za === z0;
    const r = mulberry32(hash(`${seed}:${za}`));
    props.push(
      boxProp(x0, x1, za, zb, 0, h, STEEL, (p) => {
        const plane = camX < x0 ? x0 : camX > x1 ? x1 : null;
        if (plane !== null) p.shelfSide(plane, za, zb, h, 5, r);
        if (isFirst) p.shelfFront(x0, x1, za, h, 5, r);
      }),
    );
  }
  return props;
}

const ENTRANCE_G: SceneGeom = { f: 470, camH: 2.9, hy: 92, camX: 0.15 };
const FLOOR_G: SceneGeom = { f: 500, camH: 3.3, hy: 74, camX: 0.35 };
const CHECKOUT_G: SceneGeom = { f: 480, camH: 3.0, hy: 86, camX: 0.25 };
const CAFE_G: SceneGeom = { f: 470, camH: 2.8, hy: 96, camX: -0.2 };
const STOCK_G: SceneGeom = { f: 480, camH: 3.4, hy: 62, camX: 0.3 };
const DOCK_G: SceneGeom = { f: 470, camH: 4.6, hy: 70, camX: -0.5 };

/** People fully behind shelving can't be detected, so they get no box and aren't counted in view. */
export function isOccluded(id: SceneId, x: number, z: number) {
  if (id !== "floor" || Math.abs(x) <= 2.7 || z >= 16.2) return false;
  const edge = x > 0 ? 2.7 : -2.7;
  return Math.abs(x - FLOOR_G.camX) / z < Math.abs(edge - FLOOR_G.camX) / 4.2;
}

export const LANES = [-0.95, 1.4];
export const LANE_HEAD_Z = 8.3;
export const LANE_GAP = 0.78;
export const CAFE_TABLES: [number, number][] = [
  [-3.6, 6.2],
  [-1.2, 6.2],
  [1.2, 6.2],
  [3.6, 6.2],
  [-3.6, 9.2],
  [-1.2, 9.2],
  [1.2, 9.2],
  [3.6, 9.2],
];

export type SceneDef = {
  id: SceneId;
  label: string;
  g: SceneGeom;
  paint: (p: Painter) => void;
  props: () => Prop[];
};

const entrance: SceneDef = {
  id: "entrance",
  label: "Entrance",
  g: ENTRANCE_G,
  paint: (p) => {
    p.room({
      x0: -7,
      x1: 7,
      zBack: 11,
      h: 3.7,
      floorNear: "#4e5253",
      floorFar: "#6a6e6e",
      wallNear: "#4c5052",
      wallFar: "#6a6f70",
      ceilNear: "#26292b",
      ceilFar: "#3f4346",
      back: "#61666a",
    });
    p.tiles(-7, 7, 2, 11, 0.8, "rgba(255,255,255,0.028)", "rgba(0,0,0,0.13)");
    // Daylight through the glass frontage.
    p.wallRect(-2.6, 2.6, 0, 2.75, 11, p.vGrad(120, 240, "#eef5f6", "#c6d6da"));
    p.wallRect(-2.6, 2.6, 0, 0.5, 11, "#a7b4b6");
    [[-6.6, -3.2], [3.2, 6.6]].forEach(([a, b]) => {
      p.wallRect(a, b, 0.55, 2.6, 11, p.vGrad(120, 220, "#dbe6e8", "#b3c3c7"));
      for (let x = a + 1.1; x < b; x += 1.1) p.wallRect(x - 0.03, x + 0.03, 0.55, 2.6, 11, "#3a3e41");
      p.wallRect(a, b, 0.5, 0.57, 11, "#3a3e41");
    }); // prettier-ignore
    [-2.68, -0.05, 2.6].forEach((x) => p.wallRect(x, x + 0.08, 0, 2.8, 11, "#2c2f32"));
    p.wallRect(-2.68, 2.68, 2.75, 2.85, 11, "#2c2f32");
    p.wallRect(-1.5, 1.5, 3.0, 3.35, 10.95, "#2d3236");
    p.wallRect(-1.42, 1.42, 3.05, 3.3, 10.94, "#c7cdc9");
    p.floorRect(-3, 3, 8.5, 10.98, "#2b2e31");
    p.glow(0, 9.8, 6, "#cfe2e8", 0.55);
    p.glow(0, 7.2, 4.5, "#bcd2d8", 0.25);
    [[-3.6, 8], [3.6, 8], [-3.6, 5], [3.6, 5]].forEach(([x, z]) => {
      p.ceilingLight(x, z, 0.6, 1.5, 3.68);
      p.glow(x, z, 3.2, "#e6ecec", 0.14);
    }); // prettier-ignore
  },
  props: () => {
    const r = mulberry32(hash("entrance"));
    const display = (x0: number, x1: number, z0: number, z1: number) => [
      boxProp(x0, x1, z0, z1, 0, 0.75, ["#a09c90", "#6f6b62", "#54514a"], (p) => {
        p.shelfFront(x0, x1, z0, 0.75, 2, r);
      }),
    ];
    return [
      ...display(-6.2, -4.3, 6.2, 7.4),
      ...display(-6.2, -4.3, 8.0, 9.2),
      ...display(4.3, 6.2, 6.8, 8.0),
      boxProp(-4.95, -4.45, 4.6, 5.1, 0, 3.7, ["#6b6f71", "#5a5e60", "#4a4e50"]),
      boxProp(4.75, 5.25, 4.6, 5.1, 0, 3.7, ["#6b6f71", "#5a5e60", "#4a4e50"]),
    ];
  },
};

const floor: SceneDef = {
  id: "floor",
  label: "Sales floor",
  g: FLOOR_G,
  paint: (p) => {
    p.room({
      x0: -7.8,
      x1: 7.8,
      zBack: 18.5,
      h: 4.1,
      floorNear: "#55595a",
      floorFar: "#7a7e7d",
      wallNear: "#454a4c",
      wallFar: "#6d7273",
      ceilNear: "#222528",
      ceilFar: "#3c4043",
      back: "#6f7473",
    });
    p.tiles(-7.8, 7.8, 2, 18.5, 1, "rgba(255,255,255,0.025)", "rgba(0,0,0,0.11)");
    p.wallRect(-7.8, 7.8, 2.6, 3.2, 18.45, "#4c6a70");
    p.wallRect(-7.8, 7.8, 2.56, 2.6, 18.44, "#2d3336");
    for (let z = 4; z <= 17; z += 3.2) {
      [-3.9, 0, 3.9].forEach((x) => {
        p.ceilingLight(x, z, 0.5, 1.8, 4.08);
        p.glow(x, z, 2.8, "#eef1ee", x === 0 ? 0.22 : 0.1);
      });
    }
  },
  props: () => {
    const camX = FLOOR_G.camX;
    return [
      ...shelfRun(-2.7, -1.7, 4.2, 16, 1.95, "f1", camX),
      ...shelfRun(1.7, 2.7, 4.2, 16, 1.95, "f2", camX),
      ...shelfRun(-6.4, -5.4, 4.2, 16, 1.95, "f3", camX),
      ...shelfRun(5.4, 6.4, 4.2, 16, 1.95, "f4", camX),
      boxProp(-0.75, 0.75, 9.2, 9.26, 2.55, 2.85, ["#ccd0ca", "#d6d9d2", "#8f938d"]),
      boxProp(3.1, 4.7, 9.2, 9.26, 2.55, 2.85, ["#ccd0ca", "#c8ccc5", "#8f938d"]),
      boxProp(-4.7, -3.1, 9.2, 9.26, 2.55, 2.85, ["#ccd0ca", "#c8ccc5", "#8f938d"]),
    ];
  },
};

const checkout: SceneDef = {
  id: "checkout",
  label: "Checkout",
  g: CHECKOUT_G,
  paint: (p) => {
    p.room({
      x0: -8,
      x1: 8,
      zBack: 13,
      h: 3.8,
      floorNear: "#57585a",
      floorFar: "#777a7a",
      wallNear: "#484b4e",
      wallFar: "#696d6f",
      ceilNear: "#24272a",
      ceilFar: "#3f4346",
      back: "#5f6467",
    });
    p.tiles(-8, 8, 2, 13, 0.8, "rgba(255,255,255,0.028)", "rgba(0,0,0,0.12)");
    for (let x = -7.2; x < 7; x += 2.4) {
      p.wallRect(x, x + 2.1, 0.5, 2.9, 13, p.vGrad(90, 230, "#dfe9ea", "#b7c6c9"));
    }
    LANES.forEach((x) => {
      p.floorRect(x - 0.52, x + 0.52, 3, LANE_HEAD_Z + 0.5, "rgba(0,0,0,0.13)");
    });
    p.glow(0, 11.5, 7, "#d6e4e6", 0.3);
    [[-3.4, 5], [0.4, 5], [4, 5], [-3.4, 9], [0.4, 9], [4, 9]].forEach(([x, z]) => {
      p.ceilingLight(x, z, 0.5, 1.6, 3.78);
      p.glow(x, z, 3, "#eef0ec", 0.13);
    }); // prettier-ignore
  },
  props: () => {
    const counter = (x0: number, x1: number, poleX: number, label: string): Prop[] => [
      boxProp(x0, x1, 6.1, 7.2, 0, 0.92, ["#2b2d30", "#54585a", "#43474a"]),
      boxProp(x0, x1, 7.2, 8.3, 0, 0.92, ["#2b2d30", "#54585a", "#43474a"]),
      boxProp(x0, x1, 8.3, 9.3, 0, 0.92, ["#6e7375", "#54585a", "#43474a"], (p) => {
        p.box(x0 + 0.12, x0 + 0.5, 8.5, 8.75, 0.92, 1.28, "#1c1e20", "#2e3b42", "#17191b");
      }),
      boxProp(poleX, poleX + 0.09, 6.1, 6.19, 0.92, 2.25, ["#30343a", "#30343a", "#272a2e"], (p) => {
        p.wallRect(poleX - 0.14, poleX + 0.23, 2.25, 2.55, 6.1, label);
      }),
    ];
    const r = mulberry32(hash("checkout"));
    return [
      ...counter(-2.35, -1.6, -1.98, "#9fd9c4"),
      ...counter(2.0, 2.75, 2.37, "#9fd9c4"),
      ...counter(5.2, 5.95, 5.57, "#5c4a4a"),
      boxProp(-6.6, -4.8, 6.6, 7.6, 0, 1.55, STEEL, (p) => p.shelfFront(-6.6, -4.8, 6.6, 1.55, 4, r)),
      boxProp(-6.6, -4.8, 8.8, 9.8, 0, 1.55, STEEL, (p) => p.shelfFront(-6.6, -4.8, 8.8, 1.55, 4, r)),
    ];
  },
};

const cafe: SceneDef = {
  id: "cafe",
  label: "Café",
  g: CAFE_G,
  paint: (p) => {
    p.room({
      x0: -7,
      x1: 7.5,
      zBack: 12,
      h: 3.4,
      floorNear: "#594a3d",
      floorFar: "#806b58",
      wallNear: "#4b4640",
      wallFar: "#6f675c",
      ceilNear: "#2a2723",
      ceilFar: "#403b35",
      back: "#6c655b",
    });
    const { c } = p;
    c.strokeStyle = "rgba(25,15,8,0.2)";
    c.lineWidth = 1;
    c.beginPath();
    for (let x = -7; x <= 7.5; x += 0.42) {
      const [ax, ay] = p.pt(x, 0, 2);
      const [bx, by] = p.pt(x, 0, 12);
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
    }
    c.stroke();
    for (let x = -6.4; x < 4.6; x += 2.2) {
      p.wallRect(x, x + 1.9, 0.75, 2.75, 12, p.vGrad(110, 220, "#e3e8dd", "#b5bfae"));
    }
    p.glow(-1, 10.5, 7, "#e7e2c9", 0.32);
    [[-3.6, 4.8], [0, 4.8], [3.6, 4.8], [-3.6, 8.2], [0, 8.2], [3.6, 8.2]].forEach(([x, z]) => {
      const [sx, sy] = p.pt(x, 2.5, z);
      const rr = 18 * (6 / z);
      c.fillStyle = "#1f1d1a";
      c.fillRect(sx - 0.6, 0, 1.2, sy);
      c.fillStyle = "#f2e6c4";
      c.beginPath();
      c.arc(sx, sy, rr * 0.34, 0, Math.PI * 2);
      c.fill();
      p.glow(x, z, 2.2, "#f0dcae", 0.2);
    }); // prettier-ignore
  },
  props: () => {
    const tables = CAFE_TABLES.map(([x, z]) =>
      boxProp(x - 0.5, x + 0.5, z - 0.38, z + 0.38, 0.68, 0.74, ["#8f7a62", "#5c4c3c", "#4b3e31"], (p) => {
        p.box(x - 0.04, x + 0.04, z - 0.04, z + 0.04, 0, 0.68, "#2c2823", "#2c2823", "#24211d");
      }),
    );
    const r = mulberry32(hash("cafe"));
    return [
      ...tables,
      boxProp(5.3, 7.2, 8.4, 11.6, 0, 1.08, ["#8d7d68", "#4e4338", "#3e352c"], (p) => {
        p.box(5.5, 7.0, 8.7, 9.3, 1.08, 1.55, "#b2b5ac", "#43494a", "#34393a");
        p.shelfFront(5.4, 7.1, 8.4, 1.0, 2, r);
      }),
    ];
  },
};

const stockroom: SceneDef = {
  id: "stockroom",
  label: "Stockroom",
  g: STOCK_G,
  paint: (p) => {
    p.room({
      x0: -6.6,
      x1: 6.6,
      zBack: 13.5,
      h: 4.6,
      floorNear: "#3e3f3e",
      floorFar: "#5a5b58",
      wallNear: "#33363a",
      wallFar: "#4c4f50",
      ceilNear: "#1d1f21",
      ceilFar: "#2e3032",
      back: "#4d5050",
    });
    p.wallRect(0.6, 2.4, 0, 2.5, 13.45, "#2f3336");
    p.wallRect(0.7, 2.3, 0.06, 2.42, 13.44, "#585e60");
    p.wallRect(1.42, 1.48, 0.06, 2.42, 13.43, "#2f3336");
    p.floorRect(-1.2, -1.1, 3, 13.4, "#a88f3a");
    p.floorRect(1.15, 1.25, 3, 13.4, "#a88f3a");
    [[0, 5], [0, 9.5]].forEach(([x, z]) => {
      p.ceilingLight(x, z, 0.4, 1.6, 4.58);
      p.glow(x, z, 3.6, "#dfe5d9", 0.2);
    }); // prettier-ignore
  },
  props: () => {
    const r = mulberry32(hash("stockroom-racks"));
    const rack = (x0: number, x1: number, plane: number): Prop[] => {
      const list: Prop[] = [];
      for (let z = 4; z < 13; z += 1.5) {
        const za = z;
        const zb = z + 1.5;
        list.push(
          boxProp(x0, x1, za, zb, 0, 3.0, ["#373a3d", "#1f2428", "#1a1d20"], (p) => {
            [0.1, 1.05, 2.0].forEach((y) => {
              p.quad([[plane, y, za], [plane, y, zb], [plane, y + 0.08, zb], [plane, y + 0.08, za]], "#7a5f33"); // prettier-ignore
              let cur = za + 0.05;
              while (cur < zb - 0.2) {
                const w = between(r, 0.32, 0.62);
                const end = Math.min(cur + w, zb - 0.04);
                const top = y + 0.08 + between(r, 0.4, 0.82);
                p.quad([[plane, y + 0.08, cur], [plane, y + 0.08, end], [plane, top, end], [plane, top, cur]], shade("#a07f58", between(r, 0.62, 1.02))); // prettier-ignore
                cur = end + 0.03;
              }
            });
            p.quad([[plane, 0, za], [plane, 0, za + 0.07], [plane, 3, za + 0.07], [plane, 3, za]], "#2d4c66"); // prettier-ignore
          }),
        );
      }
      return list;
    };
    return [
      ...rack(-6.3, -5.2, -5.2),
      ...rack(5.2, 6.3, 5.2),
      boxProp(-3.6, -2.4, 6.2, 7.2, 0, 1.1, ["#a98b63", "#7d6545", "#65503a"]),
      boxProp(2.6, 3.8, 9.2, 10.2, 0, 1.45, ["#a98b63", "#7d6545", "#65503a"]),
    ];
  },
};

const dock: SceneDef = {
  id: "dock",
  label: "Loading dock",
  g: DOCK_G,
  paint: (p) => {
    const { c } = p;
    c.fillStyle = p.vGrad(0, 110, "#b9c6cb", "#d6dadb");
    c.fillRect(0, 0, VW, 200);
    const [, y0] = p.pt(0, 0, 15);
    c.fillStyle = p.vGrad(y0, VH, "#65686a", "#47494b");
    c.fillRect(0, y0, VW, VH - y0);
    p.wallRect(-22, 22, 0, 6.2, 15, "#7a7f80");
    [-9.5, -3.5, 2.5, 8.5].forEach((x) => {
      p.wallRect(x, x + 3.4, 1.1, 4.2, 14.95, "#a6abaa");
      for (let y = 1.4; y < 4.2; y += 0.42) p.wallRect(x, x + 3.4, y, y + 0.03, 14.94, "#898e8e");
      p.wallRect(x - 0.2, x + 3.6, 0.9, 1.15, 14.93, "#2a2c2e");
    });
    for (let x = -12; x < 14; x += 4) p.floorRect(x, x + 0.14, 3.5, 14.9, "#c7ae54");
  },
  props: () => [
    boxProp(-7.8, -5.2, 7.6, 14.6, 1.05, 4.05, ["#aeb2b1", "#c2c5c3", "#8e9291"]),
    boxProp(-7.6, -5.4, 6.2, 7.6, 0.6, 2.9, ["#6f7f8d", "#7b8b98", "#566470"]),
    boxProp(4.5, 5.7, 6.0, 7.0, 0, 1.2, ["#a98b63", "#7d6545", "#65503a"]),
    boxProp(5.8, 7.0, 7.0, 8.0, 0, 0.9, ["#a98b63", "#7d6545", "#65503a"]),
  ],
};

export const SCENES: Record<SceneId, SceneDef> = { entrance, floor, checkout, cafe, stockroom, dock };
