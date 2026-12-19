// Pure math for the gaze pipeline (no DOM, no chrome.* APIs), so it can be
// unit-tested in Node. Conventions follow MPIIGaze:
//   camera space: OpenCV (x right, y down, z forward, away from the camera)
//   (pitch, yaw) -> vector: (-cos p sin y, -sin p, -cos p cos y)
// Eye crops follow the MPIIGaze evaluation subset: 60x36 grayscale,
// histogram-equalized, the person's RIGHT eye mirrored so it looks like a left eye.

export const EYE_W = 60;
export const EYE_H = 36;
// Eye-corner distance in pixels inside a normalized MPIIGaze patch. Chosen by
// training/check_alignment.py: rebuilding the patches from MPIIGaze's original
// frames with this 2D crop, 38 px gave the highest pixel correlation (0.970)
// with the official 3D-normalized patches (no gaze labels used to choose it).
export const EYE_CORNER_SPAN_PX = 38;

// MediaPipe Face Mesh landmark indices (478-point model).
export const LM = {
  rightEyeOuter: 33,   // person's right eye, appears on the image's left
  rightEyeInner: 133,
  leftEyeInner: 362,   // person's left eye, appears on the image's right
  leftEyeOuter: 263,
};

export function anglesToVec(pitch, yaw) {
  return [-Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw)];
}

export function vecToAngles(v) {
  const n = Math.hypot(v[0], v[1], v[2]);
  const x = v[0] / n, y = v[1] / n, z = v[2] / n;
  return [Math.asin(-y), Math.atan2(-x, -z)];
}

export function angularErrorDeg(a, b) {
  const u = anglesToVec(a[0], a[1]);
  const v = anglesToVec(b[0], b[1]);
  const c = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
  return (Math.acos(c) * 180) / Math.PI;
}

// ---- small 3x3 helpers (row-major arrays of 3 rows) ----
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const matVec = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const matTVec = (M, v) => [0, 1, 2].map((j) => M[0][j] * v[0] + M[1][j] * v[1] + M[2][j] * v[2]);
const matMul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));

/**
 * Head rotation in OpenCV camera space from MediaPipe's facial transformation
 * matrix (4x4, column-major, OpenGL camera: y up, z toward the viewer).
 * Returns a row-major 3x3 whose columns are the head's x / y / z axes; a
 * frontal face gives (about) the identity, which is MPIIGaze's head frame.
 */
export function headRotationFromMediaPipe(m) {
  const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => m[j * 4 + i]));
  // remove any scale in the columns
  for (let j = 0; j < 3; j++) {
    const n = Math.hypot(R[0][j], R[1][j], R[2][j]) || 1;
    for (let i = 0; i < 3; i++) R[i][j] /= n;
  }
  // F R F with F = diag(1, -1, -1)
  const f = [1, -1, -1];
  return R.map((row, i) => row.map((val, j) => f[i] * val * f[j]));
}

/**
 * MPIIGaze-style normalization for one eye. `eyeDir` is the direction from the
 * camera to the eye center (camera space). Returns the rotation R_n of the
 * virtual camera (rows = its axes) and the head pose (pitch, yaw) seen from it.
 */
export function normalizeEye(eyeDir, headR) {
  const forward = norm(eyeDir);
  const headX = [headR[0][0], headR[1][0], headR[2][0]];
  const down = norm(cross(forward, headX));
  const right = norm(cross(down, forward));
  const Rn = [right, down, forward];
  const H = matMul(Rn, headR);
  const z = [H[0][2], H[1][2], H[2][2]];
  const headPose = [Math.asin(Math.max(-1, Math.min(1, z[1]))), Math.atan2(z[0], z[2])];
  return { Rn, headPose };
}

/** Gaze angles in a normalized eye frame -> gaze vector in camera space. */
export function denormalizeGaze(Rn, pitch, yaw) {
  return matTVec(Rn, anglesToVec(pitch, yaw));
}

/** Pixel -> unit ray in camera space for a pinhole camera with horizontal FOV. */
export function pixelRay(u, v, width, height, hfovDeg = 60) {
  const f = width / 2 / Math.tan((hfovDeg * Math.PI) / 360);
  return norm([(u - width / 2) / f, (v - height / 2) / f, 1]);
}

/**
 * Sample a rotated, scaled 60x36 patch centred on (cx, cy) from a grayscale
 * frame (Uint8Array, row-major). `angle` is the in-plane roll to undo, `scale`
 * is source pixels per output pixel. Bilinear interpolation, edge clamp.
 */
export function cropEye(gray, width, height, cx, cy, angle, scale, mirror, out = new Uint8Array(EYE_W * EYE_H)) {
  const c = Math.cos(angle) * scale;
  const s = Math.sin(angle) * scale;
  for (let v = 0; v < EYE_H; v++) {
    const dy = v - (EYE_H - 1) / 2;
    for (let u = 0; u < EYE_W; u++) {
      const dx = (mirror ? (EYE_W - 1 - u) : u) - (EYE_W - 1) / 2;
      let x = cx + c * dx - s * dy;
      let y = cy + s * dx + c * dy;
      x = Math.max(0, Math.min(width - 1.001, x));
      y = Math.max(0, Math.min(height - 1.001, y));
      const x0 = x | 0, y0 = y | 0;
      const fx = x - x0, fy = y - y0;
      const i = y0 * width + x0;
      const top = gray[i] * (1 - fx) + gray[i + 1] * fx;
      const bot = gray[i + width] * (1 - fx) + gray[i + width + 1] * fx;
      out[v * EYE_W + u] = top * (1 - fy) + bot * fy + 0.5;
    }
  }
  return out;
}

