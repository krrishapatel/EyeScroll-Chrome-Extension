# EyeScroll

**Scroll with your eyes.**

A Chrome extension (Manifest V3) that scrolls the page based on where you look: look at the top of the window to scroll up, the bottom to scroll down, the middle to stop.

Gaze is estimated from your webcam, on your computer. A face-landmark model finds your eyes, the extension cuts out aligned eye images, and a small CNN trained on the MPIIGaze dataset predicts where each eye is pointing. A short calibration maps that to your screen. Camera frames never leave the device.

## How it works

```
webcam frame (640x480)
  -> MediaPipe Face Landmarker: 478 face landmarks + head pose matrix
  -> eye alignment: rotate so the eyes are level, scale by eye-corner width,
     cut a 60x36 grayscale patch per eye, mirror the right eye, equalize the histogram
  -> head pose in each eye's normalized camera frame (MPIIGaze convention)
  -> gaze CNN in ONNX Runtime Web (WebGPU if available, else wasm): pitch and yaw per eye
  -> rotate back to camera space, average the two eyes
  -> calibration (ridge regression fit on 9 dots): gaze angles + face position/size -> screen (x, y)
  -> content script: smooth the gaze, then the top 30% of the window scrolls up,
     the bottom 30% scrolls down, faster the further past the edge you look
```

