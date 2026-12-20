// Unit tests for src/content/scroll-logic.js. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/content/scroll-logic.js';

const { FacePresence, GazeSmoother, scrollStep, SMOOTHING, ZONES } = globalThis.EyeScrollLogic;

// Feed samples every `dt` ms from t0 for `ms` ms; returns the last state.
function feed(p, hasFace, t0, ms, dt = 33) {
  let paused = p.paused;
  for (let t = t0; t <= t0 + ms; t += dt) paused = p.update(hasFace, t);
  return paused;
}

test('starts unpaused and stays unpaused with a face', () => {
  const p = new FacePresence({ pauseAfterMs: 500, resumeAfterMs: 300 });
  assert.equal(feed(p, true, 0, 2000), false);
});

test('a short dropout does not pause', () => {
  const p = new FacePresence({ pauseAfterMs: 500, resumeAfterMs: 300 });
  feed(p, true, 0, 1000);
  assert.equal(feed(p, false, 1033, 400), false);
  assert.equal(p.update(true, 1500), false);
});

test('pauses after the face is gone long enough', () => {
  const p = new FacePresence({ pauseAfterMs: 500, resumeAfterMs: 300 });
  feed(p, true, 0, 1000);
  assert.equal(p.update(false, 1100), false);
  assert.equal(p.update(false, 1599), false);
  assert.equal(p.update(false, 1600), true);
});

test('resumes only after the face has been back for a while', () => {
  const p = new FacePresence({ pauseAfterMs: 500, resumeAfterMs: 300 });
  p.update(false, 0);
  assert.equal(p.update(false, 600), true);
  assert.equal(p.update(true, 700), true);
  assert.equal(p.update(true, 999), true);
  assert.equal(p.update(true, 1000), false);
});

test('a stray detection while away does not resume', () => {
  const p = new FacePresence({ pauseAfterMs: 500, resumeAfterMs: 300 });
  p.update(false, 0);
  p.update(false, 600);
  assert.equal(p.update(true, 700), true);
  assert.equal(p.update(false, 733), true);
  // the face-present clock restarts after the dropout
  assert.equal(p.update(true, 800), true);
  assert.equal(p.update(true, 1050), true);
  assert.equal(p.update(true, 1100), false);
});

test('reset clears the pause', () => {
  const p = new FacePresence();
  p.update(false, 0);
  p.update(false, 10_000);
  assert.equal(p.paused, true);
  p.reset();
  assert.equal(p.paused, false);
});

// ---- smoothing ------------------------------------------------------------

test('smoother starts at the first sample', () => {
  const s = new GazeSmoother();
  assert.equal(s.update(0.8), 0.8);
});

test('smoother ignores moves inside the dead band', () => {
  const s = new GazeSmoother({ alpha: 0.5, deadBand: 0.03 });
  s.update(0.5);
  for (const y of [0.52, 0.48, 0.529, 0.471]) assert.equal(s.update(y), 0.5);
});

test('smoother follows larger moves exponentially', () => {
  const s = new GazeSmoother({ alpha: 0.5, deadBand: 0.03 });
  s.update(0.5);
  assert.equal(s.update(0.9), 0.7);
  assert.ok(Math.abs(s.update(0.9) - 0.8) < 1e-12);
  // converges to within the dead band of the target
  for (let i = 0; i < 20; i++) s.update(0.9);
  assert.ok(0.9 - s.value < 0.03);
});

test('smoother reset forgets the old position', () => {
  const s = new GazeSmoother();
  s.update(0.1);
  s.reset();
  assert.equal(s.update(0.9), 0.9);
});

test('scrollStep: no scroll in the middle zone', () => {
  for (const y of [ZONES.up, 0.5, ZONES.down]) assert.equal(scrollStep(y, 75), 0);
});

test('scrollStep ramps up past the zone edges', () => {
  const r = SMOOTHING.ramp;
  assert.equal(scrollStep(ZONES.down + r / 2, 100), 50);
  assert.equal(scrollStep(ZONES.down + r, 100), 100);
  assert.equal(scrollStep(1, 100), 100);
  assert.equal(scrollStep(ZONES.up - r / 2, 100), -50);
  assert.equal(scrollStep(0, 100), -100);
});

test('scrollStep drops tiny steps right at the edge', () => {
  assert.equal(scrollStep(ZONES.down + 0.001, 75), 0);
  assert.equal(scrollStep(ZONES.up - 0.001, 75), 0);
});

test('jitter around a zone edge barely scrolls once smoothed', () => {
  // gaze wobbles +-0.02 around the bottom edge for 3 s at 30 fps
  const s = new GazeSmoother();
  let raw = 0, smooth = 0;
  for (let i = 0; i < 90; i++) {
    const y = ZONES.down + 0.02 * Math.sin(i * 1.3);
    raw += Math.abs(y > ZONES.down ? 75 : 0);
    smooth += Math.abs(scrollStep(s.update(y), 75));
  }
  assert.ok(raw > 1000);
  assert.ok(smooth < raw / 10, `smoothed ${smooth} vs raw ${raw}`);
});

test('a steady look down still scrolls at full speed', () => {
  const s = new GazeSmoother();
  s.update(0.5);
  let step = 0;
  for (let i = 0; i < 10; i++) step = scrollStep(s.update(0.95), 75);
  assert.equal(step, 75);
});