/** Same as OpenCV's equalizeHist. */
export function equalizeHist(src, dst = new Uint8Array(src.length)) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < src.length; i++) hist[src[i]]++;
  let i0 = 0;
  while (i0 < 256 && hist[i0] === 0) i0++;
  const total = src.length;
  if (hist[i0] === total) { dst.fill(src[0]); return dst; }
  const scale = 255 / (total - hist[i0]);
  const lut = new Uint8Array(256);
  let sum = 0;
  for (let i = i0 + 1; i < 256; i++) {
    sum += hist[i];
    lut[i] = Math.max(0, Math.min(255, Math.round(sum * scale)));
  }
  for (let i = 0; i < src.length; i++) dst[i] = lut[src[i]];
  return dst;
}

/** RGBA ImageData buffer -> grayscale (BT.601 luma, like cv2.COLOR_RGB2GRAY). */
export function rgbaToGray(rgba, out) {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114 + 500) / 1000;
  }
  return out;
}

/**
 * From 478 MediaPipe landmarks (normalized x/y) and the facial transformation
 * matrix, compute everything the CNN needs for both eyes.
 * Returns [{ crop, headPose, Rn, mirror }, ...] for (right eye, left eye).
 */
export function prepareEyes(gray, width, height, landmarks, transformMatrix, hfovDeg = 60) {
  const P = (k) => [landmarks[k].x * width, landmarks[k].y * height];
  const rO = P(LM.rightEyeOuter), rI = P(LM.rightEyeInner);
  const lI = P(LM.leftEyeInner), lO = P(LM.leftEyeOuter);
  const rC = [(rO[0] + rI[0]) / 2, (rO[1] + rI[1]) / 2];
  const lC = [(lO[0] + lI[0]) / 2, (lO[1] + lI[1]) / 2];
  const roll = Math.atan2(lC[1] - rC[1], lC[0] - rC[0]);
  const span = (Math.hypot(rO[0] - rI[0], rO[1] - rI[1]) + Math.hypot(lO[0] - lI[0], lO[1] - lI[1])) / 2;
  const scale = span / EYE_CORNER_SPAN_PX;
  const headR = headRotationFromMediaPipe(transformMatrix);

  const eyes = [];
  for (const [center, mirror] of [[rC, true], [lC, false]]) {
    const raw = cropEye(gray, width, height, center[0], center[1], roll, scale, mirror);
    const crop = equalizeHist(raw);
    const { Rn, headPose } = normalizeEye(pixelRay(center[0], center[1], width, height, hfovDeg), headR);
    // A mirrored patch has its yaw negated (MPIIGaze evaluation-subset convention).
    eyes.push({ crop, headPose: mirror ? [headPose[0], -headPose[1]] : headPose, Rn, mirror, center });
  }
  return { eyes, faceCenter: [(rC[0] + lC[0]) / 2 / width, (rC[1] + lC[1]) / 2 / height], span: span / width };
}

/** Combine the two per-eye CNN outputs into one camera-space gaze (pitch, yaw). */
export function combineGaze(eyes, outputs) {
  const sum = [0, 0, 0];
  eyes.forEach((e, i) => {
    const pitch = outputs[2 * i];
    const yaw = e.mirror ? -outputs[2 * i + 1] : outputs[2 * i + 1];
    const g = denormalizeGaze(e.Rn, pitch, yaw);
    sum[0] += g[0]; sum[1] += g[1]; sum[2] += g[2];
  });
  return vecToAngles(sum);
}

// ------------------------------------------------------------------------
// Screen calibration: ridge regression from gaze features to screen position.
// Features: camera-space gaze pitch/yaw, face position in the frame and face
// size (a proxy for distance), so small head moves are partly absorbed.
export function calibrationFeatures(sample) {
  return [sample.pitch, sample.yaw, sample.faceX, sample.faceY, sample.span];
}

function solve(A, b) {
  // Gaussian elimination with partial pivoting; A is n x n (array of rows).
  const n = A.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / (M[i][i] || 1e-12));
}

/** Fit ridge regression; X: array of feature rows, Y: array of [x, y] targets. */
export function fitCalibration(X, Y, alpha = 1e-2) {
  const d = X[0].length;
  const mu = Array(d).fill(0), sd = Array(d).fill(0);
  X.forEach((r) => r.forEach((v, j) => (mu[j] += v / X.length)));
  X.forEach((r) => r.forEach((v, j) => (sd[j] += (v - mu[j]) ** 2 / X.length)));
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j]) || 1;
  const Z = X.map((r) => [...r.map((v, j) => (v - mu[j]) / sd[j]), 1]);
  const D = d + 1;
  const AtA = Array.from({ length: D }, () => Array(D).fill(0));
  const Aty = [Array(D).fill(0), Array(D).fill(0)];
  Z.forEach((z, n) => {
    for (let i = 0; i < D; i++) {
      for (let j = 0; j < D; j++) AtA[i][j] += z[i] * z[j];
      Aty[0][i] += z[i] * Y[n][0];
      Aty[1][i] += z[i] * Y[n][1];
    }
  });
  for (let i = 0; i < d; i++) AtA[i][i] += alpha * X.length;
  return { mu, sd, wx: solve(AtA, Aty[0]), wy: solve(AtA, Aty[1]) };
}

export function applyCalibration(cal, features) {
  const z = [...features.map((v, j) => (v - cal.mu[j]) / cal.sd[j]), 1];
  const dot = (w) => w.reduce((s, wi, i) => s + wi * z[i], 0);
  return [dot(cal.wx), dot(cal.wy)];
}
