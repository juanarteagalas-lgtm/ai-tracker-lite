export const HEAT_COLS = 64;
export const HEAT_ROWS = 36;

/**
 * Where people spend time in a camera's view: a coarse grid over the picture, in the same
 * 0–1 coordinates as zones. Each sample adds to the cells around where each person stands,
 * so the grid ends up holding person-seconds per spot.
 */
export class HeatGrid {
  cells = new Float32Array(HEAT_COLS * HEAT_ROWS);
  /** Seconds of watching behind the grid, so a view can say how much it's based on. */
  seconds = 0;

  /** Adds one person standing at (x, y) for `weight` seconds, spread over the four nearest cells. */
  add(x: number, y: number, weight = 1) {
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
    const fx = x * HEAT_COLS - 0.5;
    const fy = y * HEAT_ROWS - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const put = (cx: number, cy: number, w: number) => {
      if (cx < 0 || cy < 0 || cx >= HEAT_COLS || cy >= HEAT_ROWS) return;
      this.cells[cy * HEAT_COLS + cx] += w * weight;
    };
    put(x0, y0, (1 - tx) * (1 - ty));
    put(x0 + 1, y0, tx * (1 - ty));
    put(x0, y0 + 1, (1 - tx) * ty);
    put(x0 + 1, y0 + 1, tx * ty);
  }

  max() {
    let m = 0;
    for (const v of this.cells) if (v > m) m = v;
    return m;
  }

  /** The grid's busiest cell, as the 0–1 point at its center. */
  hottest() {
    let best = -1;
    let at = 0;
    this.cells.forEach((v, i) => {
      if (v > best) {
        best = v;
        at = i;
      }
    });
    return best > 0 ? { x: ((at % HEAT_COLS) + 0.5) / HEAT_COLS, y: (Math.floor(at / HEAT_COLS) + 0.5) / HEAT_ROWS } : null;
  }

  clear() {
    this.cells.fill(0);
    this.seconds = 0;
  }

  toJSON() {
    return { c: Array.from(this.cells, (v) => Math.round(v * 10) / 10), s: Math.round(this.seconds) };
  }

  load(data: { c?: number[]; s?: number } | undefined) {
    if (!data?.c || data.c.length !== this.cells.length) return;
    this.cells.set(data.c);
    this.seconds = data.s ?? 0;
  }
}

/** Blue through cyan and yellow to red, by how hot a cell is (0–1). */
function ramp(v: number): [number, number, number] {
  const stops: [number, [number, number, number]][] = [
    [0, [37, 99, 235]],
    [0.35, [34, 211, 238]],
    [0.65, [250, 204, 21]],
    [1, [239, 68, 68]],
  ];
  for (let i = 1; i < stops.length; i++) {
    const [p1, c1] = stops[i];
    const [p0, c0] = stops[i - 1];
    if (v <= p1) {
      const t = (v - p0) / (p1 - p0);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * t)) as [number, number, number];
    }
  }
  return stops[stops.length - 1][1];
}

/** Spreads each cell into its neighbours, so a heatmap reads as soft areas rather than dots. */
function blur(src: Float32Array, passes = 2) {
  let a = src.slice();
  const b = new Float32Array(a.length);
  const k = [1, 2, 1];
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < HEAT_ROWS; y++)
      for (let x = 0; x < HEAT_COLS; x++) {
        let v = 0;
        let w = 0;
        for (let d = -1; d <= 1; d++) {
          const xx = x + d;
          if (xx < 0 || xx >= HEAT_COLS) continue;
          v += a[y * HEAT_COLS + xx] * k[d + 1];
          w += k[d + 1];
        }
        b[y * HEAT_COLS + x] = v / w;
      }
    for (let y = 0; y < HEAT_ROWS; y++)
      for (let x = 0; x < HEAT_COLS; x++) {
        let v = 0;
        let w = 0;
        for (let d = -1; d <= 1; d++) {
          const yy = y + d;
          if (yy < 0 || yy >= HEAT_ROWS) continue;
          v += b[yy * HEAT_COLS + x] * k[d + 1];
          w += k[d + 1];
        }
        a[y * HEAT_COLS + x] = v / w;
      }
  }
  return a;
}

/** Paints the grid onto a small canvas, transparent where nobody went. Scale it up with smoothing to draw it. */
export function paintHeat(grid: HeatGrid, canvas: HTMLCanvasElement) {
  canvas.width = HEAT_COLS;
  canvas.height = HEAT_ROWS;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(HEAT_COLS, HEAT_ROWS);
  const cells = blur(grid.cells);
  // Scaled to the busiest few spots rather than the single busiest, so someone who never moves
  // (a cashier, say) doesn't wash out every path people walk.
  const sorted = Array.from(cells).filter((v) => v > 0).sort((x, y) => x - y);
  const top = sorted.length ? sorted[Math.floor(sorted.length * 0.97)] : 0;
  if (top > 0) {
    cells.forEach((raw, i) => {
      // A square root keeps quieter spots visible next to busy ones.
      const v = Math.min(1, Math.sqrt(raw / top));
      if (v < 0.06) return;
      const [r, g, b] = ramp(v);
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = g;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = Math.round(Math.min(1, v * 1.3) * 190);
    });
  }
  ctx.putImageData(img, 0, 0);
}
