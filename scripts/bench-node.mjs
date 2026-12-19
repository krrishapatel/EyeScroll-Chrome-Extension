// Gaze-CNN latency outside the browser: onnxruntime-node (native CPU) and
// onnxruntime-web's wasm backend running in Node. Input = one frame (2 eye crops).
// Run: npm run bench:node
import { readFileSync, statSync } from 'node:fs';
import { cpus } from 'node:os';
import * as ortNode from 'onnxruntime-node';
import * as ortWeb from 'onnxruntime-web';

const MODEL = new URL('../models/gaze_cnn.onnx', import.meta.url);
const WARMUP = 50, RUNS = 1000;
const eyes = new Float32Array(2 * 36 * 60).map(() => Math.random());
const pose = new Float32Array([0.1, -0.05, 0.1, 0.05]);

function stats(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { runs: s.length, mean_ms: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(4), median_ms: +q(0.5).toFixed(4), p95_ms: +q(0.95).toFixed(4) };
}

async function bench(ort, opts) {
  const sess = await ort.InferenceSession.create(new Uint8Array(readFileSync(MODEL)), opts);
  const feeds = () => ({ eyes: new ort.Tensor('float32', eyes, [2, 1, 36, 60]), head_pose: new ort.Tensor('float32', pose, [2, 2]) });
  for (let i = 0; i < WARMUP; i++) await sess.run(feeds());
  const t = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = process.hrtime.bigint();
    await sess.run(feeds());
    t.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return stats(t);
}

ortWeb.env.wasm.numThreads = 1;
const result = {
  model_bytes: statSync(MODEL).size,
  cpu: cpus()[0].model,
  node: process.version,
  input: 'batch of 2 eye crops (1x36x60) + head pose',
  'onnxruntime-node CPU, 1 thread': await bench(ortNode, { executionProviders: ['cpu'], intraOpNumThreads: 1 }),
  'onnxruntime-node CPU, default threads': await bench(ortNode, { executionProviders: ['cpu'] }),
  'onnxruntime-web wasm (in Node), 1 thread': await bench(ortWeb, { executionProviders: ['wasm'] }),
};
console.log(JSON.stringify(result, null, 2));
