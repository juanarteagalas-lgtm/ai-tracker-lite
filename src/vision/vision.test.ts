import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { areaAnchor, LineCounter, lineAnchor, pointInPolygon } from "./counting.ts";
import { iou, Tracker, type Detection, type TrackerResult } from "./tracker.ts";

const FPS = 15;
const person = (x: number, y = 0.3, score = 0.8, w = 0.12, h = 0.5): Detection => ({ x, y, w, h, score });

/** Feeds a run of frames, where `frame(i)` gives that frame's detections. */
function run(tracker: Tracker, frames: number, frame: (i: number) => Detection[], start = 0) {
  const results: TrackerResult[] = [];
  for (let i = 0; i < frames; i++) results.push(tracker.update(frame(i), start + i / FPS));
  return results;
}

describe("Tracker", () => {
  it("doesn't count someone until they've been seen a few times", () => {
    const tracker = new Tracker();
    const [first, second, third] = run(tracker, 3, () => [person(0.4)]);
    assert.equal(first.active.length, 0);
    assert.equal(second.active.length, 0);
    assert.equal(third.active.length, 1);
    assert.equal(third.started.length, 1);
  });

  it("ignores a one-frame false positive", () => {
    const tracker = new Tracker();
    const results = run(tracker, 30, (i) => (i === 5 ? [person(0.7)] : []));
    assert.ok(results.every((r) => r.active.length === 0 && r.started.length === 0));
  });

  it("keeps one identity for someone walking across the frame", () => {
    const tracker = new Tracker();
    const results = run(tracker, 45, (i) => [person(0.05 + i * 0.015)]);
    const ids = new Set(results.flatMap((r) => r.active.map((t) => t.id)));
    assert.equal(ids.size, 1);
  });

  it("keeps up with someone moving fast enough to have no overlap between frames", () => {
    const tracker = new Tracker();
    const results = run(tracker, 12, (i) => [person(0.02 + i * 0.07, 0.3, 0.8, 0.06, 0.3)]);
    const ids = new Set(results.flatMap((r) => r.active.map((t) => t.id)));
    assert.equal(ids.size, 1);
  });

  it("keeps the same identity through a brief occlusion", () => {
    const tracker = new Tracker();
    const results = run(tracker, 45, (i) => (i >= 15 && i < 25 ? [] : [person(0.1 + i * 0.012)]));
    const ids = new Set(results.flatMap((r) => r.active.map((t) => t.id)));
    assert.equal(ids.size, 1);
    assert.ok(results.every((r) => r.ended.length === 0));
  });

  it("ends a track once someone has really gone", () => {
    const tracker = new Tracker();
    const results = run(tracker, 60, (i) => (i < 20 ? [person(0.1 + i * 0.03)] : []));
    assert.equal(results.flatMap((r) => r.ended).length, 1);
    assert.equal(results[results.length - 1].active.length, 0);
  });

  it("holds the count steady when detection flickers", () => {
    const tracker = new Tracker();
    const results = run(tracker, 60, (i) => (i % 5 === 0 ? [] : [person(0.4)]));
    assert.ok(results.slice(5).every((r) => r.active.length === 1));
  });

  it("lets weak detections extend an established track", () => {
    const tracker = new Tracker();
    run(tracker, 10, () => [person(0.4)]);
    const later = run(tracker, 40, () => [person(0.4, 0.3, 0.25)], 10 / FPS);
    assert.ok(later.every((r) => r.active.length === 1 && r.ended.length === 0));
  });

  it("counts someone hard to see, but only once they've persisted", () => {
    const tracker = new Tracker();
    const results = run(tracker, 30, () => [person(0.4, 0.3, 0.35)]);
    assert.equal(results[4].active.length, 0, "not after a few weak sightings");
    assert.equal(results[29].active.length, 1, "yes after a sustained run of them");
  });

  it("doesn't count someone twice when the detector loses them while they stand still", () => {
    const tracker = new Tracker();
    const results = run(tracker, 300, (i) => (i < 30 || i > 180 ? [person(0.4)] : []));
    const ids = new Set(results.flatMap((r) => r.active.map((t) => t.id)));
    assert.equal(ids.size, 1);
    assert.equal(results.flatMap((r) => r.started).length, 1);
    assert.equal(results.flatMap((r) => r.ended).length, 0);
  });

  it("treats someone in the same spot as new if the last person walked away", () => {
    const tracker = new Tracker();
    // The first person walks off and is lost mid-stride. The next arrives where they were last seen.
    const results = run(tracker, 200, (i) => (i < 30 ? [person(0.1 + i * 0.012)] : i > 80 ? [person(0.1 + 29 * 0.012)] : []));
    assert.equal(results.flatMap((r) => r.started).length, 2);
  });

  it("treats a stationary person as gone once the revive window passes", () => {
    const tracker = new Tracker({ reviveWindow: 2 });
    const results = run(tracker, 200, (i) => (i < 20 ? [person(0.4)] : []));
    assert.equal(results.flatMap((r) => r.ended).length, 1);
  });

  it("ignores weak detections that flicker", () => {
    const tracker = new Tracker();
    const results = run(tracker, 90, (i) => (i % 15 < 2 ? [person(0.4, 0.3, 0.35)] : []));
    assert.ok(results.every((r) => r.active.length === 0));
  });

  it("never starts a track from the weakest detections", () => {
    const tracker = new Tracker();
    assert.ok(run(tracker, 60, () => [person(0.4, 0.3, 0.22)]).every((r) => r.active.length === 0));
  });

  it("confirms a weak track quickly once a confident sighting backs it up", () => {
    const tracker = new Tracker();
    const results = run(tracker, 6, (i) => [person(0.4, 0.3, i === 2 ? 0.8 : 0.35)]);
    assert.equal(results[5].active.length, 1);
  });

  it("keeps two people apart as they pass each other", () => {
    const tracker = new Tracker();
    const results = run(tracker, 50, (i) => [person(0.1 + i * 0.012, 0.3), person(0.7 - i * 0.012, 0.42)]);
    const last = results[results.length - 1].active;
    assert.equal(last.length, 2);
    const ids = new Set(results.flatMap((r) => r.active.map((t) => t.id)));
    assert.equal(ids.size, 2);
    const walkingRight = last.reduce((a, b) => (a.vx > b.vx ? a : b));
    assert.ok(walkingRight.vx > 0, "the one who started on the left is still heading right");
  });

  it("gives back anyone still in view on reset", () => {
    const tracker = new Tracker();
    run(tracker, 5, () => [person(0.4)]);
    assert.equal(tracker.reset().length, 1);
    assert.equal(tracker.reset().length, 0);

    const lost = new Tracker();
    run(lost, 40, (i) => (i < 5 ? [person(0.4)] : []));
    assert.equal(lost.reset().length, 1, "including someone parked, waiting to reappear");
  });
});

