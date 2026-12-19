// Assembles the loadable extension in dist/: manifest, icons, source, the gaze
// model, and the runtime files from node_modules (ONNX Runtime Web, MediaPipe).
// MV3 extensions may not load code from the network, so everything is bundled.
// The repo root itself can't be loaded unpacked once node_modules/.venv exist
// (Chrome rejects file names starting with "_").
// Usage: npm install && npm run build   -> then "Load unpacked" the dist/ folder.
import { cpSync, copyFileSync, mkdirSync, existsSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const nm = join(root, 'node_modules');

if (!existsSync(join(root, 'models', 'gaze_cnn.onnx'))) {
  throw new Error('models/gaze_cnn.onnx is missing (train with training/train.py)');
}
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const p of ['manifest.json', 'assets', 'src', 'models']) {
  cpSync(join(root, p), join(dist, p), { recursive: true });
}

const vendor = [
  ['onnxruntime-web/dist/ort.webgpu.bundle.min.mjs', 'vendor/ort/ort.webgpu.bundle.min.mjs'],
  ['onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs', 'vendor/ort/ort-wasm-simd-threaded.asyncify.mjs'],
  ['onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm', 'vendor/ort/ort-wasm-simd-threaded.asyncify.wasm'],
  ['@mediapipe/tasks-vision/vision_bundle.mjs', 'vendor/mediapipe/vision_bundle.mjs'],
  ['@mediapipe/tasks-vision/wasm/vision_wasm_internal.js', 'vendor/mediapipe/wasm/vision_wasm_internal.js'],
  ['@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', 'vendor/mediapipe/wasm/vision_wasm_internal.wasm'],
];
for (const [src, dst] of vendor) {
  mkdirSync(dirname(join(dist, dst)), { recursive: true });
  copyFileSync(join(nm, src), join(dist, dst));
}

// Official MediaPipe Face Landmarker model (float16, ~3.7 MB, Apache-2.0),
// downloaded once into .cache/ and copied into the build.
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const cached = join(root, '.cache', 'face_landmarker.task');
if (!existsSync(cached)) {
  mkdirSync(dirname(cached), { recursive: true });
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`model download failed: ${res.status}`);
  writeFileSync(cached, Buffer.from(await res.arrayBuffer()));
}
copyFileSync(cached, join(dist, 'vendor/mediapipe/face_landmarker.task'));

const du = (p) => { const s = statSync(p); return s.isDirectory() ? 0 : s.size; };
console.log(`built ${dist} (face model ${du(cached)} bytes). Load this folder in chrome://extensions.`);
