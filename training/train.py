"""Train and evaluate the EyeScroll gaze CNN on MPIIGaze.

Protocol: leave-one-subject-out (LOSO) over the 15 MPIIGaze subjects, using the
official evaluation subset (3,000 eye patches per subject). For every fold the
model never sees any image of the held-out person. We report mean angular error
in degrees, averaged over the 15 held-out subjects, for:

  * mean-gaze baseline   predict the training-set mean (pitch, yaw)
  * head-pose ridge      linear model on head pose only
  * pixel ridge          linear model on 18x30 downsampled pixels + head pose
  * CNN                  the model shipped in the extension

After LOSO, a final model is trained on all 15 subjects with the same recipe
and exported to ONNX (extension/models/gaze_cnn.onnx). Its expected error on
a new person is the LOSO number; it has no held-out score of its own.

Usage:
  python training/train.py                 # full LOSO + final export
  python training/train.py --folds 0 1     # quick check on two folds
"""
import argparse
import json
import math
import os
import time

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)


# ----------------------------------------------------------------- metrics --
def angles_to_vec(a):
    pitch, yaw = a[:, 0], a[:, 1]
    return np.stack([-np.cos(pitch) * np.sin(yaw), -np.sin(pitch), -np.cos(pitch) * np.cos(yaw)], 1)


def angular_error_deg(pred, gt):
    p, g = angles_to_vec(pred), angles_to_vec(gt)
    cos = np.clip((p * g).sum(1) / (np.linalg.norm(p, axis=1) * np.linalg.norm(g, axis=1)), -1, 1)
    return np.degrees(np.arccos(cos))


# ------------------------------------------------------------------- model --
class GazeCNN(nn.Module):
    """Input: eye patch (N,1,36,60) in [0,1] + head pose (N,2) radians.
    Output: gaze (pitch, yaw) radians in the normalized camera space."""

    def __init__(self):
        super().__init__()

        def block(cin, cout):
            return [nn.Conv2d(cin, cout, 3, padding=1, bias=False), nn.BatchNorm2d(cout), nn.ReLU(inplace=True)]

        self.features = nn.Sequential(
            *block(1, 24), nn.MaxPool2d(2),                     # 18x30
            *block(24, 48), *block(48, 48), nn.MaxPool2d(2),    # 9x15
            *block(48, 96), nn.MaxPool2d(2),                    # 4x7
        )
        self.fc1 = nn.Linear(96 * 4 * 7, 64)
        self.drop = nn.Dropout(0.2)
        self.fc2 = nn.Linear(64 + 2, 2)

    def forward(self, eyes, head_pose):
        x = self.features(eyes - 0.5)
        x = self.drop(F.relu(self.fc1(x.flatten(1))))
        return self.fc2(torch.cat([x, head_pose], 1))


def augment(x, gen):
    """Webcam-style augmentation on a (N,1,36,60) batch in [0,1]: small shift /
    scale / roll (eye crops in the browser are aligned from landmarks, so they
    are never pixel-exact), blur, noise, and contrast changes."""
    n = x.shape[0]
    dev = x.device
    r = lambda lo, hi: (torch.rand(n, device=dev, generator=gen) * (hi - lo) + lo)
    s = r(0.88, 1.12)
    ang = r(-3, 3) * math.pi / 180
    tx, ty = r(-0.08, 0.08), r(-0.08, 0.08)
    theta = torch.zeros(n, 2, 3, device=dev)
    theta[:, 0, 0] = s * torch.cos(ang)
    theta[:, 0, 1] = -s * torch.sin(ang) * 36 / 60
    theta[:, 1, 0] = s * torch.sin(ang) * 60 / 36
    theta[:, 1, 1] = s * torch.cos(ang)
    theta[:, 0, 2], theta[:, 1, 2] = tx, ty
    grid = F.affine_grid(theta, x.shape, align_corners=False)
    x = F.grid_sample(x, grid, padding_mode="border", align_corners=False)
    # blur half the batch with a 3x3 box-ish kernel
    k = torch.tensor([[1, 2, 1], [2, 4, 2], [1, 2, 1]], device=dev, dtype=x.dtype).view(1, 1, 3, 3) / 16
    blurred = F.conv2d(F.pad(x, (1, 1, 1, 1), mode="replicate"), k)
    m = (torch.rand(n, 1, 1, 1, device=dev, generator=gen) < 0.5).to(x.dtype)
    x = m * blurred + (1 - m) * x
    # contrast / brightness / noise
    c = r(0.8, 1.2).view(n, 1, 1, 1)
    b = r(-0.08, 0.08).view(n, 1, 1, 1)
    x = (x - 0.5) * c + 0.5 + b
    x = x + torch.randn(x.shape, device=dev, generator=gen) * 0.02
    return x.clamp(0, 1)


