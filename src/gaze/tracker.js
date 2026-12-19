// Camera -> MediaPipe Face Landmarker -> aligned eye crops -> gaze CNN (ONNX).
// Runs only in extension pages (offscreen document, calibration page, bench
// page). Every file it loads is bundled with the extension (MV3: no remote code).
import { FaceLandmarker, FilesetResolver } from '../../vendor/mediapipe/vision_bundle.mjs';
import * as ort from '../../vendor/ort/ort.webgpu.bundle.min.mjs';
import { EYE_W, EYE_H, prepareEyes, combineGaze, rgbaToGray } from './geometry.js';

const url = (p) => chrome.runtime.getURL(p);

export class GazeTracker {
  constructor({ backend = 'auto', mediapipeDelegate = 'GPU' } = {}) {
    this.backend = backend;
    this.mediapipeDelegate = mediapipeDelegate;
    this.video = null;
    this.stream = null;
    this.timings = { landmarks: 0, crop: 0, cnn: 0 };
  }

  async init() {
    // ---- MediaPipe Face Landmarker (478 landmarks incl. iris + head pose matrix)
    const fileset = await FilesetResolver.forVisionTasks(url('vendor/mediapipe/wasm'));
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: url('vendor/mediapipe/face_landmarker.task'), delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFacialTransformationMatrixes: true,
    });
    try {
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, opts(this.mediapipeDelegate));
    } catch (e) {
      console.warn('EyeScroll: MediaPipe GPU delegate failed, using CPU', e);
      this.mediapipeDelegate = 'CPU';
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, opts('CPU'));
    }

    // ---- ONNX Runtime Web: WebGPU when available, else single-threaded wasm
    ort.env.wasm.wasmPaths = url('vendor/ort/');
    ort.env.wasm.numThreads = 1; // extension pages are not cross-origin isolated
    ort.env.wasm.proxy = false;
    const modelBytes = await (await fetch(url('models/gaze_cnn.onnx'))).arrayBuffer();
    const wanted = this.backend === 'auto'
      ? (navigator.gpu ? ['webgpu', 'wasm'] : ['wasm'])
      : [this.backend];
    let lastErr;
    for (const ep of wanted) {
      try {
        this.session = await ort.InferenceSession.create(modelBytes, { executionProviders: [ep] });
        this.backend = ep;
        break;
      } catch (e) {
        lastErr = e;
        console.warn(`EyeScroll: ONNX Runtime backend ${ep} failed`, e);
      }
    }
    if (!this.session) throw lastErr;

    this.eyesBuf = new Float32Array(2 * EYE_H * EYE_W);
    this.poseBuf = new Float32Array(4);
    return this;
  }

  async startCamera(video) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    this.video = video || document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = this.stream;
    await this.video.play();
    const w = this.video.videoWidth, h = this.video.videoHeight;
    this.canvas = new OffscreenCanvas(w, h);
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.gray = new Uint8Array(w * h);
    this.lastTs = -1;
  }

  /** Resolve on the next new camera frame (or after timeoutMs, whichever is first). */
  nextFrame(timeoutMs = 100) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      if (this.video && 'requestVideoFrameCallback' in this.video) {
        this.video.requestVideoFrameCallback(() => { clearTimeout(timer); resolve(); });
      }
    });
  }

  stopCamera() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }

  /** Run the model on two prepared eye crops. Returns Float32Array [p0, y0, p1, y1]. */
  async runCnn(eyes) {
    eyes.forEach((e, i) => {
      const off = i * EYE_H * EYE_W;
      for (let k = 0; k < EYE_H * EYE_W; k++) this.eyesBuf[off + k] = e.crop[k] / 255;
      this.poseBuf[2 * i] = e.headPose[0];
      this.poseBuf[2 * i + 1] = e.headPose[1];
    });
    const out = await this.session.run({
      eyes: new ort.Tensor('float32', this.eyesBuf, [2, 1, EYE_H, EYE_W]),
      head_pose: new ort.Tensor('float32', this.poseBuf, [2, 2]),
    });
    return out.gaze.data;
  }

  /**
   * Process the current video frame. Returns null if no face, else
   * { pitch, yaw, faceX, faceY, span, eyes, timings } (angles in radians, camera space).
   */
  async step() {
    const v = this.video;
    if (!v || v.readyState < 2) return null;
    let ts = performance.now();
    if (ts <= this.lastTs) ts = this.lastTs + 1;
    this.lastTs = ts;

    const t0 = performance.now();
    const res = this.landmarker.detectForVideo(v, ts);
    const t1 = performance.now();
    if (!res.faceLandmarks || !res.faceLandmarks.length || !res.facialTransformationMatrixes?.length) {
      this.timings = { landmarks: t1 - t0, crop: 0, cnn: 0 };
      return null;
    }
    const w = v.videoWidth, h = v.videoHeight;
    this.ctx.drawImage(v, 0, 0, w, h);
    rgbaToGray(this.ctx.getImageData(0, 0, w, h).data, this.gray);
    const prep = prepareEyes(this.gray, w, h, res.faceLandmarks[0], res.facialTransformationMatrixes[0].data);
    const t2 = performance.now();
    const out = await this.runCnn(prep.eyes);
    const [pitch, yaw] = combineGaze(prep.eyes, out);
    const t3 = performance.now();
    this.timings = { landmarks: t1 - t0, crop: t2 - t1, cnn: t3 - t2 };
    return {
      pitch, yaw,
      faceX: prep.faceCenter[0], faceY: prep.faceCenter[1], span: prep.span,
      eyes: prep.eyes, raw: Array.from(out), timings: this.timings,
    };
  }
}
