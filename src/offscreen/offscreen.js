// Offscreen document: owns the camera while tracking is on, runs the gaze
// pipeline, maps gaze to a screen position with the saved calibration and
// sends it to the background service worker. Frames never leave this page.
import { GazeTracker } from '../gaze/tracker.js';
import { applyCalibration, calibrationFeatures } from '../gaze/geometry.js';

const MIN_FRAME_MS = 33; // cap at ~30 fps
let tracker = null;
let running = false;
let smoothed = null;
let starting = null; // in-flight start, so a double click doesn't open the camera twice

// Offscreen documents only get chrome.runtime, so the background passes the
// calibration and settings in the start message.
async function start({ gazeCalibration, gazeSmoothing }) {
  if (running) return;
  if (!gazeCalibration) throw new Error('not_calibrated');
  // gazeSmoothing 1..10 from the options page -> EMA weight on the new sample
  const smoothing = Math.min(10, Math.max(1, gazeSmoothing ?? 5));
  const alpha = 1 / (1 + smoothing * 0.5);

  tracker = tracker || (await new GazeTracker().init());
  await tracker.startCamera(document.getElementById('cam'));
  running = true;
  smoothed = null;

  const loop = async () => {
    if (!running) return;
    const t0 = performance.now();
    try {
      const r = await tracker.step();
      if (r) {
        const [x, y] = applyCalibration(gazeCalibration.model, calibrationFeatures(r));
        smoothed = smoothed ? [smoothed[0] + alpha * (x - smoothed[0]), smoothed[1] + alpha * (y - smoothed[1])] : [x, y];
        chrome.runtime.sendMessage({ action: 'gaze', screenX: smoothed[0], screenY: smoothed[1], t: Date.now() }).catch(() => {});
      } else {
        smoothed = null; // don't blend the next face with a stale position
        chrome.runtime.sendMessage({ action: 'gaze', noFace: true, t: Date.now() }).catch(() => {});
      }
    } catch (e) {
      console.error('EyeScroll offscreen: frame failed', e);
    }
    setTimeout(loop, Math.max(0, MIN_FRAME_MS - (performance.now() - t0)));
  };
  loop();
}

function stop() {
  running = false;
  if (tracker) tracker.stopCamera();
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return false;
  if (msg.action === 'start') {
    starting = starting || start(msg).finally(() => { starting = null; });
    starting.then(() => sendResponse({ ok: true, backend: tracker.backend }))
      .catch((e) => { stop(); sendResponse({ ok: false, error: String(e.message || e) }); });
    return true;
  }
  if (msg.action === 'stop') {
    stop();
    sendResponse({ ok: true });
  }
  return false;
});
