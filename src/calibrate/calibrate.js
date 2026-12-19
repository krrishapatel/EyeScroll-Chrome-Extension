// 9-point calibration + 6-point check. Fits a ridge regression from the CNN's
// gaze angles (plus face position/size) to screen position, then measures it
// on dots it was not fit on. Saved to chrome.storage.local (this device only).
import { GazeTracker } from '../gaze/tracker.js';
import { calibrationFeatures, fitCalibration, applyCalibration } from '../gaze/geometry.js';

const FIT_POINTS = [0.1, 0.5, 0.9].flatMap((y) => [0.1, 0.5, 0.9].map((x) => [x, y]));
const CHECK_POINTS = [[0.3, 0.15], [0.7, 0.2], [0.5, 0.5], [0.25, 0.6], [0.35, 0.85], [0.75, 0.8]];
const SETTLE_MS = 900;
const COLLECT_MS = 1300;
// Same zones as the content script: top 30% scrolls up, bottom 30% scrolls down.
const zoneOf = (y) => (y < 0.3 ? 'up' : y > 0.7 ? 'down' : 'none');

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tracker;

async function collectAt([x, y], hint) {
  const dot = $('dot');
  dot.className = '';
  dot.style.left = `${x * 100}%`;
  dot.style.top = `${y * 100}%`;
  $('hint').textContent = hint;
  await sleep(SETTLE_MS);
  dot.className = 'collect';
  const samples = [];
  let frames = 0;
  const end = performance.now() + COLLECT_MS;
  while (performance.now() < end) {
    frames++;
    const r = await tracker.step();
    if (r) samples.push(calibrationFeatures(r));
    await tracker.nextFrame();
  }
  return { samples, frames };
}

async function run() {
  $('intro-status').textContent = 'Loading models and camera...';
  // Only one page should hold the camera: pause live tracking while calibrating.
  await chrome.runtime.sendMessage({ action: 'stopGazeTracking' }).catch(() => {});
  try {
    tracker = tracker || (await new GazeTracker().init());
    await tracker.startCamera($('cam'));
  } catch (e) {
    $('intro-status').textContent = `Could not start: ${e.message || e}. Allow camera access for EyeScroll and try again.`;
    return;
  }
  await document.documentElement.requestFullscreen().catch(() => {});
  await sleep(500);
  $('intro').hidden = true;
  $('stage').hidden = false;

  const X = [], Y = [];
  for (let i = 0; i < FIT_POINTS.length; i++) {
    const { samples } = await collectAt(FIT_POINTS[i], `Look at the dot (${i + 1}/${FIT_POINTS.length})`);
    samples.forEach((f) => { X.push(f); Y.push(FIT_POINTS[i]); });
  }
  if (X.length < 30) {
    finish(null, `Only ${X.length} face samples were captured. Check lighting and that your face is in view.`);
    return;
  }
  const model = fitCalibration(X, Y);

  let n = 0, errX = 0, errY = 0, zoneHits = 0, frames = 0;
  for (let i = 0; i < CHECK_POINTS.length; i++) {
    const target = CHECK_POINTS[i];
    const res = await collectAt(target, `Checking (${i + 1}/${CHECK_POINTS.length})`);
    frames += res.frames;
    res.samples.forEach((f) => {
      const [px, py] = applyCalibration(model, f);
      errX += Math.abs(px - target[0]);
      errY += Math.abs(py - target[1]);
      if (zoneOf(py) === zoneOf(target[1])) zoneHits++;
      n++;
    });
  }
  const validation = n ? {
    samples: n,
    face_found_rate: n / frames,
    mean_abs_error_x_pct_of_screen: (100 * errX) / n,
    mean_abs_error_y_pct_of_screen: (100 * errY) / n,
    scroll_zone_accuracy_pct: (100 * zoneHits) / n,
  } : null;

  if (!validation) {
    finish(null, 'No face was found while checking the calibration. Check lighting and that your face is in view, then try again.');
    return;
  }
  const calib = {
    model,
    createdAt: new Date().toISOString(),
    screen: { width: screen.width, height: screen.height },
    fitSamples: X.length,
    validation,
    backend: tracker.backend,
  };
  await chrome.storage.local.set({ gazeCalibration: calib });
  finish(calib);
}

function finish(calib, error) {
  tracker.stopCamera();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('stage').hidden = true;
  $('done').hidden = false;
  const t = $('results');
  if (!calib) {
    $('done').querySelector('h1').textContent = 'Calibration failed';
    t.innerHTML = `<tr><td>${error}</td></tr>`;
    return;
  }
  const v = calib.validation;
  const rows = v ? [
    ['Check samples', v.samples],
    ['Frames with a face', `${(100 * v.face_found_rate).toFixed(1)}%`],
    ['Mean vertical error', `${v.mean_abs_error_y_pct_of_screen.toFixed(1)}% of screen height`],
    ['Mean horizontal error', `${v.mean_abs_error_x_pct_of_screen.toFixed(1)}% of screen width`],
    ['Scroll-zone accuracy', `${v.scroll_zone_accuracy_pct.toFixed(1)}% of frames in the right zone`],
    ['ONNX Runtime backend', calib.backend],
  ] : [['No face found on the check dots', '']];
  t.innerHTML = rows.map(([k, val]) => `<tr><td>${k}</td><td><b>${val}</b></td></tr>`).join('');
  $('json').value = JSON.stringify({ validation: v, screen: calib.screen, fitSamples: calib.fitSamples, backend: calib.backend, createdAt: calib.createdAt }, null, 2);
}

$('start').addEventListener('click', run);
$('again').addEventListener('click', () => location.reload());
