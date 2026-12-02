import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HeatGrid, HEAT_COLS } from "./heat.ts";
import { QueueTimer } from "./queue.ts";

/** Runs a queue at two updates a second, where `inside(t)` lists who's in the zone at second t. */
function run(q: QueueTimer, seconds: number, inside: (t: number) => number[], start = 0) {
  for (let t = start; t <= start + seconds; t += 0.5) q.update(inside(t), t * 1000);
}

describe("QueueTimer", () => {
  it("ignores people who only walk through", () => {
    const q = new QueueTimer();
    run(q, 20, (t) => (t < 2 ? [1] : []));
    const s = q.stats(20_000);
    assert.equal(s.served, 0);
    assert.equal(s.avgWait, null);
    assert.equal(s.waiting, 0);
  });

  it("measures a finished wait and the longest wait now", () => {
    const q = new QueueTimer();
    // Person 1 waits from 0 to 30 s. Person 2 joins at 10 s and is still there.
    run(q, 40, (t) => [...(t <= 30 ? [1] : []), ...(t >= 10 ? [2] : [])]);
    const s = q.stats(40_000);
    assert.equal(s.served, 1);
    assert.equal(Math.round(s.avgWait!), 30);
    assert.equal(s.waiting, 1);
    assert.equal(Math.round(s.longestNow), 30);
  });

  it("rides out a short dropout", () => {
    const q = new QueueTimer();
    run(q, 20, (t) => (t >= 8 && t <= 9 ? [] : t <= 20 ? [1] : []));
    run(q, 10, () => [], 20.5);
    const s = q.stats(31_000);
    assert.equal(s.served, 1);
    assert.equal(Math.round(s.avgWait!), 20);
  });

  it("estimates the wait to join from how fast the queue moves", () => {
    const q = new QueueTimer();
    // One person leaves every 20 s, each after a 60 s wait, and three are always waiting.
    const inside = (t: number) => {
      const ids: number[] = [];
      for (let id = 0; id < 40; id++) if (t >= id * 20 && t < id * 20 + 60) ids.push(id);
      return ids;
    };
    run(q, 600, inside);
    const s = q.stats(600_000);
    assert.ok(s.served >= 20);
    assert.equal(Math.round(s.avgWait!), 60);
    assert.ok(Math.abs(s.expectedWait! - 60) < 8, `expected about 60 s, got ${s.expectedWait}`);
  });
});

describe("HeatGrid", () => {
  it("puts time where people stand and finds the hottest spot", () => {
    const g = new HeatGrid();
    for (let i = 0; i < 10; i++) g.add(0.25, 0.5);
    g.add(0.8, 0.2);
    const hot = g.hottest()!;
    assert.ok(Math.abs(hot.x - 0.25) < 1.5 / HEAT_COLS);
    assert.ok(Math.abs(g.cells.reduce((a, b) => a + b, 0) - 11) < 1e-4);
  });

  it("ignores points outside the picture and survives a save", () => {
    const g = new HeatGrid();
    g.add(-0.1, 0.5);
    g.add(0.5, 1.4);
    assert.equal(g.max(), 0);
    g.add(0.5, 0.5, 3);
    g.seconds = 12;
    const copy = new HeatGrid();
    copy.load(JSON.parse(JSON.stringify(g)));
    assert.equal(copy.seconds, 12);
    assert.ok(Math.abs(copy.max() - g.max()) < 0.1);
  });
});