- `src/gaze/geometry.js`: eye alignment, head-pose normalization, histogram equalization, calibration fit. Pure functions, tested with `npm test`.
- `src/gaze/tracker.js`: camera, MediaPipe and ONNX Runtime.
- `src/offscreen/`: a hidden extension page that owns the camera while tracking is on (MV3 service workers can't use the camera). It sends screen positions to the background worker, which forwards them to the active tab.
- `src/calibrate/`: 9 calibration dots, then 6 check dots that measure the result.
- `src/bench/`: speed benchmark.
- `src/content/content.js`: turns gaze into scrolling.
- `src/content/scroll-logic.js`: gaze smoothing, scroll step and the no-face pause. Pure functions, tested with `npm test`.
- `training/`: data preparation, training, evaluation and ONNX export.

The camera is on only while tracking is on. Stopping tracking closes the offscreen page, which releases the camera.

## What's new

- Unit tests (`npm test`, Node's built-in runner, no new dependencies) for the eye crop, head-pose and calibration math and for the scrolling logic: 38 tests, all passing.
- Pause when no face: if the camera loses your face for half a second, scrolling stops and the badge says so. It resumes once your face has been back for 0.3 s. On by default, with a switch in the options page.
- Smoother scrolling: gaze moves under 3% of the window are ignored, larger ones are smoothed, and scroll speed ramps up past the zone edges. The settings live in `SMOOTHING` in `src/content/scroll-logic.js`.
- In a simulated run (gaze wobbling 2% above and below the bottom zone edge for 2 s at 30 fps), the page stays still. A steady look at the bottom scrolls at full speed.

## Gaze model

**Data.** [MPIIGaze](https://www.mpi-inf.mpg.de/departments/computer-vision-and-machine-learning/research/gaze-based-human-computer-interaction/appearance-based-gaze-estimation-in-the-wild) (Zhang et al., CVPR 2015): laptop-webcam images of 15 people, recorded during everyday laptop use over several months. I use the official evaluation subset: 3,000 normalized 60x36 eye patches per person (1,500 left eyes, 1,500 mirrored right eyes), 45,000 in total.

**Split.** Leave-one-subject-out: 15 runs, each trains on 14 people and tests on the 15th, whom the model never saw. The tables report the mean over the 15 held-out people.

**Model.** 4 conv layers (24, 48, 48, 96 channels, each with BatchNorm and ReLU, with max-pooling), a 64-unit fully connected layer, then head pose (pitch, yaw) is concatenated and a linear layer outputs gaze (pitch, yaw). 245,454 parameters, 961 KB as float32 ONNX. Trained for 8 epochs with L1 loss, AdamW and a one-cycle learning-rate schedule. Training uses webcam-style augmentation (small shifts, scale changes, rotation, blur, noise, contrast) because the browser's eye crops never match the dataset's pixel for pixel.

**Results.** Mean angular error in degrees on held-out people (lower is better). The ± is the standard deviation across the 15 people.

| Method | Error (deg) |
|---|---|
| Mean gaze (always predict the average training gaze) | 9.21 ± 0.67 |
| Ridge regression on head pose | 9.13 ± 0.72 |
| Ridge regression on pixels (18x30) + head pose | 7.01 ± 0.81 |
| **CNN (this extension)** | **5.65 ± 0.86** |

![Gaze error for each held-out person](docs/results.png)

The CNN beats the pixel baseline on 14 of the 15 people (the exception is p04: 6.54 vs 5.95). Its per-person error ranges from 3.85 to 6.81 degrees. Ridge strength was picked on a training person, never the test person. Per-person numbers are in `training/results.json`.

For context, the MPIIGaze paper reports 6.3 degrees for its CNN under the same leave-one-person-out protocol. That number comes from the paper, not from my runs, so treat it as a rough reference.

The shipped model (`models/gaze_cnn.onnx`) is trained on all 15 people with the same recipe, so it has no held-out score of its own. The leave-one-subject-out mean is the estimate for a new person.

### Does the browser's simpler eye alignment cost accuracy?

MPIIGaze's patches come from a full 3D normalization that needs calibrated camera intrinsics. The extension uses a 2D alignment from eye-corner landmarks instead. `training/check_alignment.py` rebuilds the extension-style crops from MPIIGaze's original full frames for person p00 (using the dataset's annotated eye corners) and runs the model trained without p00 on both versions of the same 3,000 samples.

| Input (p00, 3,000 samples, model never saw p00) | Error (deg) |
|---|---|
| Official 3D-normalized patches | 3.85 |
| Extension-style 2D crops | 3.77 |

So on this person the simpler alignment costs nothing measurable. The crop scale (eye-corner distance = 38 px in the 60 px patch) was chosen by pixel correlation with the official patches, without using gaze labels. This test uses the dataset's annotated eye corners. MediaPipe's corner points may sit slightly differently, which is part of what the next test covers.

### The full browser pipeline on held-out frames

`training/pipeline_eval/` runs the extension's actual code path in Chrome (MediaPipe landmarks, `geometry.js` alignment and head pose, ONNX Runtime Web) on 600 random original frames of p00. It uses the model trained without p00. Ground truth is the annotated 3D gaze target relative to the midpoint of the eyes.

| p00, 600 frames | Value |
|---|---|
| Frames where MediaPipe found a face | 314 (52%) |
| Mean angular error on those frames | 6.66 deg |
| Mean absolute vertical (pitch) error | 3.51 deg |
| Same, after subtracting the mean offset (uses the labels, like an ideal per-person calibration) | 4.17 deg |
| Reference: one constant prediction, the true mean gaze (also uses the labels) | 10.39 deg |

The end-to-end error (6.66) is higher than the dataset number (3.85 on official patches for the same person) because of the MediaPipe landmarks and the approximate head pose. Most of the gap is a constant offset (3.0 deg in pitch, 4.8 deg in yaw), which the calibration step is there to remove. MediaPipe missed the face in 48% of these frames, many of which are very dark or strongly side-lit. Whether that rate is similar on a normal webcam is untested.

### Live accuracy on your screen

Error in degrees doesn't tell you whether it scrolls when you look down. The calibration page measures that on 6 check dots that were not used for fitting. It reports mean vertical and horizontal error (as a percentage of the screen) and scroll-zone accuracy (the share of frames where the predicted zone, up, none or down, matches the dot's zone). These depend on the person, camera, lighting and screen. I have not listed a number here because I could not test with a real webcam and a real person.

## Speed

Model only, one frame (2 eye crops):

| Runtime | Median ms | p95 ms |
|---|---|---|
| ONNX Runtime Web, wasm, in Chrome | 3.9 | 6.1 |
| ONNX Runtime Web, WebGPU, in Chrome | 4.6 | 7.8 |
| onnxruntime-node 1.31.1, CPU, 1 thread | 2.5 | 6.2 |

Full pipeline from `bench.html` (camera frame -> landmarks -> crops -> CNN), 300 frames:

| Setting | Landmarks | Crops | CNN | Whole frame with a face | Frames/s |
|---|---|---|---|---|---|
| MediaPipe GPU + ONNX WebGPU (the default) | 12.5 ms | 4.1 ms | 4.8 ms | 27.7 ms | 26.2 |
| MediaPipe CPU + ONNX wasm | 14.2 ms | 3.7 ms | 4.2 ms | 25.7 ms | 26.8 |

All times are medians. Frames/s counts new camera frames processed per second, and the camera delivered 30 frames/s.

How these were measured:

- Apple M4 (16 GB) under background load, in headless Chrome for Testing 159, with MPIIGaze frames played through Chrome's fake capture device at 640x360.
- Run `npm run bench:node` for the Node numbers. Open the **Benchmark** page from the popup for the numbers on your own machine and webcam. It prints a JSON block you can paste here. `bench.html?delegate=CPU&backend=wasm` forces the CPU/wasm path.

## Install

The repo folder itself can't be loaded into Chrome once `node_modules` exists (Chrome rejects file names that start with `_`). A small build step assembles the extension in `dist/`:

```bash
npm install
npm run build   # copies src/, the model, ONNX Runtime Web and MediaPipe into dist/,
                # and downloads MediaPipe's face_landmarker.task (3.7 MB) once
```

Then open `chrome://extensions/`, turn on Developer Mode, click **Load unpacked**, and pick `dist/`. Re-run `npm run build` after changing anything in `src/`.

Everything the extension runs is bundled in `dist/`, because MV3 doesn't allow remote code. The CSP allows `'wasm-unsafe-eval'` for the WebAssembly runtimes.

## Use

1. Click the EyeScroll icon, then **Calibrate**. Allow camera access when Chrome asks (this is the only page that asks). Follow the 9 dots, then the 6 check dots. The results table shows how accurate tracking is for you.
2. Click **Start Eye Tracking** in the popup, or the "Ready" badge on the page. Look at the top or bottom of the window to scroll.
3. Click **Stop Eye Tracking** to turn the camera off.

Re-calibrate if you move the laptop, change how you sit, or switch screens. The calibration is saved with `chrome.storage.local` on this computer only.

The popup and options page still control scroll speed, smooth or instant scrolling, and gaze smoothing. The options page also has **Pause When No Face Is Detected** (on by default).

## Privacy

Camera frames are processed in an extension page on your computer. They are never uploaded, stored, or sent to any server. The extension saves only the calibration (a few dozen numbers) and your settings. The only network request happens during `npm run build`, which downloads MediaPipe's face model from Google's model storage.

## Tips for best results

- Stay in roughly the same position after calibrating, and re-calibrate if you move.
- Use even lighting and keep your whole face in frame. Strong reflections on glasses reduce accuracy.
- One page uses the camera at a time, so calibration and the benchmark pause tracking.
- The model is trained on 15 people. The calibration page measures accuracy on your own setup.
- MPIIGaze is licensed CC BY-NC-SA 4.0, so the trained weights are for non-commercial use.

## Retrain

```bash
uv venv .venv -p 3.12
uv pip install --python .venv/bin/python torch numpy scipy onnx onnxruntime pillow
# MPIIGaze (2.1 GB download, no registration). Only the normalized data and
# evaluation lists are needed (~850 MB on disk):
mkdir -p training/data && cd training/data
curl -L https://datasets.d2.mpi-inf.mpg.de/MPIIGaze/MPIIGaze.tar.gz | tar -xzf - \
  --include='MPIIGaze/Data/Normalized/*' --include='MPIIGaze/Evaluation Subset/*'
cd ../..
.venv/bin/python training/prepare_mpiigaze.py   # -> training/cache/mpiigaze_eval.npz (82 MB)
.venv/bin/python training/train.py              # LOSO evaluation + final model -> models/gaze_cnn.onnx, training/results.json
```

On the M4 GPU (PyTorch MPS, Low Power Mode, other jobs running), the 15 evaluation runs took 63 minutes and the final model took 5 minutes. `train.py --folds 0 --no-final` runs a single fold as a quick check.

`training/check_alignment.py` and `training/pipeline_eval/` also need `MPIIGaze/Data/Original/p00` from the same archive (`--include='MPIIGaze/Data/Original/p00/*'`).

## Layout

```
manifest.json
src/
  gaze/         # geometry (alignment, normalization, calibration) + tracker (MediaPipe, ONNX Runtime)
  offscreen/    # hidden page that owns the camera while tracking is on
  calibrate/    # calibration + accuracy check
  bench/        # speed benchmark
  popup/        # toolbar popup
  options/      # settings page
  content/      # injected script that does the scrolling
  background/   # service worker: starts/stops tracking, forwards gaze to the active tab
models/         # gaze_cnn.onnx
training/       # data prep, training, evaluation, ONNX export
scripts/        # build, Node benchmark
test/           # unit tests (npm test)
assets/         # icons (SVG)
test.html
```

Permissions: `activeTab` and `scripting` for the popup, `storage` for settings and calibration, `offscreen` for the camera page.

## Before publishing

The Chrome Web Store needs PNG icons (16, 32, 48, 128).