describe("iou", () => {
  it("is 1 for identical boxes and 0 for separate ones", () => {
    assert.equal(iou(person(0.1), person(0.1)), 1);
    assert.equal(iou(person(0.1), person(0.8)), 0);
  });
});

describe("LineCounter", () => {
  const a = { x: 0.5, y: 0 };
  const b = { x: 0.5, y: 1 };
  const walk = (counter: LineCounter, xs: number[], y = 0.5, id = 1, fps = FPS) => xs.map((x, i) => counter.update(id, { x, y }, a, b, i / fps));
  const count = (results: number[], value: number) => results.filter((r) => r === value).length;

  it("counts one crossing, in the right direction", () => {
    const counter = new LineCounter();
    const results = walk(counter, Array.from({ length: 30 }, (_, i) => 0.3 + i * 0.015));
    assert.equal(results.filter((r) => r !== 0).length, 1);
  });

  it("gives opposite signs for opposite directions", () => {
    const forward = walk(new LineCounter(), [0.3, 0.4, 0.45, 0.55, 0.6, 0.7]);
    const backward = walk(new LineCounter(), [0.7, 0.6, 0.55, 0.45, 0.4, 0.3]);
    const dirForward = forward.find((r) => r !== 0);
    const dirBackward = backward.find((r) => r !== 0);
    assert.ok(dirForward && dirBackward);
    assert.equal(dirForward, -dirBackward);
  });

  it("doesn't count someone swaying on the line", () => {
    const xs = Array.from({ length: 200 }, (_, i) => 0.5 + Math.sin(i / 3) * 0.006);
    assert.equal(count(walk(new LineCounter(), [0.3, 0.35, 0.4, ...xs]), 0), 203);
  });

  it("doesn't count large fast jitter across the line twice", () => {
    const xs = [0.3, 0.3, 0.45, 0.55, 0.45, 0.55, 0.45, 0.55, 0.55, 0.55];
    assert.equal(walk(new LineCounter(), xs).filter((r) => r !== 0).length, 1);
  });

  it("counts a real change of mind as both directions", () => {
    const out = Array.from({ length: 20 }, (_, i) => 0.3 + i * 0.03);
    const back = Array.from({ length: 20 }, (_, i) => 0.9 - i * 0.03);
    const results = walk(new LineCounter(), [...out, ...back]);
    assert.equal(results.filter((r) => r !== 0).length, 2);
  });

  it("doesn't count someone who first appears on the far side", () => {
    const results = walk(new LineCounter(), [0.7, 0.72, 0.75, 0.8]);
    assert.ok(results.every((r) => r === 0));
  });

  it("doesn't count someone walking around the end of the line", () => {
    const counter = new LineCounter();
    const shortA = { x: 0.5, y: 0.1 };
    const shortB = { x: 0.5, y: 0.4 };
    const xs = Array.from({ length: 30 }, (_, i) => 0.3 + i * 0.015);
    const results = xs.map((x, i) => counter.update(1, { x, y: 0.8 }, shortA, shortB, i / FPS));
    assert.ok(results.every((r) => r === 0));
  });

  it("tracks people independently", () => {
    const counter = new LineCounter();
    const xs = [0.3, 0.4, 0.6, 0.7];
    const one = xs.map((x, i) => counter.update(1, { x, y: 0.5 }, a, b, i / FPS));
    const two = xs.map((x, i) => counter.update(2, { x, y: 0.6 }, a, b, i / FPS));
    assert.equal(one.filter((r) => r !== 0).length + two.filter((r) => r !== 0).length, 2);
  });
});

describe("anchors and areas", () => {
  it("uses the feet for someone fully in frame, and the body for someone cut off", () => {
    assert.equal(areaAnchor({ x: 0.1, y: 0.2, w: 0.2, h: 0.5 }).y, 0.7);
    assert.equal(areaAnchor({ x: 0.1, y: 0.5, w: 0.2, h: 0.5 }).y, 0.75);
  });

  it("keeps the line anchor inside the frame when someone is cut off at the bottom", () => {
    assert.ok(lineAnchor({ x: 0.1, y: 0.4, w: 0.2, h: 0.6 }).y < 1);
  });

  it("finds points inside a polygon", () => {
    const square = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }]; // prettier-ignore
    assert.ok(pointInPolygon({ x: 0.5, y: 0.5 }, square));
    assert.ok(!pointInPolygon({ x: 0.9, y: 0.5 }, square));
  });
});
