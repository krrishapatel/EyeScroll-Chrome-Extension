"""How much accuracy does the browser's simpler eye alignment cost?

MPIIGaze's official patches come from a full 3D perspective normalization that
needs the camera intrinsics and a 3D face model. The extension instead does a
2D similarity crop from eye-corner landmarks (src/gaze/geometry.js: rotate so
the eyes are level, scale by eye-corner span, mirror the right eye, equalize).

This script re-creates the browser crop from the ORIGINAL full-frame images of
one subject (p00, using MPIIGaze's annotated eye-corner landmarks), runs a CNN
trained WITHOUT p00 (same recipe as the LOSO fold) on both the official patches
and the browser-style crops of the same samples, and compares angular errors.

The corner-span constant is picked by pixel correlation with the official
patches (no gaze labels involved), then gaze error is reported.

Needs training/data/MPIIGaze/Data/Original/p00 (extract it from the tarball).
"""
import json
import os
import sys

import numpy as np
import torch
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prepare_mpiigaze import gaze_to_angles, pose_to_angles  # noqa: E402
from train import angular_error_deg, predict, train_cnn  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "data", "MPIIGaze")
EYE_W, EYE_H = 60, 36


def crop_eye(gray, cx, cy, angle, scale, mirror):
    """numpy port of cropEye() in src/gaze/geometry.js."""
    h, w = gray.shape
    u = np.arange(EYE_W, dtype=np.float64)
    v = np.arange(EYE_H, dtype=np.float64)
    if mirror:
        u = EYE_W - 1 - u
    dx = (u - (EYE_W - 1) / 2)[None, :]
    dy = (v - (EYE_H - 1) / 2)[:, None]
    c, s = np.cos(angle) * scale, np.sin(angle) * scale
    x = np.clip(cx + c * dx - s * dy, 0, w - 1.001)
    y = np.clip(cy + s * dx + c * dy, 0, h - 1.001)
    x0, y0 = x.astype(int), y.astype(int)
    fx, fy = x - x0, y - y0
    g = gray.astype(np.float64)
    top = g[y0, x0] * (1 - fx) + g[y0, x0 + 1] * fx
    bot = g[y0 + 1, x0] * (1 - fx) + g[y0 + 1, x0 + 1] * fx
    return np.clip(top * (1 - fy) + bot * fy + 0.5, 0, 255).astype(np.uint8)


def equalize(img):
    hist = np.bincount(img.ravel(), minlength=256)
    i0 = np.nonzero(hist)[0][0]
    total = img.size
    if hist[i0] == total:
        return img.copy()
    cdf = np.cumsum(hist)
    lut = np.zeros(256, np.uint8)
    lut[i0 + 1:] = np.clip(np.round((cdf[i0 + 1:] - hist[i0]) * 255 / (total - hist[i0])), 0, 255)
    return lut[img]


