"""Build the 9:16 Reels soundtrack from the film master.

Each shot in src/reels_cut.json plays the master soundtrack from the same world time as
its picture (score and world sound stay in sync with what is on screen). Cuts get short
equal-power crossfades; the whole reel gets the picture's fade in and fade out.

usage: python export/reels_audio.py [master.wav] [out.wav]
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parent.parent
master_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "audio" / "master_soundtrack.wav"
out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "audio" / "reels_soundtrack.wav"
cut = json.loads((ROOT / "src" / "reels_cut.json").read_text())

sr, data = wavfile.read(master_path)
if data.dtype == np.int16:
    x = data.astype(np.float64) / 32768.0
elif data.dtype == np.int32:  # 24-bit PCM is read left-justified into int32
    x = data.astype(np.float64) / 2147483648.0
else:
    x = data.astype(np.float64)
if x.ndim == 1:
    x = x[:, None]

dur = float(cut["duration"])
xf = float(cut.get("audioCrossfade", 0.35))
n_out = int(round(dur * sr))
y = np.zeros((n_out, x.shape[1]))
shots = cut["shots"]

for i, s in enumerate(shots):
    head = xf / 2 if i > 0 else 0.0
    tail = xf / 2 if i < len(shots) - 1 else 0.0
    r0, r1 = s["start"] - head, s["end"] + tail
    w0 = s["world"] - head
    a, n = int(round(r0 * sr)), int(round((r1 - r0) * sr))
    src0 = int(round(w0 * sr))
    seg = np.zeros((n, x.shape[1]))
    lo, hi = max(0, src0), min(x.shape[0], src0 + n)
    if hi > lo:
        seg[lo - src0:hi - src0] = x[lo:hi]
    g = np.ones(n)
    k = int(round(xf * sr))
    if head > 0:
        g[:k] = np.sin(0.5 * np.pi * np.arange(k) / k)
    if tail > 0:
        g[-k:] = np.cos(0.5 * np.pi * np.arange(1, k + 1) / k)
    a0, a1 = max(0, a), min(n_out, a + n)
    y[a0:a1] += (seg * g[:, None])[a0 - a:a1 - a]

t = np.arange(n_out) / sr
def smooth(u):
    u = np.clip(u, 0.0, 1.0)
    return u * u * (3 - 2 * u)
env = smooth(t / cut["fadeIn"]) * (1.0 - smooth((t - (dur - cut["fadeOut"])) / cut["fadeOut"]))
y *= env[:, None]

peak = float(np.max(np.abs(y))) if y.size else 0.0
ceiling = 10 ** (-1.5 / 20)
if peak > ceiling:
    y *= ceiling / peak
wavfile.write(out_path, sr, y.astype(np.float32))
print(f"reels audio: {out_path} {dur:.3f}s {sr} Hz {y.shape[1]} ch, {len(shots)} shots, "
      f"crossfade {xf:.2f}s, peak {20 * np.log10(max(peak, 1e-9)):.2f} dBFS")
