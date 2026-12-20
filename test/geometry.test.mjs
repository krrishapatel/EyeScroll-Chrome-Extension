// Unit tests for the eye-crop and calibration math in src/gaze/geometry.js.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anglesToVec, vecToAngles, angularErrorDeg, normalizeEye, denormalizeGaze,
  headRotationFromMediaPipe, pixelRay, equalizeHist, rgbaToGray, cropEye,
  prepareEyes, combineGaze, calibrationFeatures, fitCalibration, applyCalibration,
  EYE_W, EYE_H, EYE_CORNER_SPAN_PX, LM,
} from '../src/gaze/geometry.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// Deterministic PRNG so failures reproduce.
function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// ---- angles and head pose -------------------------------------------------

test('angles <-> vector round trip', () => {
  for (const [p, y] of [[0, 0], [-0.3, 0.2], [0.25, -0.4], [0.6, 0.9]]) {
    const [p2, y2] = vecToAngles(anglesToVec(p, y));
    close(p, p2); close(y, y2);
  }
});

test('zero gaze looks back at the camera', () => {
  const v = anglesToVec(0, 0);
  close(v[0], 0); close(v[1], 0); close(v[2], -1);
});

test('angularErrorDeg', () => {
  close(angularErrorDeg([0.1, 0.2], [0.1, 0.2]), 0, 1e-5);
  close(angularErrorDeg([0, 0], [0, Math.PI / 18]), 10, 1e-9);
  close(angularErrorDeg([0, 0], [Math.PI / 36, 0]), 5, 1e-9);
});

test('identity MediaPipe matrix gives identity head rotation', () => {
  const H = headRotationFromMediaPipe(I4);
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((r, i) => r.forEach((v, j) => close(H[i][j], v)));
});

test('head rotation ignores scale in the transform', () => {
  const H = headRotationFromMediaPipe([3, 0, 0, 0, 0, 3, 0, 0, 0, 0, 3, 0, 5, 6, 7, 1]);
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((r, i) => r.forEach((v, j) => close(H[i][j], v)));
});

test('normalization is the identity for a frontal head on the optical axis', () => {
  const H = headRotationFromMediaPipe(I4);
  const { Rn, headPose } = normalizeEye([0, 0, 1], H);
  close(headPose[0], 0); close(headPose[1], 0);
  const [gp, gy] = vecToAngles(denormalizeGaze(Rn, -0.1, 0.2));
  close(gp, -0.1); close(gy, 0.2);
});

test('an off-axis eye sees the head as turned', () => {
  const H = headRotationFromMediaPipe(I4);
  const off = normalizeEye([0.3, 0, 1], H);
  assert.ok(Math.abs(off.headPose[1]) > 0.2);
  close(off.headPose[0], 0);
});

test('pixelRay: image centre is the optical axis, edge matches the FOV', () => {
  const c = pixelRay(320, 240, 640, 480, 60);
  close(c[0], 0); close(c[1], 0); close(c[2], 1);
  const e = pixelRay(640, 240, 640, 480, 60);
  close(Math.atan2(e[0], e[2]), Math.PI / 6);
});

// ---- eye crops ------------------------------------------------------------

test('rgbaToGray uses BT.601 weights', () => {
  const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 200, 200, 200, 255]);
  const out = rgbaToGray(rgba, new Uint8Array(4));
  assert.deepEqual(Array.from(out), [76, 150, 29, 200]);
});

test('equalizeHist spreads a narrow histogram to the full range', () => {
  const src = new Uint8Array(EYE_W * EYE_H).map((_, i) => 100 + (i % 20));
  const eq = equalizeHist(src);
  assert.equal(Math.max(...eq), 255);
  assert.ok(Math.min(...eq) < 20);
});

