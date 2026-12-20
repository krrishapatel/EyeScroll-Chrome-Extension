// Unit tests for src/content/scroll-logic.js. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/content/scroll-logic.js';

const { FacePresence } = globalThis.EyeScrollLogic;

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
