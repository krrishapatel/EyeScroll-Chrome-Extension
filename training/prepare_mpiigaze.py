"""Build a compact cache of the MPIIGaze evaluation subset.

Reads the 45,000 samples (15 subjects x 3,000 eyes) listed in
`Evaluation Subset/sample list for eye image/pXX.txt` from the normalized
.mat files. Right eyes are flipped horizontally (and their yaw negated) so every
sample looks like a left eye; this is the protocol from Zhang et al. (CVPR 2015).

Output: training/cache/mpiigaze_eval.npz with
  images  uint8  (N, 36, 60)   histogram-equalized grayscale eye patches
  gaze    float32 (N, 2)       (pitch, yaw) in radians, normalized camera space
  pose    float32 (N, 2)       head (pitch, yaw) in radians, normalized camera space
  subject int8   (N,)          0..14
"""
import argparse
import os

import numpy as np
import scipy.io as sio


def rodrigues(v):
    v = np.asarray(v, dtype=np.float64)
    theta = np.linalg.norm(v)
    if theta < 1e-12:
        return np.eye(3)
    k = v / theta
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + np.sin(theta) * K + (1 - np.cos(theta)) * K @ K


def pose_to_angles(rvec):
    z = rodrigues(rvec)[:, 2]
    return np.array([np.arcsin(z[1]), np.arctan2(z[0], z[2])])


def gaze_to_angles(g):
    x, y, z = g / np.linalg.norm(g)
    return np.array([np.arcsin(-y), np.arctan2(-x, -z)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.join(os.path.dirname(__file__), "data", "MPIIGaze"))
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "cache", "mpiigaze_eval.npz"))
    args = ap.parse_args()

    lists = os.path.join(args.root, "Evaluation Subset", "sample list for eye image")
    images, gazes, poses, subjects = [], [], [], []
    for s in range(15):
        pid = f"p{s:02d}"
        with open(os.path.join(lists, pid + ".txt")) as f:
            rows = [line.split() for line in f if line.strip()]
        days = sorted({r[0].split("/")[0] for r in rows})
        mats = {}
        for day in days:
            m = sio.loadmat(os.path.join(args.root, "Data", "Normalized", pid, day + ".mat"),
                            struct_as_record=False, squeeze_me=True)
            names = [str(n) for n in np.atleast_1d(m["filenames"])]
            mats[day] = (m["data"], {n: i for i, n in enumerate(names)})
        for path, side in rows:
            day, fname = path.split("/")
            data, index = mats[day]
            i = index[fname]
            eye = getattr(data, side)
            img = (eye.image if eye.image.ndim == 3 else eye.image[None])[i]
            gaze = gaze_to_angles(np.atleast_2d(eye.gaze)[i])
            pose = pose_to_angles(np.atleast_2d(eye.pose)[i])
            if side == "right":
                img = img[:, ::-1]
                gaze = gaze * np.array([1, -1])
                pose = pose * np.array([1, -1])
            images.append(np.ascontiguousarray(img, dtype=np.uint8))
            gazes.append(gaze)
            poses.append(pose)
            subjects.append(s)
        print(pid, len(rows), "samples")

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    np.savez_compressed(args.out,
                        images=np.stack(images),
                        gaze=np.asarray(gazes, np.float32),
                        pose=np.asarray(poses, np.float32),
                        subject=np.asarray(subjects, np.int8))
    print("wrote", args.out, len(images), "samples")


if __name__ == "__main__":
    main()
