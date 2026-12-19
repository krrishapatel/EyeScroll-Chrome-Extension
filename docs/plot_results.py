"""Chart training/results.json: mean angular error per held-out person (leave-one-subject-out, MPIIGaze).

    python docs/plot_results.py   # needs matplotlib; writes docs/results.png
"""
import json
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

root = Path(__file__).resolve().parent.parent
r = json.loads((root / "training/results.json").read_text())
subs = r["per_subject"]
names = [s["subject"] for s in subs]
series = [("mean gaze", "mean_gaze", "#c4c8cf"), ("ridge on pixels + head pose", "pixel_ridge", "#9db8e8"), ("CNN", "cnn", "#2f6fdb")]
fig, ax = plt.subplots(figsize=(9, 3.6), dpi=150)
w = 0.27
for i, (label, key, color) in enumerate(series):
    ax.bar([j + (i - 1) * w for j in range(len(subs))], [s[key] for s in subs], w, label=label, color=color)
summ = r["summary"]
ax.axhline(summ["cnn"]["mean_deg"], color="#2f6fdb", linestyle="--", linewidth=1)
ax.text(-0.75, summ["cnn"]["mean_deg"] + 0.25, f"CNN mean {summ['cnn']['mean_deg']:.2f}°", color="#2f6fdb", fontsize=8, ha="left",
        bbox=dict(facecolor="white", edgecolor="none", pad=1))
ax.set_xlim(-0.8, len(subs) - 0.4)
ax.set_xticks(range(len(subs)), names, fontsize=8)
ax.set_ylabel("mean angular error (°)")
ax.set_title("Gaze error on each person, with that person held out of training")
ax.spines[["top", "right"]].set_visible(False)
ax.legend(frameon=False, ncols=3, fontsize=8, loc="upper left")
ax.set_ylim(0, max(s["mean_gaze"] for s in subs) * 1.25)
fig.tight_layout()
fig.savefig(root / "docs/results.png")
