// Measures (1) gaze-CNN latency per ONNX Runtime Web backend and (2) the full
// camera pipeline FPS on this machine. Prints a JSON blob for the README.
import * as ort from '../../vendor/ort/ort.webgpu.bundle.min.mjs';
import { GazeTracker } from '../gaze/tracker.js';
import { EYE_W, EYE_H } from '../gaze/geometry.js';

const $ = (id) => document.getElementById(id);
const report = { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency, date: new Date().toISOString() };
const show = () => ($('json').value = JSON.stringify(report, null, 2));
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, mean_ms: s.reduce((a, b) => a + b, 0) / s.length, median_ms: q(0.5), p95_ms: q(0.95) };
};
const fmt = (x) => (typeof x === 'number' ? x.toFixed(2) : x);
const table = (el, rows) => (el.innerHTML = rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${fmt(c)}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join(''));

ort.env.wasm.wasmPaths = chrome.runtime.getURL('vendor/ort/');
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

async function benchModel() {
  $('run-model').disabled = true;
  const bytes = await (await fetch(chrome.runtime.getURL('models/gaze_cnn.onnx'))).arrayBuffer();
  const eyes = new Float32Array(2 * EYE_H * EYE_W).map(() => Math.random());
  const pose = new Float32Array([0.1, -0.05, 0.1, 0.05]);
  const feeds = () => ({
    eyes: new ort.Tensor('float32', eyes, [2, 1, EYE_H, EYE_W]),
    head_pose: new ort.Tensor('float32', pose, [2, 2]),
  });
  const rows = [['backend', 'runs', 'mean ms', 'median ms', 'p95 ms']];
  report.model = { bytes: bytes.byteLength, backends: {} };
  for (const ep of ['wasm', 'webgpu']) {
    if (ep === 'webgpu' && !navigator.gpu) { rows.push([ep, 'not available', '', '', '']); continue; }
    try {
      const sess = await ort.InferenceSession.create(bytes, { executionProviders: [ep] });
      for (let i = 0; i < 30; i++) await sess.run(feeds());
      const times = [];
      for (let i = 0; i < 300; i++) {
        const t = performance.now();
        const out = await sess.run(feeds());
        out.gaze.data; // make sure results are on the CPU
        times.push(performance.now() - t);
      }
      const s = stats(times);
      report.model.backends[ep] = s;
      rows.push([ep, s.n, s.mean_ms, s.median_ms, s.p95_ms]);
      await sess.release();
    } catch (e) {
      rows.push([ep, `failed: ${e.message || e}`, '', '', '']);
    }
    table($('model-results'), rows);
    show();
  }
  $('run-model').disabled = false;
}

function drawEye(canvas, crop) {
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(EYE_W, EYE_H);
  for (let i = 0; i < crop.length; i++) {
    img.data[4 * i] = img.data[4 * i + 1] = img.data[4 * i + 2] = crop[i];
    img.data[4 * i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

async function benchPipeline() {
  $('run-pipeline').disabled = true;
  await chrome.runtime.sendMessage({ action: 'stopGazeTracking' }).catch(() => {});
  // Optional overrides: bench.html?delegate=CPU&backend=wasm
  const params = new URLSearchParams(location.search);
  const tracker = await new GazeTracker({
    mediapipeDelegate: params.get('delegate') || 'GPU',
    backend: params.get('backend') || 'auto',
  }).init();
  $('pipeline-results').innerHTML = `<tr><td>running (MediaPipe ${tracker.mediapipeDelegate}, ONNX ${tracker.backend})...</td></tr>`;
  await tracker.startCamera($('cam'));
  const settings = tracker.stream.getVideoTracks()[0].getSettings();
  for (let i = 0; i < 20; i++) await tracker.step(); // warm-up
  const FRAMES = 300;
  const lm = [], crop = [], cnn = [], total = [], faceTotal = [];
  let faces = 0;
  const t0 = performance.now();
  for (let i = 0; i < FRAMES; i++) {
    const t = performance.now();
    const r = await tracker.step();
    total.push(performance.now() - t);
    lm.push(tracker.timings.landmarks);
    if (r) {
      faces++;
      faceTotal.push(total[total.length - 1]);
      crop.push(tracker.timings.crop);
      cnn.push(tracker.timings.cnn);
      if (i % 3 === 0) {
        drawEye($('eye0'), r.eyes[0].crop);
        drawEye($('eye1'), r.eyes[1].crop);
        $('gaze').textContent = `pitch ${(r.pitch * 57.3).toFixed(1)} deg, yaw ${(r.yaw * 57.3).toFixed(1)} deg`;
      }
    }
    // wait for the next new camera frame, so every frame is processed once
    // (with a 250 ms fallback in case the browser stops delivering callbacks)
    await new Promise((res) => {
      const timer = setTimeout(res, 250);
      if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
        $('cam').requestVideoFrameCallback(() => { clearTimeout(timer); res(); });
      }
    });
    if (i % 10 === 0) $('pipeline-results').innerHTML = `<tr><td>frame ${i}/${FRAMES}</td></tr>`;
  }
  const secs = (performance.now() - t0) / 1000;
  tracker.stopCamera();
  report.pipeline = {
    frames: FRAMES,
    end_to_end_fps: FRAMES / secs,
    compute_bound_fps_face_frames: faceTotal.length ? 1000 / stats(faceTotal).median_ms : null,
    face_found_rate: faces / FRAMES,
    camera: { width: settings.width, height: settings.height, frameRate: settings.frameRate },
    mediapipe_delegate: tracker.mediapipeDelegate,
    onnx_backend: tracker.backend,
    per_frame_total: stats(total),
    per_frame_total_face_frames: faceTotal.length ? stats(faceTotal) : null,
    landmarks: stats(lm),
    crop_align: crop.length ? stats(crop) : null,
    cnn: cnn.length ? stats(cnn) : null,
    note: 'end_to_end_fps = new camera frames processed per second (capped by the camera frame rate). compute_bound_fps_face_frames = 1000 / median processing time of frames where a face was found (the frames that run the full pipeline).',
  };
  const p = report.pipeline;
  table($('pipeline-results'), [
    ['metric', 'value'],
    ['end-to-end frames / s', p.end_to_end_fps],
    ['compute-bound frames / s (1000 / median ms of frames with a face)', p.compute_bound_fps_face_frames ?? 'no face'],
    ['camera', `${p.camera.width}x${p.camera.height} @ ${p.camera.frameRate} fps`],
    ['frames with a face', `${(100 * p.face_found_rate).toFixed(1)}%`],
    ['MediaPipe landmarks, median ms', p.landmarks.median_ms],
    ['eye alignment + crops, median ms', p.crop_align ? p.crop_align.median_ms : 'no face'],
    ['gaze CNN, median ms', p.cnn ? p.cnn.median_ms : 'no face'],
    ['whole frame with a face, median ms', p.per_frame_total_face_frames ? p.per_frame_total_face_frames.median_ms : 'no face'],
    ['MediaPipe delegate / ONNX backend', `${p.mediapipe_delegate} / ${p.onnx_backend}`],
  ]);
  show();
  $('run-pipeline').disabled = false;
}

$('run-model').addEventListener('click', () => benchModel().catch((e) => { alert(e); $('run-model').disabled = false; }));
$('run-pipeline').addEventListener('click', () => benchPipeline().catch((e) => { alert(e); $('run-pipeline').disabled = false; }));
show();
