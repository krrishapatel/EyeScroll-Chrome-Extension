// Sanity tests for src/gaze/geometry.js. Run: npm test
import assert from 'node:assert/strict';
import {
  anglesToVec, vecToAngles, normalizeEye, denormalizeGaze, headRotationFromMediaPipe,
  equalizeHist, cropEye, fitCalibration, applyCalibration, EYE_W, EYE_H,
} from '../src/gaze/geometry.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// angles <-> vector round trip
for (const [p, y] of [[0, 0], [-0.3, 0.2], [0.25, -0.4]]) {
  const [p2, y2] = vecToAngles(anglesToVec(p, y));
  close(p, p2); close(y, y2);
}

// identity MediaPipe matrix (column-major) -> identity head rotation in OpenCV space
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const H = headRotationFromMediaPipe(I4);
[[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((r, i) => r.forEach((v, j) => close(H[i][j], v)));

// frontal head on the optical axis: normalization is the identity, pose = 0
const { Rn, headPose } = normalizeEye([0, 0, 1], H);
close(headPose[0], 0); close(headPose[1], 0);
const g = denormalizeGaze(Rn, -0.1, 0.2);
const [gp, gy] = vecToAngles(g);
close(gp, -0.1); close(gy, 0.2);

// eye off-axis to the right: the virtual camera turns toward it, so a head that
// still faces the real camera looks turned (non-zero yaw) from the eye's frame
const off = normalizeEye([0.3, 0, 1], H);
assert.ok(Math.abs(off.headPose[1]) > 0.2);

// equalizeHist spreads a narrow histogram to the full range
const src = new Uint8Array(EYE_W * EYE_H).map((_, i) => 100 + (i % 20));
const eq = equalizeHist(src);
assert.equal(Math.max(...eq), 255);
assert.ok(Math.min(...eq) < 20);

// crop of a horizontal gradient: mirroring reverses it
const W = 200, Hh = 100;
const gray = new Uint8Array(W * Hh).map((_, i) => i % W);
const a = cropEye(gray, W, Hh, 100, 50, 0, 1, false);
const b = cropEye(gray, W, Hh, 100, 50, 0, 1, true);
assert.ok(a[0] < a[EYE_W - 1]);
assert.ok(b[0] > b[EYE_W - 1]);

// calibration recovers a linear map
const X = [], Y = [];
for (let i = 0; i < 200; i++) {
  const f = [Math.random() - 0.5, Math.random() - 0.5, Math.random(), Math.random(), Math.random() * 0.2];
  X.push(f);
  Y.push([0.5 + 2 * f[1], 0.5 - 3 * f[0] + 0.1 * f[3]]);
}
const cal = fitCalibration(X, Y, 1e-6);
const [px, py] = applyCalibration(cal, [0.1, -0.1, 0.5, 0.5, 0.1]);
close(px, 0.5 - 0.2, 1e-3); close(py, 0.5 - 0.3 + 0.05, 1e-3);

console.log('geometry tests passed');