def train_cnn(imgs, pose, gaze, epochs, device, seed, log_prefix=""):
    torch.manual_seed(seed)
    gen = torch.Generator(device=device).manual_seed(seed)
    model = GazeCNN().to(device)
    X = torch.from_numpy(imgs).to(device).float().div_(255).unsqueeze(1)
    P = torch.from_numpy(pose).to(device)
    Y = torch.from_numpy(gaze).to(device)
    bs = 256
    steps = epochs * math.ceil(len(X) / bs)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=steps, pct_start=0.15)
    model.train()
    t_start = time.time()
    for ep in range(epochs):
        perm = torch.randperm(len(X), device=device, generator=gen)
        tot = 0.0
        for i in range(0, len(X), bs):
            idx = perm[i:i + bs]
            out = model(augment(X[idx], gen), P[idx])
            loss = F.l1_loss(out, Y[idx])
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
            tot += loss.item() * len(idx)
        print(f"{log_prefix}epoch {ep + 1}/{epochs} L1 {tot / len(X):.4f} rad ({time.time() - t_start:.0f}s)", flush=True)
    model.eval()
    return model


@torch.no_grad()
def predict(model, imgs, pose, device):
    X = torch.from_numpy(imgs).to(device).float().div_(255).unsqueeze(1)
    P = torch.from_numpy(pose).to(device)
    out = [model(X[i:i + 1024], P[i:i + 1024]).cpu().numpy() for i in range(0, len(X), 1024)]
    return np.concatenate(out)


# --------------------------------------------------------------- baselines --
def ridge_fit(A, y, alpha):
    mu, sd = A.mean(0), A.std(0) + 1e-6
    Z = (A - mu) / sd
    Z1 = np.hstack([Z, np.ones((len(Z), 1))])
    reg = alpha * np.eye(Z1.shape[1])
    reg[-1, -1] = 0
    W = np.linalg.solve(Z1.T @ Z1 + reg, Z1.T @ y)
    return lambda B: np.hstack([(B - mu) / sd, np.ones((len(B), 1))]) @ W


def pixel_features(imgs, pose):
    t = torch.from_numpy(imgs).float().unsqueeze(1) / 255
    small = F.avg_pool2d(t, 2).flatten(1).numpy()  # 18x30 = 540
    return np.hstack([small, pose])


def ridge_with_inner_val(A_tr, y_tr, subj_tr, A_te):
    """Pick alpha on one held-out *training* subject, refit on all training subjects."""
    val_s = np.unique(subj_tr)[-1]
    vm = subj_tr == val_s
    best = None
    for alpha in [1e-1, 1, 10, 100, 1e3, 1e4, 1e5, 1e6]:
        f = ridge_fit(A_tr[~vm], y_tr[~vm], alpha)
        err = angular_error_deg(f(A_tr[vm]), y_tr[vm]).mean()
        if best is None or err < best[0]:
            best = (err, alpha)
    return ridge_fit(A_tr, y_tr, best[1])(A_te), best[1]