test('equalizeHist keeps a flat image flat and is monotonic', () => {
  const flat = equalizeHist(new Uint8Array(100).fill(42));
  assert.ok(flat.every((v) => v === 42));
  const src = new Uint8Array(256).map((_, i) => i);
  const eq = equalizeHist(src);
  for (let i = 1; i < 256; i++) assert.ok(eq[i] >= eq[i - 1]);
});

test('cropEye output size and centre sample', () => {
  const W = 200, H = 100;
  const gray = new Uint8Array(W * H).map((_, i) => (i % W) & 0xff);
  const crop = cropEye(gray, W, H, 100, 50, 0, 1, false);
  assert.equal(crop.length, EYE_W * EYE_H);
  // unit scale, no rotation: output column u samples source x = cx + u - (EYE_W-1)/2
  const row = Math.floor(EYE_H / 2) * EYE_W;
  for (const u of [0, 10, 30, 59]) close(crop[row + u], 100 + u - (EYE_W - 1) / 2, 0.51);
});

test('cropEye mirroring reverses a horizontal gradient', () => {
  const W = 200, H = 100;
  const gray = new Uint8Array(W * H).map((_, i) => i % W);
  const a = cropEye(gray, W, H, 100, 50, 0, 1, false);
  const b = cropEye(gray, W, H, 100, 50, 0, 1, true);
  assert.ok(a[0] < a[EYE_W - 1]);
  assert.ok(b[0] > b[EYE_W - 1]);
  for (let u = 0; u < EYE_W; u++) assert.equal(a[u], b[EYE_W - 1 - u]);
});

test('cropEye scale stretches the gradient', () => {
  const W = 400, H = 200;
  const gray = new Uint8Array(W * H).map((_, i) => (i % W) / 2);
  const s1 = cropEye(gray, W, H, 200, 100, 0, 1, false);
  const s2 = cropEye(gray, W, H, 200, 100, 0, 2, false);
  const span = (c) => c[EYE_W - 1] - c[0];
  close(span(s2) / span(s1), 2, 0.05);
});

test('cropEye undoes in-plane roll', () => {
  // A vertical gradient rotated by 90 degrees reads as a horizontal one.
  const W = 200, H = 200;
  const gray = new Uint8Array(W * H).map((_, i) => Math.floor(i / W));
  const crop = cropEye(gray, W, H, 100, 100, Math.PI / 2, 1, false);
  const row = Math.floor(EYE_H / 2) * EYE_W;
  assert.ok(crop[row] < crop[row + EYE_W - 1]);
  // and every column is constant down the patch
  for (let v = 1; v < EYE_H; v++) assert.ok(Math.abs(crop[v * EYE_W + 5] - crop[5]) <= 1);
});

test('cropEye clamps at the frame edge', () => {
  const gray = new Uint8Array(20 * 20).fill(7);
  const crop = cropEye(gray, 20, 20, 0, 0, 0, 1, false);
  assert.ok(crop.every((v) => v === 7));
});

test('prepareEyes: crop scale follows the eye-corner span', () => {
  const W = 640, H = 480;
  const gray = new Uint8Array(W * H).map((_, i) => (i % W) & 0xff);
  const lms = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  // eyes level, each 76 px between corners (2x EYE_CORNER_SPAN_PX)
  const px = (x, y) => ({ x: x / W, y: y / H });
  lms[LM.rightEyeOuter] = px(200, 240);
  lms[LM.rightEyeInner] = px(200 + 2 * EYE_CORNER_SPAN_PX, 240);
  lms[LM.leftEyeInner] = px(360, 240);
  lms[LM.leftEyeOuter] = px(360 + 2 * EYE_CORNER_SPAN_PX, 240);
  const { eyes, faceCenter, span } = prepareEyes(gray, W, H, lms, I4);
  assert.equal(eyes.length, 2);
  assert.equal(eyes[0].mirror, true);
  assert.equal(eyes[1].mirror, false);
  close(eyes[0].center[0], 238); close(eyes[1].center[0], 398);
  close(faceCenter[0], 318 / W); close(faceCenter[1], 0.5);
  close(span, (2 * EYE_CORNER_SPAN_PX) / W);
  // mirrored right eye vs plain left eye: opposite yaw sign convention
  close(eyes[0].headPose[1], -normalizeEye(pixelRay(238, 240, W, H), headRotationFromMediaPipe(I4)).headPose[1]);
});

