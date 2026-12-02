import assert from "node:assert/strict";
import { test } from "node:test";
import { colorDistance, hexToRgb, matchesUniform, rgbToHex, StaffVoter, torsoColor, type Rgb } from "./uniform.ts";
import { StaffLog } from "./log.ts";

const teal: Rgb = [45, 106, 94];
const uniform = { color: "#2d6a5e", tolerance: 0.2 };

test("hex round trip", () => {
  assert.equal(rgbToHex(hexToRgb("#2d6a5e")), "#2d6a5e");
});

test("the uniform matches under different lighting, other shirts don't", () => {
  assert.ok(matchesUniform(teal, uniform));
  assert.ok(matchesUniform([30, 72, 64], uniform), "same shirt in shade");
  assert.ok(matchesUniform([70, 150, 132], uniform), "same shirt in bright light");
  assert.ok(!matchesUniform([170, 60, 60], uniform), "red shirt");
  assert.ok(!matchesUniform([60, 80, 160], uniform), "blue shirt");
  assert.ok(!matchesUniform([235, 235, 230], uniform), "white shirt");
});

test("gray uniforms are told apart by brightness", () => {
  const black = { color: "#1a1a1a", tolerance: 0.2 };
  assert.ok(matchesUniform([35, 35, 38], black));
  assert.ok(!matchesUniform([230, 230, 230], black));
  assert.ok(colorDistance([20, 20, 20], [200, 40, 40]) > 0.3, "black vs red");
});

test("torso color ignores the head and legs", () => {
  const w = 40;
  const h = 80;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const c: Rgb = y < 18 ? [220, 180, 150] : y < 42 ? teal : [30, 30, 60];
      rgba.set([...c, 255], i);
    }
  }
  const got = torsoColor(rgba, w, h, { x: 0, y: 0, w: 1, h: 1 });
  assert.deepEqual(got, teal);
});

test("one odd frame doesn't flip someone to staff", () => {
  const v = new StaffVoter();
  for (let i = 0; i < 8; i++) v.vote(1, false);
  v.vote(1, true);
  assert.equal(v.isStaff(1), false);
  for (let i = 0; i < 6; i++) v.vote(2, true);
  v.vote(2, false);
  assert.equal(v.isStaff(2), true);
  assert.equal(v.isStaff(3), false, "unknown people are customers");
});

test("staffing log: averages, busy share and ratios", () => {
  const log = new StaffLog();
  // Slot 40: watched 900 s with 3 staff, 2 of them with customers.
  log.record(40, 900, { staff: 3, busyStaff: 2, unattended: false });
  // Slot 41: 2 staff, a queue left alone for 2 minutes.
  for (let i = 0; i < 900; i++) log.record(41, 1, { staff: 2, busyStaff: 2, unattended: i < 120 });
  assert.equal(log.staffAt(40), 3);
  assert.equal(log.staffAt(41), 2);
  assert.equal(log.staffAt(39), null);
  assert.ok(Math.abs(log.busyShare! - (1800 + 1800) / (2700 + 1800)) < 1e-9);
  const occ = new Array(96).fill(0);
  occ[40] = 60;
  occ[41] = 90;
  const r = log.ratios(occ, 41);
  assert.equal(r[40], 20);
  assert.equal(r[41], 45);
  const gaps = log.gaps(occ, 41, 30);
  assert.ok(gaps.some((g) => g.kind === "understaffed" && g.from === 41));
  assert.ok(gaps.some((g) => g.kind === "unattended" && g.from === 41 && g.worst === 120));
});