def main():
    import scipy.io as sio
    subject = "p00"
    s_idx = 0
    orig_dir = os.path.join(ROOT, "Data", "Original", subject)
    with open(os.path.join(ROOT, "Evaluation Subset", "sample list for eye image", subject + ".txt")) as f:
        rows = [line.split() for line in f if line.strip()]
    rows = [r for r in rows if os.path.exists(os.path.join(orig_dir, r[0]))]
    print(len(rows), "evaluation samples have original images")

    mats, annos = {}, {}
    official, browser_imgs, poses, gazes, sides = [], {}, [], [], []
    spans = [34, 36, 38, 40, 42, 44, 46, 50]
    for sp in spans:
        browser_imgs[sp] = []
    for path, side in rows:
        day, fname = path.split("/")
        if day not in mats:
            m = sio.loadmat(os.path.join(ROOT, "Data", "Normalized", subject, day + ".mat"),
                            struct_as_record=False, squeeze_me=True)
            mats[day] = (m["data"], {str(n): i for i, n in enumerate(np.atleast_1d(m["filenames"]))})
            annos[day] = np.loadtxt(os.path.join(orig_dir, day, "annotation.txt"))
        data, index = mats[day]
        i = index[fname]
        eye = getattr(data, side)
        img = eye.image[i]
        gaze = gaze_to_angles(eye.gaze[i])
        pose = pose_to_angles(eye.pose[i])
        if side == "right":
            img, gaze, pose = img[:, ::-1], gaze * [1, -1], pose * [1, -1]
        official.append(np.ascontiguousarray(img))
        gazes.append(gaze)
        poses.append(pose)
        sides.append(side)

        a = np.atleast_2d(annos[day])[int(fname.split(".")[0]) - 1]
        pts = a[:24].reshape(12, 2)
        r_c = (pts[0] + pts[3]) / 2          # person's right eye (image left)
        l_c = (pts[6] + pts[9]) / 2          # person's left eye (image right)
        roll = np.arctan2(l_c[1] - r_c[1], l_c[0] - r_c[0])
        span = (np.linalg.norm(pts[0] - pts[3]) + np.linalg.norm(pts[6] - pts[9])) / 2
        rgb = np.asarray(Image.open(os.path.join(orig_dir, day, fname)).convert("RGB")).astype(np.int32)
        gray = ((rgb[..., 0] * 299 + rgb[..., 1] * 587 + rgb[..., 2] * 114 + 500) // 1000).astype(np.uint8)
        center = r_c if side == "right" else l_c
        for sp in spans:
            browser_imgs[sp].append(equalize(crop_eye(gray, center[0], center[1], roll, span / sp, side == "right")))

    official = np.stack(official)
    gazes = np.asarray(gazes, np.float32)
    poses = np.asarray(poses, np.float32)

    def corr(a, b):
        a = a.reshape(len(a), -1).astype(np.float64)
        b = b.reshape(len(b), -1).astype(np.float64)
        a -= a.mean(1, keepdims=True)
        b -= b.mean(1, keepdims=True)
        return float(np.mean((a * b).sum(1) / np.sqrt((a * a).sum(1) * (b * b).sum(1))))

    corrs = {sp: corr(np.stack(browser_imgs[sp]), official) for sp in spans}
    best = max(corrs, key=corrs.get)
    print("pixel correlation with official patches by corner span:", corrs, "-> best", best)

    # CNN trained without p00 (same recipe and seed as the LOSO fold)
    d = np.load(os.path.join(HERE, "cache", "mpiigaze_eval.npz"))
    tr = d["subject"].astype(int) != s_idx
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    ckpt = os.path.join(HERE, "cache", "fold_p00.pt")
    if os.path.exists(ckpt):
        from train import GazeCNN
        model = GazeCNN().to(device)
        model.load_state_dict(torch.load(ckpt, map_location=device))
        model.eval()
    else:
        model = train_cnn(d["images"][tr], d["pose"][tr], d["gaze"][tr], 8, device, seed=s_idx, log_prefix="[p00 fold] ")
        torch.save(model.state_dict(), ckpt)

    err_off = angular_error_deg(predict(model, official, poses, device), gazes)
    res = {"subject": subject, "samples": len(rows), "pixel_corr_by_span": corrs, "chosen_span_px": best,
           "cnn_error_official_patches_deg": float(err_off.mean())}
    for sp in spans:
        e = angular_error_deg(predict(model, np.stack(browser_imgs[sp]), poses, device), gazes)
        res[f"cnn_error_browser_crops_span{sp}_deg"] = float(e.mean())
    print(json.dumps(res, indent=2))
    with open(os.path.join(HERE, "alignment_check.json"), "w") as f:
        json.dump(res, f, indent=2)

    # visual: official (top) vs browser-style crop (bottom) for 8 samples
    pick = np.linspace(0, len(rows) - 1, 8).astype(int)
    top = np.concatenate([official[k] for k in pick], 1)
    bot = np.concatenate([browser_imgs[best][k] for k in pick], 1)
    grid = np.concatenate([top, np.full((4, top.shape[1]), 255, np.uint8), bot], 0)
    Image.fromarray(grid).resize((grid.shape[1] * 3, grid.shape[0] * 3), Image.NEAREST).save(
        os.path.join(HERE, "alignment_check.png"))


if __name__ == "__main__":
    main()