test('combineGaze undoes the mirror on the right eye', () => {
  const H = headRotationFromMediaPipe(I4);
  const { Rn } = normalizeEye([0, 0, 1], H);
  const eyes = [{ Rn, mirror: true }, { Rn, mirror: false }];
  // both eyes agree once the mirrored yaw is flipped back
  const [p, y] = combineGaze(eyes, [-0.1, -0.2, -0.1, 0.2]);
  close(p, -0.1); close(y, 0.2);
});

// ---- calibration ----------------------------------------------------------

test('calibrationFeatures order', () => {
  assert.deepEqual(
    calibrationFeatures({ pitch: 1, yaw: 2, faceX: 3, faceY: 4, span: 5, extra: 9 }),
    [1, 2, 3, 4, 5],
  );
});

test('calibration recovers a linear map', () => {
  const r = rng(7);
  const X = [], Y = [];
  for (let i = 0; i < 200; i++) {
    const f = [r() - 0.5, r() - 0.5, r(), r(), r() * 0.2];
    X.push(f);
    Y.push([0.5 + 2 * f[1], 0.5 - 3 * f[0] + 0.1 * f[3]]);
  }
  const cal = fitCalibration(X, Y, 1e-6);
  const [px, py] = applyCalibration(cal, [0.1, -0.1, 0.5, 0.5, 0.1]);
  close(px, 0.5 - 0.2, 1e-3); close(py, 0.5 - 0.3 + 0.05, 1e-3);
});

test('calibration tolerates a constant feature', () => {
  // span never changes (head held still): sd falls back to 1, no NaNs
  const r = rng(3);
  const X = [], Y = [];
  for (let i = 0; i < 50; i++) {
    const f = [r() - 0.5, r() - 0.5, 0.5, 0.5, 0.1];
    X.push(f);
    Y.push([0.5 + f[1], 0.5 + f[0]]);
  }
  const cal = fitCalibration(X, Y, 1e-6);
  const [px, py] = applyCalibration(cal, [0.2, -0.2, 0.5, 0.5, 0.1]);
  close(px, 0.3, 1e-3); close(py, 0.7, 1e-3);
});

test('stronger ridge shrinks predictions toward the mean', () => {
  const r = rng(11);
  const X = [], Y = [];
  for (let i = 0; i < 100; i++) {
    const f = [r() - 0.5, r() - 0.5, r(), r(), r()];
    X.push(f);
    Y.push([0.5 + f[1], 0.5]);
  }
  const probe = [0, 0.4, 0.5, 0.5, 0.5];
  const weak = applyCalibration(fitCalibration(X, Y, 1e-6), probe)[0];
  const strong = applyCalibration(fitCalibration(X, Y, 10), probe)[0];
  assert.ok(Math.abs(strong - 0.5) < Math.abs(weak - 0.5));
  close(weak, 0.9, 1e-3);
});

test('calibration fit on the 9-dot grid used by the calibration page', () => {
  // noise-free features from a known linear model, one sample per dot
  const dots = [];
  for (const y of [0.1, 0.5, 0.9]) for (const x of [0.1, 0.5, 0.9]) dots.push([x, y]);
  const X = dots.map(([x, y], i) => [(y - 0.5) * 0.4, (x - 0.5) * -0.6, 0.5 + 0.01 * (i % 3), 0.5, 0.1 + 0.001 * i]);
  const cal = fitCalibration(X, dots, 1e-6);
  X.forEach((f, i) => {
    const [px, py] = applyCalibration(cal, f);
    close(px, dots[i][0], 1e-3); close(py, dots[i][1], 1e-3);
  });
});