# -------------------------------------------------------------------- main --
def export_onnx(model, path):
    model = model.cpu().eval()
    eyes = torch.rand(2, 1, 36, 60)
    pose = torch.zeros(2, 2)
    torch.onnx.export(model, (eyes, pose), path, input_names=["eyes", "head_pose"], output_names=["gaze"],
                      dynamic_axes={"eyes": {0: "n"}, "head_pose": {0: "n"}, "gaze": {0: "n"}},
                      opset_version=17, dynamo=False)
    import onnxruntime as ort
    sess = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
    e = np.random.rand(8, 1, 36, 60).astype(np.float32)
    p = (np.random.randn(8, 2) * 0.1).astype(np.float32)
    ref = model(torch.from_numpy(e), torch.from_numpy(p)).detach().numpy()
    got = sess.run(None, {"eyes": e, "head_pose": p})[0]
    return float(np.abs(ref - got).max())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=os.path.join(HERE, "cache", "mpiigaze_eval.npz"))
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--folds", type=int, nargs="*", default=list(range(15)))
    ap.add_argument("--no-final", action="store_true")
    ap.add_argument("--baselines-only", action="store_true",
                    help="recompute the baselines and merge them into an existing results file")
    ap.add_argument("--out", default=os.path.join(HERE, "results.json"))
    args = ap.parse_args()

    device = "mps" if torch.backends.mps.is_available() else ("cuda" if torch.cuda.is_available() else "cpu")
    d = np.load(args.cache)
    imgs, gaze, pose, subj = d["images"], d["gaze"], d["pose"], d["subject"].astype(int)
    print(f"{len(imgs)} samples, {len(np.unique(subj))} subjects, device={device}")

    if args.baselines_only:
        with open(args.out) as f:
            result = json.load(f)
        for row in result["per_subject"]:
            s = int(row["subject"][1:])
            tr, te = subj != s, subj == s
            mean_pred = np.repeat(gaze[tr].mean(0, keepdims=True), te.sum(), 0)
            pose_pred, a_pose = ridge_with_inner_val(pose[tr], gaze[tr], subj[tr], pose[te])
            pix_pred, a_pix = ridge_with_inner_val(pixel_features(imgs[tr], pose[tr]), gaze[tr], subj[tr],
                                                   pixel_features(imgs[te], pose[te]))
            row.update({"mean_gaze": float(angular_error_deg(mean_pred, gaze[te]).mean()),
                        "head_pose_ridge": float(angular_error_deg(pose_pred, gaze[te]).mean()),
                        "pixel_ridge": float(angular_error_deg(pix_pred, gaze[te]).mean()),
                        "ridge_alpha_pose": a_pose, "ridge_alpha_pixels": a_pix})
            print(row["subject"], row["pixel_ridge"], a_pix, flush=True)
        rows = result["per_subject"]
        for k in ["mean_gaze", "head_pose_ridge", "pixel_ridge", "cnn"]:
            result["summary"][k] = {"mean_deg": float(np.mean([r[k] for r in rows])),
                                    "std_over_subjects_deg": float(np.std([r[k] for r in rows]))}
        print(json.dumps(result["summary"], indent=2))
        with open(args.out, "w") as f:
            json.dump(result, f, indent=2)
        return

    rows = []
    t0 = time.time()
    for s in args.folds:
        tr, te = subj != s, subj == s
        mean_pred = np.repeat(gaze[tr].mean(0, keepdims=True), te.sum(), 0)
        pose_pred, a_pose = ridge_with_inner_val(pose[tr], gaze[tr], subj[tr], pose[te])
        pix_pred, a_pix = ridge_with_inner_val(pixel_features(imgs[tr], pose[tr]), gaze[tr], subj[tr],
                                               pixel_features(imgs[te], pose[te]))
        ft = time.time()
        model = train_cnn(imgs[tr], pose[tr], gaze[tr], args.epochs, device, seed=s, log_prefix=f"[p{s:02d}] ")
        cnn_pred = predict(model, imgs[te], pose[te], device)
        row = {
            "subject": f"p{s:02d}",
            "n_test": int(te.sum()),
            "mean_gaze": float(angular_error_deg(mean_pred, gaze[te]).mean()),
            "head_pose_ridge": float(angular_error_deg(pose_pred, gaze[te]).mean()),
            "pixel_ridge": float(angular_error_deg(pix_pred, gaze[te]).mean()),
            "cnn": float(angular_error_deg(cnn_pred, gaze[te]).mean()),
            "ridge_alpha_pose": a_pose, "ridge_alpha_pixels": a_pix,
            "cnn_train_seconds": round(time.time() - ft, 1),
        }
        rows.append(row)
        print(json.dumps(row), flush=True)

    keys = ["mean_gaze", "head_pose_ridge", "pixel_ridge", "cnn"]
    summary = {k: {"mean_deg": float(np.mean([r[k] for r in rows])),
                   "std_over_subjects_deg": float(np.std([r[k] for r in rows]))} for k in keys}
    result = {
        "protocol": "MPIIGaze evaluation subset, leave-one-subject-out, mean angular error (deg)",
        "folds": len(rows), "epochs": args.epochs, "device": device,
        "loso_seconds": round(time.time() - t0, 1),
        "summary": summary, "per_subject": rows,
    }

    if not args.no_final:
        ft = time.time()
        model = train_cnn(imgs, pose, gaze, args.epochs, device, seed=100, log_prefix="[final] ")
        os.makedirs(os.path.join(REPO, "models"), exist_ok=True)
        path = os.path.join(REPO, "models", "gaze_cnn.onnx")
        torch.save(model.state_dict(), os.path.join(HERE, "gaze_cnn.pt"))
        diff = export_onnx(model, path)
        result["final_model"] = {
            "trained_on": "all 15 subjects (no held-out score; use the LOSO mean above)",
            "train_seconds": round(time.time() - ft, 1),
            "params": int(sum(p.numel() for p in model.parameters())),
            "onnx_path": os.path.relpath(path, REPO),
            "onnx_bytes": os.path.getsize(path),
            "onnx_vs_torch_max_abs_diff_rad": diff,
        }

    print(json.dumps(result["summary"], indent=2))
    with open(args.out, "w") as f:
        json.dump(result, f, indent=2)
    print("wrote", args.out)


if __name__ == "__main__":
    main()
