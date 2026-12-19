"""Pick held-out-subject frames for the in-browser pipeline evaluation.

Writes <out>/frames/*.jpg and <out>/set.json with, per frame, the 3D gaze
target and both 3D eye centers (camera coordinates, mm) from MPIIGaze's
annotation, so the browser can compute the ground-truth gaze direction.
Uses the same frames as the official evaluation subset for that subject.
"""
import argparse
import json
import os
import random
import shutil

import numpy as np
import scipy.io as sio

ap = argparse.ArgumentParser()
ap.add_argument("--subject", default="p00")
ap.add_argument("--n", type=int, default=600)
ap.add_argument("--out", required=True)
args = ap.parse_args()

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "MPIIGaze")
orig = os.path.join(root, "Data", "Original", args.subject)
with open(os.path.join(root, "Evaluation Subset", "sample list for eye image", args.subject + ".txt")) as f:
    frames = sorted({line.split()[0] for line in f if line.strip()})
random.Random(0).shuffle(frames)
frames = frames[:args.n]

cam = sio.loadmat(os.path.join(orig, "Calibration", "Camera.mat"))["cameraMatrix"]
os.makedirs(os.path.join(args.out, "frames"), exist_ok=True)
annos, items = {}, []
for k, path in enumerate(frames):
    day, fname = path.split("/")
    if day not in annos:
        annos[day] = np.atleast_2d(np.loadtxt(os.path.join(orig, day, "annotation.txt")))
    a = annos[day][int(fname.split(".")[0]) - 1]
    dst = f"{k:04d}.jpg"
    shutil.copy(os.path.join(orig, day, fname), os.path.join(args.out, "frames", dst))
    items.append({"file": dst, "src": path, "target": a[26:29].tolist(),
                  "rightEye": a[35:38].tolist(), "leftEye": a[38:41].tolist()})
with open(os.path.join(args.out, "set.json"), "w") as f:
    json.dump({"subject": args.subject, "fx": float(cam[0, 0]), "cx": float(cam[0, 2]), "items": items}, f)
print(len(items), "frames; fx =", cam[0, 0])
