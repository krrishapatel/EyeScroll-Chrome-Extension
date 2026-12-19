// In-browser evaluation of the extension's exact gaze pipeline on held-out
// MPIIGaze frames: MediaPipe landmarks -> src/gaze/geometry.js alignment ->
// ONNX CNN (trained without this subject) -> camera-space gaze, compared with
// the annotated 3D gaze (target minus mid-eye point). Not shipped in the extension.
// How to run: npm run build; copy dist/ somewhere; put this file, eval.html,
// make_set.py's frames/ + set.json and a fold model exported as fold_model.onnx
// (training/cache/fold_p00.pt via train.export_onnx) into <copy>/eval/; load the
// copy unpacked and open chrome-extension://<id>/eval/eval.html.
import { FaceLandmarker, FilesetResolver } from '../vendor/mediapipe/vision_bundle.mjs';
import * as ort from '../vendor/ort/ort.webgpu.bundle.min.mjs';
import { prepareEyes, combineGaze, rgbaToGray, angularErrorDeg, vecToAngles, EYE_W, EYE_H } from '../src/gaze/geometry.js';

const url = (p) => chrome.runtime.getURL(p);
const out = document.getElementById('out');
const params = new URLSearchParams(location.search);

const set = await (await fetch(url('eval/set.json'))).json();
const fileset = await FilesetResolver.forVisionTasks(url('vendor/mediapipe/wasm'));
const landmarker = await FaceLandmarker.createFromOptions(fileset, {
  baseOptions: { modelAssetPath: url('vendor/mediapipe/face_landmarker.task'), delegate: 'CPU' },
  runningMode: 'IMAGE', numFaces: 1, outputFacialTransformationMatrixes: true,
});
ort.env.wasm.wasmPaths = url('vendor/ort/');
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(await (await fetch(url(params.get('model') || 'eval/fold_model.onnx'))).arrayBuffer(), { executionProviders: ['wasm'] });

const results = { subject: set.subject, frames: set.items.length, detected: 0, errors: {} };
const hfovs = { assumed_60deg: 60 };
let canvas, ctx, gray;
const perHfov = {};
const gts = [];
for (const [name] of Object.entries(hfovs)) perHfov[name] = [];
perHfov.true_focal = [];
const preds = { assumed_60deg: [], true_focal: [] };

for (const item of set.items) {
  const blob = await (await fetch(url('eval/frames/' + item.file))).blob();
  const bmp = await createImageBitmap(blob);
  if (!canvas) {
    canvas = new OffscreenCanvas(bmp.width, bmp.height);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
    gray = new Uint8Array(bmp.width * bmp.height);
    hfovs.true_focal = (2 * Math.atan(bmp.width / 2 / set.fx) * 180) / Math.PI;
    results.true_hfov_deg = hfovs.true_focal;
  }
  ctx.drawImage(bmp, 0, 0);
  const res = landmarker.detect(canvas);
  if (!res.faceLandmarks.length || !res.facialTransformationMatrixes.length) continue;
  results.detected++;
  rgbaToGray(ctx.getImageData(0, 0, bmp.width, bmp.height).data, gray);
  const mid = item.rightEye.map((v, i) => (v + item.leftEye[i]) / 2);
  const gt = vecToAngles(item.target.map((v, i) => v - mid[i]));
  gts.push(gt);
  for (const [name, hfov] of Object.entries(hfovs)) {
    const prep = prepareEyes(gray, bmp.width, bmp.height, res.faceLandmarks[0], res.facialTransformationMatrixes[0].data, hfov);
    const eyes = new Float32Array(2 * EYE_H * EYE_W);
    const pose = new Float32Array(4);
    prep.eyes.forEach((e, i) => {
      for (let k = 0; k < EYE_W * EYE_H; k++) eyes[i * EYE_W * EYE_H + k] = e.crop[k] / 255;
      pose[2 * i] = e.headPose[0]; pose[2 * i + 1] = e.headPose[1];
    });
    const o = await session.run({ eyes: new ort.Tensor('float32', eyes, [2, 1, EYE_H, EYE_W]), head_pose: new ort.Tensor('float32', pose, [2, 2]) });
    const pred = combineGaze(prep.eyes, o.gaze.data);
    preds[name].push(pred);
  }
  out.textContent = `processed ${results.detected}`;
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
for (const name of Object.keys(preds)) {
  const errs = preds[name].map((p, i) => angularErrorDeg(p, gts[i]));
  // after removing the mean bias (what a per-user calibration can remove)
  const bias = [mean(preds[name].map((p, i) => p[0] - gts[i][0])), mean(preds[name].map((p, i) => p[1] - gts[i][1]))];
  const errsDebiased = preds[name].map((p, i) => angularErrorDeg([p[0] - bias[0], p[1] - bias[1]], gts[i]));
  results.errors[name] = { mean_deg: mean(errs), mean_abs_pitch_error_deg: mean(preds[name].map((p, i) => Math.abs(p[0] - gts[i][0]))) * 57.2958, mean_after_bias_removal_deg: mean(errsDebiased), bias_pitch_deg: bias[0] * 57.2958, bias_yaw_deg: bias[1] * 57.2958 };
}
const gtMean = [mean(gts.map((g) => g[0])), mean(gts.map((g) => g[1]))];
results.errors.constant_mean_gaze_oracle = { mean_deg: mean(gts.map((g) => angularErrorDeg(gtMean, g))) };
out.textContent = JSON.stringify(results, null, 2);
window.__done = results;
