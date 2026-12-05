#!/usr/bin/python3
"""
Bespoke 3-Stem Cinema Soundtrack Synthesizer — "The Pelican's Evening Round"
============================================================================
Renders a 90.0-second, 48 kHz / 24-bit stereo cinema master at:
  audio/master_soundtrack.wav
and individual broadcast stems at:
  audio/stems/stem1_score.wav   (Warm Organic Cinema Score — Ghibli / Shinkai inspired)
  audio/stems/stem2_foley.wav   (Frame-Accurate Spatial World Foley)
  audio/stems/stem3_bass.wav    (Warm Low-End Contrabass & Sub Foundation)

Optional override:
  If audio/score_stem.wav exists (and --force-synth is not passed), it is
  cleanly loaded and used as Stem 1.

Strict sonic aesthetic:
  - ZERO raw sawtooth drones, ZERO tinny FM organs, ZERO static held chords.
  - Physically modeled felt piano, concert harp, micro-detuned formant-sculpted
    bowed string ensemble (violin/viola/cello), warm French horn & woodwind swells,
    and Karplus-Strong / oshide-ornamented plucked koto.
  - 4.5-second decorrelated stereo concert-hall / open-air convolution reverb
    (air-damped > 4.5 kHz, high-passed > 140 Hz) + gentle analog tape warmth.
  - Broadcast mastering: mono-centered bass < 75 Hz, 28 Hz rumble HPF,
    -2.5 dB low-mid carve (250-350 Hz), +1.5 dB 10 kHz air sheen, gentle glue
    compression, and 4x-oversampled true-peak ceiling <= -1.0 dBTP calibrated
    to EBU R128 Integrated Loudness -14.0 +/- 1.5 LUFS & LRA >= 8.0 LU.
"""

from __future__ import annotations

import argparse
import math
import os
import struct
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

import numpy as np
from scipy import signal
from scipy.io import wavfile

# ---------------------------------------------------------------------------
# Global Master Constants
# ---------------------------------------------------------------------------

SR = 48000
DURATION_SEC = 90.0
N_SAMPLES = int(round(SR * DURATION_SEC))  # 4,320,000 samples exactly

ROOT_DIR = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT_DIR / "audio"
STEMS_DIR = AUDIO_DIR / "stems"
MASTER_PATH = AUDIO_DIR / "master_soundtrack.wav"
SCORE_OVERRIDE_PATH = AUDIO_DIR / "score_stem.wav"
FOLEY_LIFT_DB = 2.75  # world-sound stem lift over the score (+2.5..3 dB brief)

# Note-name to Hz helper (A4 = 440 Hz)
_SEMITONE_MAP = {
    "C": -9, "C#": -8, "Db": -8,
    "D": -7, "D#": -6, "Eb": -6,
    "E": -5,
    "F": -4, "F#": -3, "Gb": -3,
    "G": -2, "G#": -1, "Ab": -1,
    "A": 0,  "A#": 1,  "Bb": 1,
    "B": 2,
}


def note_hz(name: str) -> float:
    """Convert pitch name like 'D4', 'F#3', 'Eb5' to frequency in Hz."""
    if len(name) >= 3 and name[1] in ("#", "b"):
        pitch, octave = name[:2], int(name[2:])
    else:
        pitch, octave = name[0], int(name[1:])
    semi = _SEMITONE_MAP[pitch] + (octave - 4) * 12
    return 440.0 * (2.0 ** (semi / 12.0))


# ---------------------------------------------------------------------------
# Stereo Panning, Buffer Mixing, & Biquad EQ Utilities
# ---------------------------------------------------------------------------

def pan_gains(pan: float) -> Tuple[float, float]:
    """Constant-power stereo pan law (-1.0 left .. +1.0 right)."""
    p = float(np.clip(pan, -1.0, 1.0))
    angle = (p + 1.0) * (math.pi * 0.25)
    return math.cos(angle), math.sin(angle)


def add_mono_panned(
    buf: np.ndarray,
    mono: np.ndarray,
    start_sec: float,
    pan: float = 0.0,
    gain: float = 1.0,
) -> None:
    """Accumulate a mono signal into stereo buffer [N, 2] at start_sec."""
    idx0 = int(round(start_sec * SR))
    n = len(mono)
    if idx0 >= len(buf) or idx0 + n <= 0 or n == 0:
        return
    src0 = max(0, -idx0)
    dst0 = max(0, idx0)
    count = min(n - src0, len(buf) - dst0)
    if count <= 0:
        return
    gl, gr = pan_gains(pan)
    seg = mono[src0:src0 + count]
    buf[dst0:dst0 + count, 0] += seg * (gain * gl)
    buf[dst0:dst0 + count, 1] += seg * (gain * gr)


def add_stereo(
    buf: np.ndarray,
    stereo: np.ndarray,
    start_sec: float,
    gain: float = 1.0,
) -> None:
    """Accumulate a stereo signal [M, 2] into stereo buffer [N, 2]."""
    idx0 = int(round(start_sec * SR))
    n = stereo.shape[0]
    if idx0 >= len(buf) or idx0 + n <= 0 or n == 0:
        return
    src0 = max(0, -idx0)
    dst0 = max(0, idx0)
    count = min(n - src0, len(buf) - dst0)
    if count <= 0:
        return
    buf[dst0:dst0 + count] += stereo[src0:src0 + count] * gain


def rbj_peaking_sos(freq: float, q: float, gain_db: float, fs: int = SR) -> np.ndarray:
    """Audio EQ Cookbook peaking filter as single SOS row."""
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq / fs
    alpha = math.sin(w0) / (2.0 * q)
    cos_w0 = math.cos(w0)
    b0 = 1.0 + alpha * a
    b1 = -2.0 * cos_w0
    b2 = 1.0 - alpha * a
    a0 = 1.0 + alpha / a
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha / a
    return np.array([[b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0]], dtype=np.float64)


def rbj_highshelf_sos(freq: float, slope: float, gain_db: float, fs: int = SR) -> np.ndarray:
    """Audio EQ Cookbook high-shelf filter as single SOS row."""
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq / fs
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    alpha = sin_w0 / 2.0 * math.sqrt((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0)
    two_sqrt_a_alpha = 2.0 * math.sqrt(a) * alpha

    b0 = a * ((a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha)
    b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0)
    b2 = a * ((a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha)
    a0 = (a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha
    a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cos_w0)
    a2 = (a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha
    return np.array([[b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0]], dtype=np.float64)


def apply_sos_stereo(stereo: np.ndarray, sos: np.ndarray, zero_phase: bool = False) -> np.ndarray:
    """Apply SOS filter to stereo [N, 2] buffer."""
    out = np.empty_like(stereo)
    fn = signal.sosfiltfilt if zero_phase else signal.sosfilt
    out[:, 0] = fn(sos, stereo[:, 0])
    out[:, 1] = fn(sos, stereo[:, 1])
    return out


def make_pink_noise(n_samples: int, rng: np.random.Generator) -> np.ndarray:
    """Generate smooth pink-spectrum noise via spectral 1/sqrt(f) shaping."""
    white = rng.standard_normal(n_samples)
    spec = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(n_samples, d=1.0 / SR)
    scale = np.ones_like(freqs)
    nz = freqs > 20.0
    scale[nz] = 1.0 / np.sqrt(freqs[nz] / 20.0)
    scale[0] = 0.0
    pink = np.fft.irfft(spec * scale, n=n_samples)
    pink /= max(1e-9, np.std(pink))
    return pink


def smoothstep_arr(x: np.ndarray, edge0: float, edge1: float) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-9, edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def envelope_piecewise(t: np.ndarray, knots: Sequence[Tuple[float, float]]) -> np.ndarray:
    """Smooth cosine-interpolated automation envelope from (time_sec, value) knots."""
    out = np.full_like(t, knots[0][1], dtype=np.float64)
    for (t0, v0), (t1, v1) in zip(knots[:-1], knots[1:]):
        mask = (t >= t0) & (t < t1)
        if np.any(mask):
            u = (t[mask] - t0) / max(1e-9, t1 - t0)
            s = 0.5 - 0.5 * np.cos(math.pi * u)
            out[mask] = v0 + (v1 - v0) * s
    out[t >= knots[-1][0]] = knots[-1][1]
    return out


# ---------------------------------------------------------------------------
# True 24-bit PCM Stereo WAV Writer (with gentle TPDF LSB dither)
# ---------------------------------------------------------------------------

def write_wav_24bit(path: Path, stereo: np.ndarray, sample_rate: int = SR, seed: int = 9001) -> None:
    """Write floating-point stereo [-1, 1] array to standard 24-bit pcm_s24le WAV."""
    path.parent.mkdir(parents=True, exist_ok=True)
    data = np.asarray(stereo, dtype=np.float64)
    if data.ndim == 1:
        data = np.stack([data, data], axis=1)
    n_frames, n_channels = data.shape
    assert n_channels == 2, f"Expected stereo [N, 2], got {data.shape}"

    rng = np.random.default_rng(seed)
    # 1-LSB triangular PDF dither before 24-bit quantization
    dither = (rng.uniform(-0.5, 0.5, data.shape) + rng.uniform(-0.5, 0.5, data.shape))
    scaled = np.round(data * 8388607.0 + dither)
    clipped = np.clip(scaled, -8388608.0, 8388607.0).astype(np.int32)

    # Interleave and pack lower 3 little-endian bytes of each int32
    interleaved = clipped.reshape(-1)
    pcm_bytes = interleaved.view(np.uint8).reshape(-1, 4)[:, :3].tobytes()

    byte_rate = sample_rate * n_channels * 3
    block_align = n_channels * 3
    data_size = len(pcm_bytes)
    riff_size = 36 + data_size

    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        riff_size,
        b"WAVE",
        b"fmt ",
        16,             # PCM chunk size
        1,              # AudioFormat = PCM
        n_channels,
        sample_rate,
        byte_rate,
        block_align,
        24,             # BitsPerSample
        b"data",
        data_size,
    )
    with open(path, "wb") as f:
        f.write(header)
        f.write(pcm_bytes)


# ---------------------------------------------------------------------------
# 4.5-Second Realistic Stereo Concert Hall / Open-Air Convolution Reverb
# ---------------------------------------------------------------------------

def generate_hall_ir(duration_sec: float = 4.5, seed: int = 2026) -> np.ndarray:
    """
    Generate a lush, decorrelated 4.5-second stereo impulse response:
    - 18 realistic early reflections (12-88 ms)
    - Multi-band frequency-dependent diffuse tail (longer low-mids, air-damped > 4.5 kHz)
    - Cleanly high-passed above 140 Hz so low-end never muddies
    """
    rng = np.random.default_rng(seed)
    n = int(round(duration_sec * SR))
    t = np.arange(n, dtype=np.float64) / SR
    ir = np.zeros((n, 2), dtype=np.float64)

    # 1. Early reflections (warm open hall / wooden eaves)
    er_times_ms = [
        13.2, 18.7, 23.4, 29.1, 34.8, 41.2, 47.6, 53.9,
        60.5, 66.8, 72.4, 79.1, 86.3, 94.0, 102.5, 111.8
    ]
    for i, ms in enumerate(er_times_ms):
        idx = int(round(ms * 0.001 * SR))
        if idx >= n:
            continue
        amp = (0.34 / (1.0 + 0.14 * i)) * (1.0 if i % 2 == 0 else -1.0)
        pan = math.sin(i * 1.45) * 0.72
        gl, gr = pan_gains(pan)
        ir[idx, 0] += amp * gl
        ir[idx, 1] += amp * gr

    # 2. Dense decorrelated diffuse tail across 3 air-damped decay bands
    raw_l = rng.standard_normal(n)
    raw_r = rng.standard_normal(n)
    # Mild smooth onset around 35-95 ms so early reflections breathe before the tail blooms
    onset = smoothstep_arr(t, 0.028, 0.115)

    # Band 1: Warm body (140 Hz - 950 Hz), RT60 ~ 4.5s (tau = 4.5 / 6.91 = 0.65s -> wait:
    # exp(-6.9078 * t / RT60) hits -60 dB at t = RT60)
    sos_lo = signal.butter(3, [145.0, 950.0], btype="bandpass", fs=SR, output="sos")
    env_lo = onset * np.exp(-6.9078 * t / 4.45)

    # Band 2: Lush mids (950 Hz - 2900 Hz), RT60 ~ 3.2s
    sos_mid = signal.butter(3, [950.0, 2900.0], btype="bandpass", fs=SR, output="sos")
    env_mid = onset * np.exp(-6.9078 * t / 3.25)

    # Band 3: Silky air (2900 Hz - 4500 Hz), RT60 ~ 1.8s (air-damped!)
    sos_hi = signal.butter(3, [2900.0, 4450.0], btype="bandpass", fs=SR, output="sos")
    env_hi = onset * np.exp(-6.9078 * t / 1.85)

    tail_l = (
        0.58 * signal.sosfilt(sos_lo, raw_l) * env_lo
        + 0.42 * signal.sosfilt(sos_mid, raw_l) * env_mid
        + 0.18 * signal.sosfilt(sos_hi, raw_l) * env_hi
    )
    tail_r = (
        0.58 * signal.sosfilt(sos_lo, raw_r) * env_lo
        + 0.42 * signal.sosfilt(sos_mid, raw_r) * env_mid
        + 0.18 * signal.sosfilt(sos_hi, raw_r) * env_hi
    )

    # Gentle cross-diffusion (18%) for cohesive cinema hall stereo glue
    ir[:, 0] += 0.24 * (0.86 * tail_l + 0.14 * tail_r)
    ir[:, 1] += 0.24 * (0.86 * tail_r + 0.14 * tail_l)

    # Strict high-pass > 140 Hz and air-damping low-pass < 4.5 kHz on full IR
    sos_hp = signal.butter(3, 140.0, btype="highpass", fs=SR, output="sos")
    sos_lp = signal.butter(3, 4500.0, btype="lowpass", fs=SR, output="sos")
    ir = apply_sos_stereo(ir, sos_hp)
    ir = apply_sos_stereo(ir, sos_lp)

    # Smooth fade-out on final 0.35s of IR
    fade_n = int(round(0.35 * SR))
    ir[-fade_n:, :] *= np.linspace(1.0, 0.0, fade_n)[:, None] ** 2

    # Normalize IR energy so wet send levels are predictable and musical
    energy = math.sqrt(float(np.mean(np.sum(ir ** 2, axis=0))))
    if energy > 1e-9:
        ir /= energy
    return ir


def convolve_stereo(stereo: np.ndarray, ir: np.ndarray) -> np.ndarray:
    """Fast FFT stereo convolution preserving exact input length."""
    n = stereo.shape[0]
    out = np.empty_like(stereo)
    out[:, 0] = signal.fftconvolve(stereo[:, 0], ir[:, 0], mode="full")[:n]
    out[:, 1] = signal.fftconvolve(stereo[:, 1], ir[:, 1], mode="full")[:n]
    return out


# ---------------------------------------------------------------------------
# STEM 1 — ORGANIC ACOUSTIC INSTRUMENT SYNTHESIZERS (ZERO GENERIC PATCHES)
# ---------------------------------------------------------------------------

def synth_felt_piano_note(
    freq: float,
    dur: float,
    vel: float,
    rng: np.random.Generator,
    sustain_tail: float = 2.2,
) -> np.ndarray:
    """
    Intimate Nils Frahm / Joe Hisaishi felt piano:
    - 3 micro-detuned unison strings with grand-piano inharmonicity B
    - Soft felt-damped partial balance (warm woody low-mid, mellow upper harmonics)
    - Tactile muffled felt-hammer onset thump (bandpassed noise burst)
    - Dual-stage natural sustain resonance decay
    """
    total_dur = dur + sustain_tail
    n = int(round(total_dur * SR))
    t = np.arange(n, dtype=np.float64) / SR

    # Piano stiffness inharmonicity coefficient scales mildly with register
    b_inharm = 0.00014 * (freq / 261.63) ** 0.35
    unison_cents = (-0.85, 0.0, 0.92)
    unison_amps = (0.31, 0.38, 0.31)

    # Warm felt-damped partial amplitudes (more fundamental, soft upper overtones)
    brightness = 0.45 + 0.55 * vel
    partial_weights = [
        1.00,
        0.54 * brightness,
        0.25 * brightness,
        0.11 * (brightness ** 1.2),
        0.048 * (brightness ** 1.4),
        0.020 * (brightness ** 1.6),
    ]

    sig = np.zeros(n, dtype=np.float64)
    # Register-dependent base decay time (low notes ring longer, high notes shorter)
    base_tau = np.clip(3.2 * (261.63 / max(65.0, freq)) ** 0.55, 0.85, 5.2)

    for k, w in enumerate(partial_weights, start=1):
        f_k = k * freq * math.sqrt(1.0 + b_inharm * k * k)
        if f_k >= 0.42 * SR:
            break
        # Higher partials decay much faster under soft felt
        tau_prompt = base_tau / (k ** 1.38)
        tau_symp = base_tau * 1.45 / (k ** 1.15)
        decay_env = 0.72 * np.exp(-t / max(0.04, tau_prompt)) + 0.28 * np.exp(-t / max(0.08, tau_symp))

        partial_wave = np.zeros(n, dtype=np.float64)
        for u_cents, u_amp in zip(unison_cents, unison_amps):
            fu = f_k * (2.0 ** (u_cents / 1200.0))
            phase0 = rng.uniform(0.0, 2.0 * math.pi)
            partial_wave += u_amp * np.sin(2.0 * math.pi * fu * t + phase0)

        sig += w * decay_env * partial_wave

    # Soft felt hammer attack (~6.5 ms rounded rise) + gentle damper release after dur
    att = 1.0 - np.exp(-t / 0.0055)
    rel = np.ones(n, dtype=np.float64)
    rel_mask = t > dur
    rel[rel_mask] = np.exp(-(t[rel_mask] - dur) / max(0.35, sustain_tail * 0.42))
    sig *= att * rel

    # Soft muffled felt-hammer thump (organic mechanical intimacy)
    thump_n = min(n, int(0.045 * SR))
    thump_t = np.arange(thump_n, dtype=np.float64) / SR
    thump_noise = rng.standard_normal(thump_n)
    sos_thump = signal.butter(2, [140.0, 620.0], btype="bandpass", fs=SR, output="sos")
    thump = signal.sosfilt(sos_thump, thump_noise) * np.exp(-thump_t / 0.011) * (0.095 * vel)
    sig[:thump_n] += thump

    # Warm felt wood body roll-off above 3.2 kHz
    sos_warm = signal.butter(2, 3100.0, btype="lowpass", fs=SR, output="sos")
    sig = signal.sosfilt(sos_warm, sig)

    # Final safety fade-out on last 25 ms
    tail_f = min(n, int(0.025 * SR))
    sig[-tail_f:] *= np.linspace(1.0, 0.0, tail_f)
    return sig * (0.34 * vel)


def synth_concert_harp_note(
    freq: float,
    vel: float,
    rng: np.random.Generator,
    ring_sec: float = 3.2,
) -> np.ndarray:
    """
    Warm orchestral concert harp pluck:
    - Pluck-position comb spectrum (p = 0.22 for silky round harp resonance)
    - Delicate finger-pluck silk transient
    - Natural shimmering acoustic decay
    """
    n = int(round(ring_sec * SR))
    t = np.arange(n, dtype=np.float64) / SR
    base_tau = np.clip(2.4 * (440.0 / max(110.0, freq)) ** 0.50, 0.75, 3.8)
    pluck_pos = 0.22

    sig = np.zeros(n, dtype=np.float64)
    for k in range(1, 9):
        f_k = k * freq * math.sqrt(1.0 + 0.00008 * k * k)
        if f_k >= 0.42 * SR:
            break
        comb = abs(math.sin(k * math.pi * pluck_pos))
        w = (comb / (k ** 1.18)) * (0.7 + 0.3 * vel)
        tau_k = base_tau / (k ** 1.28)
        phase0 = rng.uniform(0.0, 2.0 * math.pi)
        sig += w * np.exp(-t / max(0.03, tau_k)) * np.sin(2.0 * math.pi * f_k * t + phase0)

    # Soft finger-pluck onset
    att = 1.0 - np.exp(-t / 0.0032)
    sig *= att

    # Subtle fingertip noise transient
    pl_n = min(n, int(0.028 * SR))
    pl_t = np.arange(pl_n, dtype=np.float64) / SR
    sos_pl = signal.butter(2, [650.0, 2400.0], btype="bandpass", fs=SR, output="sos")
    pl = signal.sosfilt(sos_pl, rng.standard_normal(pl_n)) * np.exp(-pl_t / 0.006) * (0.055 * vel)
    sig[:pl_n] += pl

    tail_f = min(n, int(0.04 * SR))
    sig[-tail_f:] *= np.linspace(1.0, 0.0, tail_f)
    return sig * (0.28 * vel)


def synth_bowed_string_note(
    freq: float,
    dur: float,
    vel: float,
    section: str,
    rng: np.random.Generator,
    articulation: str = "legato",
) -> np.ndarray:
    """
    Multi-voice micro-detuned bowed string section (violin / viola / cello / pizz):
    - 3-4 ensemble players with individual micro-detuning, onset humanization,
      and asynchronous delayed 5.2 Hz vibrato
    - Warm wood-body formant filtering (280 Hz / 620 Hz / 1.4 kHz for violin,
      scaled lower for viola and cello) — ZERO harsh sawtooth buzz!
    - Subtle bow-rosin air texture following the expressive bow arc
    """
    if articulation == "pizz":
        # Warm woody pizzicato pluck for Act II Pelican Promenade
        ring = 0.85
        n = int(round(ring * SR))
        t = np.arange(n, dtype=np.float64) / SR
        sig = np.zeros(n, dtype=np.float64)
        for p_idx in range(3):
            det = 2.0 ** (rng.uniform(-4.5, 4.5) / 1200.0)
            onset_shift = int(round(p_idx * 0.006 * SR))
            for k, w in enumerate((1.0, 0.42, 0.16, 0.05), start=1):
                fk = freq * det * k
                tau = (0.34 if section == "cello" else 0.24) / (k ** 1.35)
                wave = w * np.exp(-t / tau) * np.sin(2.0 * math.pi * fk * t + rng.uniform(0, 6.28))
                if onset_shift < n:
                    sig[onset_shift:] += wave[:n - onset_shift] / 3.0
        sig *= (1.0 - np.exp(-t / 0.004))
        sos_pizz = signal.butter(2, 1600.0 if section != "cello" else 950.0, btype="lowpass", fs=SR, output="sos")
        sig = signal.sosfilt(sos_pizz, sig)
        tail_f = min(n, int(0.03 * SR))
        sig[-tail_f:] *= np.linspace(1.0, 0.0, tail_f)
        return sig * (0.30 * vel)

    # Articulation parameters
    if articulation == "spiccato":
        att_sec = 0.032
        rel_sec = 0.16
        vib_depth_cents = 4.0
        n_players = 3
    elif articulation == "solo":
        att_sec = 0.22
        rel_sec = 0.48
        vib_depth_cents = 16.5
        n_players = 2  # Warm doubled lyrical lead cello with organic chorus
    else:  # legato / swell
        att_sec = min(0.52, max(0.18, dur * 0.28))
        rel_sec = min(0.75, max(0.32, dur * 0.26))
        vib_depth_cents = 13.0 if section != "cello" else 11.0
        n_players = 4

    total_dur = dur + rel_sec + 0.08
    n = int(round(total_dur * SR))
    t = np.arange(n, dtype=np.float64) / SR

    # Bowed harmonic weights: warm roll-off (no buzzy high harmonics)
    n_harm = 10 if section == "cello" else 8
    harm_weights = [1.0 / (k ** 1.28) * (1.0 + 0.12 * math.sin(k * 0.9)) for k in range(1, n_harm + 1)]
    if section == "violin":
        harm_weights[1] *= 1.15  # Warm singing 2nd partial

    detune_spread = (-6.5, -2.1, 2.4, 6.8) if n_players == 4 else (-4.2, 0.2, 4.5) if n_players == 3 else (-2.6, 2.6)
    ensemble = np.zeros(n, dtype=np.float64)

    for p_idx in range(n_players):
        cents = detune_spread[p_idx] + rng.uniform(-1.1, 1.1)
        f_base = freq * (2.0 ** (cents / 1200.0))
        jitter = rng.uniform(0.0, 0.028 if articulation != "spiccato" else 0.008)
        tp = np.maximum(0.0, t - jitter)

        # Delayed natural vibrato (~5.2 Hz, individual per player so never robotic)
        vib_rate = 5.15 + rng.uniform(-0.35, 0.35)
        vib_phase = rng.uniform(0.0, 2.0 * math.pi)
        vib_onset = smoothstep_arr(tp, 0.22, 0.85) if articulation != "spiccato" else np.zeros(n)
        vib_ratio = 2.0 ** ((vib_depth_cents * vib_onset * np.sin(2.0 * math.pi * vib_rate * tp + vib_phase)) / 1200.0)

        inst_phase = np.cumsum(2.0 * math.pi * (f_base * vib_ratio) / SR) + rng.uniform(0.0, 2.0 * math.pi)
        player_sig = np.zeros(n, dtype=np.float64)
        for k, w in enumerate(harm_weights, start=1):
            if f_base * k >= 4200.0:
                break
            player_sig += w * np.sin(k * inst_phase)

        # Expressive bow-pressure envelope (messa di voce organic swell)
        att_env = smoothstep_arr(tp, 0.0, att_sec)
        rel_env = 1.0 - smoothstep_arr(tp, dur, dur + rel_sec)
        if articulation == "spiccato":
            arc = np.exp(-tp / max(0.09, dur * 0.65))
        else:
            # Gentle lyrical bloom peaking ~55% through the phrase
            u = np.clip(tp / max(0.1, dur), 0.0, 1.0)
            arc = 0.78 + 0.26 * np.sin(math.pi * (u ** 0.85))
        env = att_env * rel_env * arc

        # Whisper-soft bow rosin breath following envelope
        rosin = rng.standard_normal(n) * (0.012 * vel) * env
        ensemble += (player_sig * env + rosin) / math.sqrt(n_players)

    # Wood-body acoustic formant sculpting (warm orchestral tone, zero synth buzz!)
    if section == "cello":
        f1, f2, f3, lp_cut = 185.0, 440.0, 980.0, 2400.0
    elif section == "viola":
        f1, f2, f3, lp_cut = 250.0, 560.0, 1250.0, 3100.0
    else:  # violin
        f1, f2, f3, lp_cut = 285.0, 620.0, 1420.0, 3750.0

    # Combine warm direct fundamental + wood-body resonant formants
    sos_f1 = signal.butter(2, [max(75.0, f1 * 0.72), f1 * 1.35], btype="bandpass", fs=SR, output="sos")
    sos_f2 = signal.butter(2, [f2 * 0.72, f2 * 1.35], btype="bandpass", fs=SR, output="sos")
    sos_f3 = signal.butter(2, [f3 * 0.72, f3 * 1.35], btype="bandpass", fs=SR, output="sos")
    sos_lp = signal.butter(3, lp_cut, btype="lowpass", fs=SR, output="sos")

    body = (
        0.52 * signal.sosfilt(sos_lp, ensemble)
        + 0.28 * signal.sosfilt(sos_f1, ensemble)
        + 0.24 * signal.sosfilt(sos_f2, ensemble)
        + 0.14 * signal.sosfilt(sos_f3, ensemble)
    )

    # Silky top roll-off & clean clickless tail
    body = signal.sosfilt(sos_lp, body)
    tail_f = min(n, int(0.03 * SR))
    body[-tail_f:] *= np.linspace(1.0, 0.0, tail_f)
    return body * (0.24 * vel)


def synth_horn_woodwind_note(
    freq: float,
    dur: float,
    vel: float,
    kind: str,
    rng: np.random.Generator,
) -> np.ndarray:
    """
    Soft warm French horn swell or lyrical airy flute/woodwind voice:
    - French horn: golden rounded brass bloom (upper partials blossom smoothly with swell)
    - Woodwind (flute): pure warm singing tone + delicate breath embouchure air
    """
    att_sec = 0.42 if kind == "horn" else 0.14
    rel_sec = 0.65 if kind == "horn" else 0.26
    total_dur = dur + rel_sec + 0.05
    n = int(round(total_dur * SR))
    t = np.arange(n, dtype=np.float64) / SR

    att = smoothstep_arr(t, 0.0, att_sec)
    rel = 1.0 - smoothstep_arr(t, dur, dur + rel_sec)
    u = np.clip(t / max(0.1, dur), 0.0, 1.0)
    swell = (0.62 + 0.42 * np.sin(math.pi * (u ** 0.9))) if kind == "horn" else (0.80 + 0.22 * np.sin(math.pi * u))
    env = att * rel * swell

    # Gentle organic breath vibrato
    vib_rate = 4.35 if kind == "horn" else 5.05
    vib_cents = (7.5 if kind == "horn" else 11.5) * smoothstep_arr(t, 0.25, 0.9)
    vib_ratio = 2.0 ** ((vib_cents * np.sin(2.0 * math.pi * vib_rate * t + rng.uniform(0, 6.28))) / 1200.0)
    phase = np.cumsum(2.0 * math.pi * (freq * vib_ratio) / SR) + rng.uniform(0.0, 6.28)

    if kind == "horn":
        # Dynamic horn partial blooming (rich, warm, never brassy/harsh)
        bloom = env ** 1.35
        sig = (
            1.00 * np.sin(phase)
            + 0.62 * (0.45 + 0.55 * bloom) * np.sin(2.0 * phase)
            + 0.34 * (0.30 + 0.70 * bloom) * np.sin(3.0 * phase)
            + 0.16 * (0.20 + 0.80 * bloom) * np.sin(4.0 * phase)
            + 0.06 * bloom * np.sin(5.0 * phase)
        )
        # Double horn subtle warmth
        phase2 = np.cumsum(2.0 * math.pi * (freq * 1.0018 * vib_ratio) / SR) + rng.uniform(0.0, 6.28)
        sig = 0.65 * sig + 0.35 * (np.sin(phase2) + 0.5 * np.sin(2.0 * phase2))
        sig *= env
        sos_bell = signal.butter(3, 1450.0, btype="lowpass", fs=SR, output="sos")
        sig = signal.sosfilt(sos_bell, sig)
        return sig * (0.24 * vel)
    else:
        # Warm concert flute / woodwind
        sig = (
            1.00 * np.sin(phase)
            + 0.28 * np.sin(2.0 * phase)
            + 0.08 * np.sin(3.0 * phase)
        ) * env
        # Delicate airy breath tone around 1.4-2.8 kHz
        sos_air = signal.butter(2, [1350.0, 2900.0], btype="bandpass", fs=SR, output="sos")
        breath = signal.sosfilt(sos_air, rng.standard_normal(n)) * env * (0.045 * vel)
        sig += breath
        sos_lp = signal.butter(2, 3400.0, btype="lowpass", fs=SR, output="sos")
        sig = signal.sosfilt(sos_lp, sig)
        return sig * (0.22 * vel)


def synth_koto_pluck(
    freq: float,
    vel: float,
    rng: np.random.Generator,
    oshide_semitones: float = 0.0,
    ring_sec: float = 2.6,
) -> np.ndarray:
    """
    Delicate Japanese Koto / Guzheng plucked silk string:
    - Hybrid Karplus-Strong waveguide plectrum transient + phase-integrated
      damped silk-string harmonics supporting authentic *oshide* pitch-bend
      ornaments (smoothly pressing the string behind the bridge after pluck)!
    - Paulownia wood soundboard resonance formant around 420-1100 Hz.
    """
    n = int(round(ring_sec * SR))
    t = np.arange(n, dtype=np.float64) / SR

    # 1. Authentic Karplus-Strong damped waveguide burst for crisp silk-string pluck body
    delay = max(12, int(round(SR / freq)))
    ks_n = min(n, int(round(min(ring_sec, 1.35) * SR)))
    ks_buf = np.zeros(ks_n, dtype=np.float64)
    # Sculpted silk-plectrum noise burst
    burst = rng.standard_normal(delay)
    burst -= np.mean(burst)
    sos_ex = signal.butter(2, min(4200.0, freq * 6.0), btype="lowpass", fs=SR, output="sos")
    burst = signal.sosfilt(sos_ex, burst)
    ks_buf[:delay] = burst

    # Vectorized block Karplus-Strong damping loop (fast: loops per delay period)
    damp = 0.9925
    pos = delay
    while pos < ks_n:
        step = min(delay - 1, ks_n - pos)
        prev = ks_buf[pos - delay:pos - delay + step]
        prev_next = ks_buf[pos - delay + 1:pos - delay + 1 + step]
        ks_buf[pos:pos + step] = damp * (0.56 * prev + 0.44 * prev_next)
        pos += step
    ks_buf /= max(1e-6, np.max(np.abs(ks_buf)))

    # 2. Expressive *oshide* pitch-press contour (starts clean, bends gracefully at 75-240 ms)
    if abs(oshide_semitones) > 0.01:
        bend_env = smoothstep_arr(t, 0.065, 0.28) * (1.0 - 0.18 * smoothstep_arr(t, 0.55, 1.4))
        inst_freq = freq * (2.0 ** ((oshide_semitones * bend_env) / 12.0))
    else:
        # Subtle natural plucked-string pitch droop from initial tension
        inst_freq = freq * (1.0 + 0.0045 * np.exp(-t / 0.045))

    phase = np.cumsum(2.0 * math.pi * inst_freq / SR) + rng.uniform(0.0, 6.28)
    base_tau = np.clip(1.85 * (440.0 / max(140.0, freq)) ** 0.45, 0.65, 2.8)
    modal = np.zeros(n, dtype=np.float64)
    for k, w in enumerate((1.00, 0.62, 0.36, 0.21, 0.11, 0.055), start=1):
        if freq * k >= 6800.0:
            break
        tau_k = base_tau / (k ** 1.22)
        modal += w * np.exp(-t / max(0.025, tau_k)) * np.sin(k * phase)
    modal *= (1.0 - np.exp(-t / 0.0022))

    # Blend KS silk-pluck attack (fades quickly if oshide bends away) with singing modal string
    ks_full = np.zeros(n, dtype=np.float64)
    ks_fade = np.exp(-t[:ks_n] / (0.09 if abs(oshide_semitones) > 0.01 else 0.48))
    ks_full[:ks_n] = ks_buf * ks_fade * 0.42
    sig = 0.72 * modal + ks_full

    # Paulownia wood body resonance
    sos_wood = rbj_peaking_sos(720.0, 1.4, 3.0)
    sos_lp = signal.butter(2, 4800.0, btype="lowpass", fs=SR, output="sos")
    sig = signal.sosfilt(sos_lp, signal.sosfilt(sos_wood, sig))

    tail_f = min(n, int(0.035 * SR))
    sig[-tail_f:] *= np.linspace(1.0, 0.0, tail_f)
    return sig * (0.28 * vel)


# Acts II (Pelican promenade) and V (violet dusk) soften the hammer / pluck attacks of
# piano, harp and koto: a gentle 12 dB/oct Butterworth roll-off at 5.6 kHz (-3 dB point,
# zero-phase so the crossfade back to the dry note cannot comb) is held over the first
# 90 ms of each note and released by 260 ms, leaving the sustained tone untouched.
ATTACK_SOFTEN_WINDOWS: Tuple[Tuple[float, float], ...] = ((15.0, 30.0), (60.0, 74.0))
ATTACK_SOFTEN_HZ = 5600.0
ATTACK_SOFTEN_HOLD_SEC = 0.09
ATTACK_SOFTEN_RELEASE_SEC = 0.26
_ATTACK_SOFTEN_SOS = signal.butter(1, ATTACK_SOFTEN_HZ, btype="lowpass", fs=SR, output="sos")


def soften_attack(wave: np.ndarray, t0: float) -> np.ndarray:
    """Roll the 5.2-6 kHz band off a note's attack when it starts in Act II or Act V."""
    if not any(a <= t0 < b for a, b in ATTACK_SOFTEN_WINDOWS):
        return wave
    rolled = signal.sosfiltfilt(_ATTACK_SOFTEN_SOS, wave)
    tt = np.arange(wave.shape[0], dtype=np.float64) / SR
    blend = 1.0 - smoothstep_arr(tt, ATTACK_SOFTEN_HOLD_SEC, ATTACK_SOFTEN_RELEASE_SEC)
    return wave + blend * (rolled - wave)


# ---------------------------------------------------------------------------
# STEM 1 COMPOSITION — 90.0s CINEMA ARC (GHIBLI / SHINKAI INSPIRED)
# ---------------------------------------------------------------------------

def synthesize_stem1_score(hall_ir: np.ndarray, seed: int = 1042) -> np.ndarray:
    """
    Compose and synthesize the complete 90.0s organic cinema score across
    the 6 exact narrative acts, then route through realistic stereo hall
    convolution reverb and gentle analog tape saturation.
    """
    rng = np.random.default_rng(seed)

    # Separate dry buses for realistic instrument-specific hall reverb sends
    bus_piano = np.zeros((N_SAMPLES, 2), dtype=np.float64)
    bus_harp_koto = np.zeros((N_SAMPLES, 2), dtype=np.float64)
    bus_strings = np.zeros((N_SAMPLES, 2), dtype=np.float64)
    bus_winds = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    def piano(t0: float, pitch: str, dur: float, vel: float, sustain: float = 2.1):
        hz = note_hz(pitch)
        # Natural keyboard stereo spread (C3 left -> C6 right)
        pan = float(np.clip((math.log2(hz / 261.63)) * 0.16, -0.34, 0.34))
        w = soften_attack(synth_felt_piano_note(hz, dur, vel, rng, sustain_tail=sustain), t0)
        add_mono_panned(bus_piano, w, t0 + rng.uniform(-0.008, 0.008), pan=pan)

    def harp(t0: float, pitch: str, vel: float, pan: Optional[float] = None, ring: float = 3.0):
        hz = note_hz(pitch)
        p = float(np.clip((math.log2(hz / 392.0)) * 0.22 - 0.12, -0.52, 0.42)) if pan is None else pan
        w = soften_attack(synth_concert_harp_note(hz, vel, rng, ring_sec=ring), t0)
        add_mono_panned(bus_harp_koto, w, t0 + rng.uniform(-0.005, 0.005), pan=p)

    def koto(t0: float, pitch: str, vel: float, bend: float = 0.0, pan: float = 0.26, ring: float = 2.5):
        hz = note_hz(pitch)
        w = soften_attack(synth_koto_pluck(hz, vel, rng, oshide_semitones=bend, ring_sec=ring), t0)
        add_mono_panned(bus_harp_koto, w, t0, pan=pan)

    def string(
        t0: float,
        pitch: str,
        dur: float,
        vel: float,
        section: str = "violin",
        articulation: str = "legato",
        pan: Optional[float] = None,
    ):
        # Authentic orchestral seating pan
        default_pans = {"violin": -0.40, "viola": -0.06, "cello": 0.34}
        p = default_pans.get(section, 0.0) if pan is None else pan
        w = synth_bowed_string_note(note_hz(pitch), dur, vel, section, rng, articulation=articulation)
        add_mono_panned(bus_strings, w, t0, pan=p)

    def wind(t0: float, pitch: str, dur: float, vel: float, kind: str = "horn", pan: Optional[float] = None):
        p = (-0.24 if kind == "horn" else 0.20) if pan is None else pan
        w = synth_horn_woodwind_note(note_hz(pitch), dur, vel, kind, rng)
        add_mono_panned(bus_winds, w, t0, pan=p)

    # =======================================================================
    # ACT I (00:00 - 00:15): Golden-Hour Establishing Wonder
    # Intimate felt-piano motif + shimmering harp + gentle string bloom + 15s horn swell
    # =======================================================================
    # Tender felt-piano left-hand warmth + iconic 4-bar Ghibli motif
    act1_piano = [
        # Bar 1 (Dmaj9: 0.6s - 4.2s)
        (0.65, "D3", 3.4, 0.44), (0.82, "A3", 3.1, 0.38),
        (1.15, "F#4", 1.2, 0.56), (1.95, "A4", 1.1, 0.60), (2.75, "D5", 1.4, 0.64), (3.55, "E5", 0.9, 0.58),
        # Bar 2 (Bm9: 4.2s - 7.8s)
        (4.25, "B2", 3.4, 0.46), (4.42, "F#3", 3.1, 0.38), (4.58, "C#4", 2.8, 0.34),
        (4.85, "D5", 1.2, 0.58), (5.65, "B4", 1.1, 0.54), (6.45, "A4", 1.4, 0.56), (7.20, "F#4", 1.0, 0.50),
        # Bar 3 (Gmaj9: 7.8s - 11.4s)
        (7.85, "G2", 3.4, 0.50), (8.02, "D3", 3.1, 0.42), (8.18, "A3", 2.9, 0.38),
        (8.45, "B4", 1.2, 0.62), (9.25, "D5", 1.1, 0.66), (10.05, "F#5", 1.4, 0.68), (10.80, "E5", 0.9, 0.60),
        # Bar 4 (A6/9: 11.4s - 15.0s)
        (11.45, "A2", 3.4, 0.52), (11.62, "E3", 3.1, 0.44), (11.78, "B3", 2.9, 0.40),
        (12.05, "C#5", 1.3, 0.64), (12.95, "B4", 1.1, 0.58), (13.75, "A4", 1.4, 0.62),
    ]
    for t0, p, d, v in act1_piano:
        piano(t0, p, d, v, sustain=2.4)

    # Shimmering concert harp arpeggios lifting at 3.8s, 7.6s, 11.2s
    harp_arps_1 = [
        (3.85, ["D4", "F#4", "A4", "C#5", "E5", "F#5"], 0.14, 0.42),
        (7.55, ["G3", "B3", "D4", "F#4", "A4", "D5"], 0.14, 0.48),
        (11.25, ["A3", "C#4", "E4", "F#4", "B4", "E5"], 0.13, 0.52),
        (13.85, ["E4", "A4", "B4", "C#5", "E5"], 0.12, 0.54),
    ]
    for start_t, notes, step, vel in harp_arps_1:
        for i, n_name in enumerate(notes):
            harp(start_t + i * step, n_name, vel * (0.85 + 0.05 * i))

    # Warm bowed string bloom emerging gently at 5.8s as archipelago reveals
    string(5.8, "B3", 4.2, 0.36, "viola")
    string(6.0, "F#4", 4.0, 0.34, "violin")
    string(7.8, "G3", 3.8, 0.42, "cello")
    string(7.9, "B3", 3.7, 0.42, "viola")
    string(8.0, "F#4", 3.6, 0.45, "violin")
    string(11.4, "A3", 3.8, 0.48, "cello")
    string(11.5, "C#4", 3.7, 0.48, "viola")
    string(11.6, "E4", 3.6, 0.52, "violin")

    # Warm French horn emotional peak bridging into Act II (~15s peak!)
    wind(12.2, "A3", 3.0, 0.46, "horn")
    wind(13.4, "E4", 2.6, 0.58, "horn")
    wind(14.8, "F#4", 2.2, 0.54, "horn")

    # =======================================================================
    # ACT II (00:15 - 00:30): Playful Warm Pelican Promenade
    # Buoyant waltz-like plucked strings, sparkling felt piano, lyrical woodwind theme
    # =======================================================================
    # 12/8 / 3/4 buoyant promenade pulse (beat = 0.625s -> 24 beats across 15s..30s)
    promenade_chords = [
        # (start, root_pizz, mid_pizz, hi_pizz, piano_bass, piano_chord)
        (15.00, "D3", "A3", "F#4", "D3", ["F#4", "A4", "C#5"]),
        (16.875, "D3", "B3", "G4", "D3", ["G4", "B4", "D5"]),
        (18.75, "F#2", "C#3", "A3", "F#3", ["A4", "C#5", "E5"]),
        (20.625, "B2", "F#3", "D4", "B2", ["D4", "F#4", "A4"]),
        (22.50, "G2", "D3", "B3", "G2", ["B3", "D4", "F#4"]),
        (24.375, "E2", "B2", "G3", "E3", ["G4", "B4", "D5"]),
        (26.25, "A2", "E3", "C#4", "A2", ["D4", "E4", "A4"]),
        (28.125, "A2", "E3", "C#4", "A2", ["C#4", "E4", "G4"]),
    ]
    beat = 0.625
    for c_start, r_p, m_p, h_p, p_bass, p_ch in promenade_chords:
        # Playful waltz pizzicato: 1 (cello root) - 2 (viola/violin) - 3 (viola/violin)
        string(c_start, r_p, 0.5, 0.66, "cello", "pizz")
        string(c_start + beat, m_p, 0.4, 0.50, "viola", "pizz")
        string(c_start + beat, h_p, 0.4, 0.44, "violin", "pizz")
        string(c_start + 2 * beat, m_p, 0.4, 0.46, "viola", "pizz")
        string(c_start + 2 * beat, h_p, 0.4, 0.42, "violin", "pizz")

        # Sparkling felt-piano promenade accompaniment
        piano(c_start, p_bass, 1.6, 0.54, sustain=1.4)
        for j, pn in enumerate(p_ch):
            piano(c_start + beat * 0.5 + j * 0.04, pn, 0.75, 0.44, sustain=1.1)
        harp(c_start + beat * 2.0, p_ch[-1], 0.42)

    # Playful sparkling piano & gentle woodwind (flute) melody dancing above!
    act2_flute_melody = [
        (15.20, "F#5", 0.90, 0.62), (16.15, "E5", 0.55, 0.56), (16.80, "D5", 0.95, 0.64),
        (17.85, "B4", 0.75, 0.54), (18.75, "C#5", 1.15, 0.62), (20.00, "E5", 0.65, 0.58),
        (20.75, "D5", 1.25, 0.64), (22.10, "A4", 0.45, 0.50),
        (22.60, "B4", 0.85, 0.62), (23.50, "D5", 0.75, 0.66), (24.35, "G5", 1.10, 0.70),
        (25.55, "F#5", 0.65, 0.62), (26.30, "E5", 1.35, 0.66), (27.85, "D5", 0.65, 0.58),
        (28.55, "E5", 1.20, 0.64),
    ]
    for t0, n_name, d, v in act2_flute_melody:
        wind(t0, n_name, d, v, "flute")
        # Gentle piano sparkle doubling key phrases an octave below
        if d >= 0.85:
            piano(t0 + 0.02, n_name, d * 0.8, v * 0.68, sustain=1.2)

    # Warm legato cello counter-line during Országház mirror reflection (24s-30s)
    string(24.3, "G3", 2.0, 0.52, "cello")
    string(26.25, "A3", 2.0, 0.56, "cello")
    string(28.2, "C#4", 1.8, 0.58, "cello")

    # =======================================================================
    # ACT III (00:30 - 00:46): Crisp Rhythmic Propulsion (L0 Maglev & Parametric Station)
    # Tight spiccato pulsing strings + cascading harp arpeggios + soaring violins + 42s horn swell
    # =======================================================================
    act3_bars = [
        # (start, dur, bass_spicc, mid_spicc, harp_notes, violin_lead)
        (30.0, 4.0, "B2", ["F#3", "B3", "D4"], ["B3", "D4", "F#4", "A4", "D5", "F#5", "A4", "D4"],
         [(30.0, "F#4", 1.9, 0.64), (32.0, "A4", 1.9, 0.68)]),
        (34.0, 4.0, "G2", ["D3", "G3", "B3"], ["G3", "B3", "D4", "F#4", "B4", "D5", "F#4", "B3"],
         [(34.0, "B4", 1.9, 0.76), (36.0, "D5", 1.9, 0.82)]),
        (38.0, 4.0, "F#2", ["D3", "A3", "D4"], ["D4", "F#4", "A4", "D5", "F#5", "A5", "D5", "A4"],
         [(38.0, "F#5", 2.0, 0.86), (40.0, "E5", 1.9, 0.84)]),
        (42.0, 4.0, "E2", ["B2", "E3", "G3"], ["E3", "B3", "D4", "G4", "A4", "D5", "E5", "A4"],
         [(42.0, "D5", 1.8, 0.84), (43.8, "C#5", 2.1, 0.72)]),
    ]
    pulse = 0.25  # Crisp 16th/8th kinetic pulse (4 pulses/sec)
    for b_start, b_dur, b_root, spicc_notes, h_notes, v_lead in act3_bars:
        n_pulses = int(round(b_dur / pulse))
        for k in range(n_pulses):
            tp = b_start + k * pulse
            # Taper propulsion smoothly after 44.0s into coral sunset
            if tp >= 44.5:
                break
            accent = 1.0 if (k % 4 == 0) else (0.76 if k % 2 == 0 else 0.56)
            dyn_ramp = 0.74 + 0.26 * min(1.0, (tp - 30.0) / 10.0)
            if tp > 43.0:
                dyn_ramp *= max(0.35, 1.0 - (tp - 43.0) / 2.2)

            # Spiccato viola/cello kinetic ostinato
            if k % 2 == 0:
                string(tp, b_root, 0.22, 0.62 * accent * dyn_ramp, "cello", "spiccato")
            sn = spicc_notes[k % len(spicc_notes)]
            string(tp, sn, 0.20, 0.56 * accent * dyn_ramp, "viola", "spiccato")

            # Cascading concert harp arpeggios!
            hn = h_notes[k % len(h_notes)]
            harp(tp, hn, 0.54 * accent * dyn_ramp, ring=2.2)

            # Driving bright piano accents on downbeats & half-bars
            if k % 4 == 0:
                piano(tp, b_root, 1.2, 0.64 * dyn_ramp, sustain=1.2)
                piano(tp + 0.02, spicc_notes[-1], 0.9, 0.52 * dyn_ramp, sustain=1.0)

        # Soaring lyrical violin melody riding above the kinetic propulsion
        for vt, vn, vd, vv in v_lead:
            string(vt, vn, vd, vv, "violin", "legato")
            # Warm octave-lower viola support on peak phrases
            if vt >= 34.0:
                string(vt + 0.05, spicc_notes[1], vd, vv * 0.62, "viola", "legato")

    # Glorious French horn swell peaking right at 42s (Parametric Station arrival!)
    wind(39.8, "A3", 2.6, 0.66, "horn")
    wind(40.8, "D4", 3.4, 0.80, "horn")
    wind(41.8, "F#4", 3.2, 0.78, "horn")
    wind(43.6, "E4", 2.6, 0.58, "horn")

    # =======================================================================
    # ACT IV (00:46 - 01:00): Coral Sunset at Sensō-ji
    # Tempo breathes open: serene pentatonic koto (with oshide bends) + warm horn + luminous strings
    # =======================================================================
    # Luminous open string harmonies (D5/A -> Gmaj7/D -> Em11 -> Dadd9/F#)
    string(46.2, "A3", 4.6, 0.42, "viola")
    string(46.4, "D4", 4.6, 0.44, "violin")
    string(46.6, "A4", 4.4, 0.36, "violin")

    string(50.6, "G3", 4.4, 0.44, "cello")
    string(50.8, "D4", 4.2, 0.44, "viola")
    string(51.0, "B4", 4.0, 0.38, "violin")

    string(54.8, "E3", 3.8, 0.42, "cello")
    string(55.0, "B3", 3.6, 0.40, "viola")
    string(55.2, "A4", 3.6, 0.38, "violin")

    string(57.8, "F#3", 3.2, 0.42, "cello")
    string(58.0, "D4", 3.0, 0.42, "viola")
    string(58.2, "E4", 3.0, 0.40, "violin")

    # Warm serene French horn sustain & gentle sunset flute answer
    wind(47.2, "D4", 4.2, 0.48, "horn")
    wind(52.4, "A3", 4.4, 0.46, "horn")
    wind(55.6, "G4", 2.4, 0.44, "flute")
    wind(57.8, "F#4", 2.2, 0.40, "flute")

    # Serene pentatonic Koto phrases (Japanese Yo + evocative In-sen Eb bend!)
    koto_act4 = [
        # Opening Yo phrase (46.8 - 50.2s)
        (46.80, "D4", 0.62, 0.0, 0.25),
        (47.35, "E4", 0.56, 0.0, 0.28),
        (47.95, "A4", 0.68, 1.0, 0.30),   # *oshide* graceful upward press (+1 semitone!)
        (48.95, "G4", 0.54, 0.0, 0.22),
        (49.65, "E4", 0.50, 0.0, 0.26),
        # Luminous sunset cascade (51.0 - 54.4s)
        (51.05, "D5", 0.66, 0.0, -0.22),
        (51.45, "B4", 0.58, 0.0, -0.18),
        (51.90, "A4", 0.62, 0.0, -0.24),
        (52.55, "G4", 0.64, 2.0, 0.30),   # Expressive *oshide* whole-tone bend G4 -> A4!
        (53.70, "D4", 0.58, 0.0, 0.24),
        # In-sen amber twilight reflection (55.0 - 59.5s)
        (55.10, "D4", 0.58, 1.0, 0.28),   # D -> Eb In-sen coloration
        (56.05, "G4", 0.60, 0.0, 0.22),
        (56.65, "A4", 0.64, 0.0, -0.20),
        (57.35, "C5", 0.54, 0.0, -0.26),
        (58.15, "A4", 0.58, 0.0, 0.20),
        (58.95, "G4", 0.52, 0.0, 0.24),
    ]
    for kt, kn, kv, kb, kp in koto_act4:
        koto(kt, kn, kv, bend=kb, pan=kp, ring=2.8)

    # Sparse contemplative felt-piano resonance
    piano(46.5, "D3", 3.6, 0.42, sustain=2.8)
    piano(50.8, "G2", 3.6, 0.44, sustain=2.8)
    piano(54.9, "E3", 3.2, 0.40, sustain=2.6)
    piano(58.0, "D3", 2.8, 0.42, sustain=2.5)

    # =======================================================================
    # ACT V (01:00 - 01:14): Violet Dusk at Weeping Sakura & Colosseum
    # Poignant lyrical solo cello countermelody + delicate falling harp/koto petals
    # =======================================================================
    # Tender solo cello melody singing across Bm9 -> Gmaj9 -> Em9 -> A13sus4
    cello_melody_act5 = [
        (60.2, "F#3", 2.2, 0.72),
        (62.4, "A3", 1.6, 0.76),
        (64.0, "B3", 2.4, 0.82),
        (66.4, "D4", 1.5, 0.86),
        (67.9, "C#4", 1.4, 0.78),
        (69.3, "B3", 1.9, 0.76),
        (71.2, "A3", 1.6, 0.80),
        (72.8, "G3", 1.4, 0.76),
    ]
    for ct, cn, cd, cv in cello_melody_act5:
        string(ct, cn, cd, cv, "cello", "solo", pan=0.14)

    # Delicate whispering felt-piano dusk chords
    act5_piano = [
        (60.0, "B2", 3.8, 0.42), (60.3, "F#3", 3.4, 0.36), (60.6, "D4", 3.0, 0.36),
        (64.0, "G2", 3.6, 0.44), (64.3, "D3", 3.3, 0.38), (64.6, "B3", 3.0, 0.38),
        (67.6, "E2", 3.5, 0.44), (67.9, "B2", 3.2, 0.38), (68.2, "G3", 2.9, 0.38),
        (71.0, "A2", 3.2, 0.48), (71.3, "E3", 3.0, 0.42), (71.6, "B3", 2.8, 0.42),
        (72.6, "C#4", 1.8, 0.48), (73.3, "E4", 1.5, 0.52),
    ]
    for pt, pn, pd, pv in act5_piano:
        piano(pt, pn, pd, pv, sustain=2.4)

    # Falling sakura-petal harp & koto droplets (delicate descending pentatonic pearls)
    petal_drops = [
        (60.8, "D5", "koto", 0.42, 0.0, -0.36),
        (61.4, "B4", "harp", 0.40, 0.0, 0.32),
        (62.1, "A4", "koto", 0.44, 0.0, -0.28),
        (62.9, "F#4", "harp", 0.38, 0.0, 0.24),
        (64.5, "E5", "harp", 0.44, 0.0, -0.40),
        (65.1, "D5", "koto", 0.48, 1.0, 0.35),
        (65.9, "B4", "harp", 0.42, 0.0, -0.24),
        (66.8, "A4", "koto", 0.44, 0.0, 0.30),
        (68.2, "F#5", "harp", 0.42, 0.0, -0.38),
        (68.9, "E5", "koto", 0.46, 0.0, 0.36),
        (69.7, "D5", "harp", 0.44, 0.0, -0.28),
        (70.4, "B4", "koto", 0.48, 2.0, 0.26),
        (71.8, "A4", "harp", 0.48, 0.0, -0.22),
        (72.5, "B4", "harp", 0.52, 0.0, 0.0),
        (73.1, "C#5", "harp", 0.56, 0.0, 0.18),
        (73.6, "E5", "harp", 0.60, 0.0, 0.32),
    ]
    for dt0, dn, dinst, dv, db, dp in petal_drops:
        if dinst == "koto":
            koto(dt0, dn, dv, bend=db, pan=dp, ring=2.6)
        else:
            harp(dt0, dn, dv, pan=dp, ring=3.0)

    # Warm violas & violins gently rising at 69.5-74.0s to usher in the Lantern Finale
    string(69.5, "B3", 4.6, 0.38, "viola")
    string(70.5, "G4", 3.6, 0.42, "violin")
    string(71.8, "A4", 2.4, 0.52, "violin")
    wind(71.6, "E4", 2.8, 0.48, "horn")

    # =======================================================================
    # ACT VI (01:14 - 01:30): Lush Nostalgic Blue-Hour Lantern Finale
    # Full warm orchestral swell (Dmaj9 -> Gmaj9 -> A6/9 -> Dadd9)
    # Cresting at 79-84s, resolving to hushed felt piano & reverb tail -> silence at 90.0s!
    # =======================================================================
    # Lush sweeping harp glissandi ushering in the nostalgic climax
    finale_harps = [
        (74.00, ["D3", "A3", "D4", "E4", "F#4", "A4", "C#5", "E5", "F#5"], 0.095, 0.62),
        (78.00, ["G3", "B3", "D4", "F#4", "A4", "B4", "D5", "F#5"], 0.10, 0.68),
        (81.80, ["A3", "D4", "E4", "F#4", "A4", "B4", "E5"], 0.11, 0.62),
        (84.80, ["D4", "E4", "F#4", "A4", "D5"], 0.16, 0.44),
    ]
    for st, notes, step, vel in finale_harps:
        for i, nn in enumerate(notes):
            harp(st + i * step, nn, vel * (0.88 + 0.03 * i), ring=3.6)

    # Full rich bowed string orchestra (Dmaj9 -> Gmaj9 -> A6/9 -> Dadd9)
    # Violins: radiant octave-higher return of the Act I golden-hour motif!
    finale_violins = [
        (74.0, "F#5", 2.0, 0.80),
        (76.0, "A5", 2.0, 0.88),
        (78.0, "B5", 2.2, 0.94),   # Soaring emotional crest at 79-84s!
        (80.2, "A5", 1.8, 0.92),
        (82.0, "F#5", 2.4, 0.86),
        (84.4, "E5", 1.6, 0.62),
        (85.8, "D5", 2.8, 0.42),
    ]
    for vt, vn, vd, vv in finale_violins:
        string(vt, vn, vd, vv, "violin", "legato")

    # Second violins / warm upper harmony
    string(74.0, "C#5", 4.0, 0.68, "violin", "legato", pan=-0.22)
    string(78.0, "D5", 4.0, 0.78, "violin", "legato", pan=-0.22)
    string(82.0, "C#5", 2.6, 0.68, "violin", "legato", pan=-0.22)
    string(84.6, "A4", 3.6, 0.44, "violin", "legato", pan=-0.22)

    # Lush Violas
    string(74.0, "E4", 4.0, 0.72, "viola")
    string(78.0, "F#4", 4.0, 0.80, "viola")
    string(82.0, "E4", 2.8, 0.70, "viola")
    string(84.8, "F#4", 3.4, 0.44, "viola")

    # Deep Singing Cellos
    string(74.0, "D3", 4.0, 0.74, "cello")
    string(74.2, "A3", 3.8, 0.66, "cello", pan=0.22)
    string(78.0, "G3", 4.0, 0.84, "cello")
    string(78.2, "B3", 3.8, 0.74, "cello", pan=0.22)
    string(82.0, "A3", 2.8, 0.74, "cello")
    string(84.8, "D3", 3.6, 0.48, "cello")

    # Golden nostalgic French Horn choir cresting at 78-84s!
    wind(74.4, "A3", 3.6, 0.64, "horn")
    wind(77.8, "D4", 4.2, 0.82, "horn")
    wind(79.0, "F#4", 4.4, 0.84, "horn")
    wind(82.2, "E4", 3.0, 0.64, "horn")
    wind(84.6, "D4", 2.8, 0.36, "horn")

    # Warm felt-piano foundation + hushed nostalgic closing Dadd9 arpeggio (85.2-87.4s)
    finale_piano = [
        (74.0, "D3", 3.8, 0.62), (74.15, "A3", 3.6, 0.56), (74.30, "F#4", 3.4, 0.58),
        (78.0, "G2", 3.8, 0.68), (78.15, "D3", 3.6, 0.60), (78.30, "B3", 3.4, 0.60),
        (82.0, "A2", 3.0, 0.60), (82.15, "E3", 2.8, 0.52), (82.30, "B3", 2.6, 0.52),
        # Final hushed Dadd9 resolution — letting the 4.5s hall reverb carry into silence
        (85.10, "D3", 2.8, 0.42),
        (85.55, "A3", 2.5, 0.38),
        (86.00, "E4", 2.3, 0.40),
        (86.45, "F#4", 2.1, 0.42),
        (86.95, "D5", 1.8, 0.36),
    ]
    for pt, pn, pd, pv in finale_piano:
        piano(pt, pn, pd, pv, sustain=2.2 if pt < 85.0 else 1.8)

    # -----------------------------------------------------------------------
    # Realistic Stereo Hall Convolution Reverb & Gentle Analog Tape Warmth
    # -----------------------------------------------------------------------
    # Build tailored reverb send mix (strings & winds deeper in hall; piano intimate)
    reverb_send = (
        0.34 * bus_piano
        + 0.44 * bus_harp_koto
        + 0.56 * bus_strings
        + 0.52 * bus_winds
    )
    reverb_wet = convolve_stereo(reverb_send, hall_ir)

    dry_mix = (
        0.84 * bus_piano
        + 0.78 * bus_harp_koto
        + 0.72 * bus_strings
        + 0.74 * bus_winds
    )
    score = dry_mix + 0.72 * reverb_wet

    # Clean sub-bass HPF on Stem 1 (> 65 Hz) so Stem 3 owns the warm mono low-end cleanly
    sos_score_hp = signal.butter(2, 68.0, btype="highpass", fs=SR, output="sos")
    score = apply_sos_stereo(score, sos_score_hp)

    # Gentle analog tape warmth (subtle soft tanh saturation)
    tape_drive = 1.16
    score = np.tanh(score * tape_drive) / tape_drive

    # Expressive 6-act conductor macro-dynamic arc (creates genuine Studio Ghibli / Shinkai
    # breathing room: hushed pp piano/koto/cello vs. soaring f/ff Maglev & Lantern swells -> LRA ~10 LU)
    t = np.arange(N_SAMPLES, dtype=np.float64) / SR
    conductor_arc = envelope_piecewise(t, [
        (0.0, 0.36), (4.5, 0.38), (9.5, 0.54), (13.8, 0.80), (15.2, 0.84),
        (17.5, 0.72), (24.0, 0.76), (29.5, 0.80),
        (32.5, 0.96), (37.5, 1.24), (41.8, 1.38), (44.2, 1.12),
        (46.8, 0.44), (52.0, 0.42), (57.5, 0.46),
        (60.5, 0.48), (66.5, 0.54), (70.5, 0.68), (73.8, 1.08),
        (76.5, 1.34), (80.5, 1.56), (83.4, 1.44),
        (85.2, 0.58), (87.4, 0.38), (90.0, 0.32),
    ])
    score *= conductor_arc[:, None]

    # Clean fade-in (0-1.5s) and smooth reverb-tail fade-out into silence (87.8-90.0s)
    fade_in = 0.5 - 0.5 * np.cos(math.pi * np.clip(t / 1.5, 0.0, 1.0))
    fade_out = 0.5 + 0.5 * np.cos(math.pi * np.clip((t - 87.8) / 2.2, 0.0, 1.0))
    score *= (fade_in * fade_out)[:, None]
    return score


# ---------------------------------------------------------------------------
# STEM 2 — FRAME-ACCURATE SPATIAL WORLD FOLEY
# ---------------------------------------------------------------------------

def synthesize_stem2_foley(hall_ir: np.ndarray, seed: int = 3088) -> np.ndarray:
    """
    Frame-accurate stereo world foley locked tightly to the 90.0s camera journey:
    - Continuous lagoon water lapping & altitude-modulated coastal breeze (0-90s)
    - Pelican bicycle freewheel ratchet clicks (17-29s) + brass bell chimes (18.2s, 26.5s)
    - L0 Maglev aerodynamic Doppler whoosh (33-40s, peak 36.5s) + vaulted timber station
      resonance & Japanese station chime (40.5s)
    - Distant Sensō-ji bronze bonshō temple bell (49.5s & 86.2s)
    - Evening glass wind chimes / fūrin (53-58s)
    - Twilight crickets & soft cherry-blossom breeze (61-72s)
    - Hushed tranquil blue-hour night water stillness (74-90s)
    """
    rng = np.random.default_rng(seed)
    t = np.arange(N_SAMPLES, dtype=np.float64) / SR
    foley = np.zeros((N_SAMPLES, 2), dtype=np.float64)
    foley_reverb_send = np.zeros((N_SAMPLES, 2), dtype=np.float64)

    # -----------------------------------------------------------------------
    # 1. Continuous Lagoon Water Lapping (0-90s, altitude/proximity modulated)
    # -----------------------------------------------------------------------
    pink_w_l = make_pink_noise(N_SAMPLES, rng)
    pink_w_r = make_pink_noise(N_SAMPLES, rng)

    # Low warm swell lapping (150-440 Hz) + delicate shimmer ripples (520-1250 Hz)
    sos_wl = signal.butter(2, [150.0, 440.0], btype="bandpass", fs=SR, output="sos")
    sos_wh = signal.butter(2, [520.0, 1250.0], btype="bandpass", fs=SR, output="sos")

    wave_env_l = (
        0.55
        + 0.28 * np.sin(2.0 * math.pi * 0.21 * t + 0.4)
        + 0.17 * np.sin(2.0 * math.pi * 0.37 * t + 1.9)
    )
    wave_env_r = (
        0.55
        + 0.28 * np.sin(2.0 * math.pi * 0.19 * t + 2.2)
        + 0.17 * np.sin(2.0 * math.pi * 0.33 * t + 0.7)
    )
    # Water presence follows camera proximity to lagoon:
    # airy high (0-15s) -> close warm embankment (15-30s) -> bridge/station (30-46s)
    # -> sunset water (46-60s) -> dusk sakura bank (60-74s) -> tranquil night ripples (74-90s)
    water_prox = envelope_piecewise(t, [
        (0.0, 0.36), (6.0, 0.26), (14.5, 0.38),
        (18.0, 0.85), (27.0, 1.00), (32.5, 0.88),
        (36.0, 0.52), (44.0, 0.30), (49.0, 0.58),
        (60.0, 0.64), (72.0, 0.68), (82.0, 0.56), (89.5, 0.22),
    ])

    water_l = (0.68 * signal.sosfilt(sos_wl, pink_w_l) + 0.32 * signal.sosfilt(sos_wh, pink_w_l)) * wave_env_l * water_prox
    water_r = (0.68 * signal.sosfilt(sos_wl, pink_w_r) + 0.32 * signal.sosfilt(sos_wh, pink_w_r)) * wave_env_r * water_prox
    foley[:, 0] += water_l * 0.048
    foley[:, 1] += water_r * 0.048

    # Soft resonant water-droplet / quay lap pings during close lagoon passages
    drop_times = list(np.arange(16.4, 32.0, 1.35)) + list(np.arange(61.5, 84.5, 2.2))
    for dt0 in drop_times:
        jitter_t = dt0 + rng.uniform(-0.35, 0.35)
        dn = int(0.11 * SR)
        dt_arr = np.arange(dn, dtype=np.float64) / SR
        f0 = rng.uniform(520.0, 1080.0)
        # Authentic upward-chirping bubble-droplet resonance
        f_chirp = f0 * (1.0 + 0.65 * (dt_arr / 0.11))
        ph = np.cumsum(2.0 * math.pi * f_chirp / SR)
        drop = np.sin(ph) * np.exp(-dt_arr / 0.022) * (1.0 - np.exp(-dt_arr / 0.002))
        add_mono_panned(foley, drop, jitter_t, pan=rng.uniform(-0.68, 0.68), gain=rng.uniform(0.012, 0.022))

    # -----------------------------------------------------------------------
    # 2. Soft Coastal Breeze (0-90s, multi-band altitude-swept air flow)
    # -----------------------------------------------------------------------
    breeze_l = make_pink_noise(N_SAMPLES, rng)
    breeze_r = make_pink_noise(N_SAMPLES, rng)
    sos_br_lo = signal.butter(2, [95.0, 340.0], btype="bandpass", fs=SR, output="sos")
    sos_br_hi = signal.butter(2, [340.0, 960.0], btype="bandpass", fs=SR, output="sos")

    br_lo_l, br_lo_r = signal.sosfilt(sos_br_lo, breeze_l), signal.sosfilt(sos_br_lo, breeze_r)
    br_hi_l, br_hi_r = signal.sosfilt(sos_br_hi, breeze_l), signal.sosfilt(sos_br_hi, breeze_r)

    gust = 0.78 + 0.22 * np.sin(2.0 * math.pi * 0.13 * t + 0.5) + 0.12 * np.sin(2.0 * math.pi * 0.29 * t)
    breeze_lvl = envelope_piecewise(t, [
        (0.0, 0.55), (8.0, 0.82), (15.0, 0.52),
        (24.0, 0.44), (31.0, 0.62), (38.0, 0.96),
        (45.0, 0.42), (54.0, 0.48), (66.0, 0.42),
        (76.0, 0.32), (86.0, 0.24), (89.8, 0.08),
    ])
    # Airy high-band mix tracks camera altitude & speed
    air_brightness = envelope_piecewise(t, [
        (0.0, 0.55), (9.0, 0.85), (17.0, 0.30),
        (29.0, 0.32), (37.0, 0.90), (44.0, 0.28),
        (55.0, 0.36), (68.0, 0.30), (80.0, 0.18),
    ])
    foley[:, 0] += ((1.0 - 0.5 * air_brightness) * br_lo_l + air_brightness * br_hi_l * 0.55) * gust * breeze_lvl * 0.042
    foley[:, 1] += ((1.0 - 0.5 * air_brightness) * br_lo_r + air_brightness * br_hi_r * 0.55) * gust * breeze_lvl * 0.042

    # -----------------------------------------------------------------------
    # 3. Pelican Promenade (17s - 29s): Bicycle Freewheel Clicks + Brass Bell
    # -----------------------------------------------------------------------
    # Subtle metallic freewheel coasting ratchet (~6.5 Hz clicks, natural bursts)
    click_t = 17.15
    while click_t < 28.9:
        # Coasting cadence windows (17.15-22.4s and 23.9-28.8s)
        in_coast = (17.15 <= click_t <= 22.45) or (23.85 <= click_t <= 28.85)
        if in_coast:
            cn = int(0.016 * SR)
            ct = np.arange(cn, dtype=np.float64) / SR
            # Crisp metallic pawl click (tiny high-Q ping + micro impulse)
            click_sig = (
                0.60 * np.sin(2.0 * math.pi * 3420.0 * ct) * np.exp(-ct / 0.0022)
                + 0.40 * np.sin(2.0 * math.pi * 5180.0 * ct) * np.exp(-ct / 0.0014)
                + 0.25 * rng.standard_normal(cn) * np.exp(-ct / 0.0010)
            )
            pan_c = 0.16 + 0.18 * math.sin((click_t - 17.0) * 0.38)
            env_c = 0.85 if click_t < 22.0 else 0.72
            add_mono_panned(foley, click_sig, click_t, pan=pan_c, gain=0.052 * env_c)
        click_t += (1.0 / 6.5) * rng.uniform(0.95, 1.05)

    # Two playful vintage brass bicycle bell chimes ("bring-bring!") at 18.2s & 26.5s
    def add_bicycle_bell(t_hit: float, pan: float, base_hz: float = 1960.0):
        for strike_idx, dt_s in enumerate((0.0, 0.135)):
            bn = int(1.65 * SR)
            bt = np.arange(bn, dtype=np.float64) / SR
            # Twin-mode brass dome bell partials with shimmer beating
            bell = (
                1.00 * np.sin(2.0 * math.pi * base_hz * bt) * np.exp(-bt / 0.58)
                + 0.46 * np.sin(2.0 * math.pi * (base_hz * 1.0045) * bt) * np.exp(-bt / 0.52)
                + 0.34 * np.sin(2.0 * math.pi * (base_hz * 2.025) * bt) * np.exp(-bt / 0.28)
                + 0.18 * np.sin(2.0 * math.pi * (base_hz * 2.768) * bt) * np.exp(-bt / 0.16)
                + 0.09 * np.sin(2.0 * math.pi * (base_hz * 3.98) * bt) * np.exp(-bt / 0.08)
            )
            # Crisp brass striker ping
            bell *= (1.0 - np.exp(-bt / 0.0012))
            amp = 0.085 if strike_idx == 1 else 0.068
            add_mono_panned(foley, bell, t_hit + dt_s, pan=pan, gain=amp)
            add_mono_panned(foley_reverb_send, bell, t_hit + dt_s, pan=pan, gain=amp * 0.55)

    add_bicycle_bell(18.20, pan=0.22, base_hz=1960.0)
    add_bicycle_bell(26.50, pan=-0.16, base_hz=2093.0)

    # -----------------------------------------------------------------------
    # 4. L0 Maglev Aerodynamic Doppler Whoosh (33-40s, peak 36.5s)
    #    + Vaulted Timber Station Resonance & Japanese Chime (40.5s)
    # -----------------------------------------------------------------------
    w_start, w_dur = 33.2, 6.8
    wn = int(round(w_dur * SR))
    wt = np.arange(wn, dtype=np.float64) / SR
    t_peak = 36.5 - w_start  # 3.3s into window

    # Smooth Gaussian-like aerodynamic pass-by envelope peaking cleanly at 36.5s
    sigma = 1.15
    pass_env = np.exp(-0.5 * ((wt - t_peak) / sigma) ** 2)
    pass_env *= smoothstep_arr(wt, 0.0, 0.8) * (1.0 - smoothstep_arr(wt, w_dur - 1.0, w_dur))

    # Multi-band aerodynamic slipstream (low rumble rush + bright center sweep)
    rush_raw = make_pink_noise(wn, rng)
    sos_rush_lo = signal.butter(2, [140.0, 480.0], btype="bandpass", fs=SR, output="sos")
    sos_rush_mid = signal.butter(2, [480.0, 1480.0], btype="bandpass", fs=SR, output="sos")
    rush_lo = signal.sosfilt(sos_rush_lo, rush_raw)
    rush_mid = signal.sosfilt(sos_rush_mid, rush_raw)
    # Bright slipstream peaks right as nose passes camera at 36.5s
    bright_env = pass_env ** 1.6
    aero = (0.72 * rush_lo * pass_env + 0.58 * rush_mid * bright_env)

    # Smooth aerodynamic magnetic-levitation harmonic Doppler glide (pure sine/harmonic, zero buzz)
    doppler_ratio = 1.0 - 0.13 * np.tanh((wt - t_peak) / 0.85)  # +13% -> -13% smooth glide
    mag_phase = np.cumsum(2.0 * math.pi * (220.0 * doppler_ratio) / SR)
    mag_hum = (0.65 * np.sin(mag_phase) + 0.28 * np.sin(2.0 * mag_phase) + 0.09 * np.sin(3.0 * mag_phase)) * (pass_env ** 1.25)

    maglev_mono = (0.145 * aero + 0.036 * mag_hum)
    # Clean stereo pan sweeping Left (-0.85) -> Right (+0.85) centered at 36.5s
    pan_curve = 0.85 * np.tanh((wt - t_peak) / 1.05)
    angle = (pan_curve + 1.0) * (math.pi * 0.25)
    maglev_stereo = np.stack([maglev_mono * np.cos(angle), maglev_mono * np.sin(angle)], axis=1)
    add_stereo(foley, maglev_stereo, w_start, gain=1.0)
    add_stereo(foley_reverb_send, maglev_stereo, w_start, gain=0.35)

    # Subtle vaulted timber-station acoustic air warmth (39.5-44.8s)
    st_n = int(5.4 * SR)
    st_t = np.arange(st_n, dtype=np.float64) / SR
    st_env = smoothstep_arr(st_t, 0.0, 1.2) * (1.0 - smoothstep_arr(st_t, 3.8, 5.4))
    st_air = make_pink_noise(st_n, rng)
    sos_timber = signal.butter(2, [190.0, 560.0], btype="bandpass", fs=SR, output="sos")
    timber_space = signal.sosfilt(sos_timber, st_air) * st_env * 0.032
    add_mono_panned(foley, timber_space, 39.4, pan=0.0)
    add_mono_panned(foley_reverb_send, timber_space, 39.4, pan=0.0, gain=0.85)

    # Gentle Japanese station chime at 40.5s (warm celesta/chime arpeggio E5 - G#5 - B5 - E6)
    chime_notes = [("E5", 0.0), ("A5", 0.34), ("B5", 0.68), ("E6", 1.06)]
    for ch_pitch, ch_dt in chime_notes:
        hz = note_hz(ch_pitch)
        cn = int(2.2 * SR)
        ct = np.arange(cn, dtype=np.float64) / SR
        ch_sig = (
            1.00 * np.sin(2.0 * math.pi * hz * ct) * np.exp(-ct / 0.82)
            + 0.26 * np.sin(2.0 * math.pi * (hz * 2.002) * ct) * np.exp(-ct / 0.38)
            + 0.08 * np.sin(2.0 * math.pi * (hz * 3.01) * ct) * np.exp(-ct / 0.18)
        ) * (1.0 - np.exp(-ct / 0.008))
        add_mono_panned(foley, ch_sig, 40.50 + ch_dt, pan=0.14, gain=0.048)
        add_mono_panned(foley_reverb_send, ch_sig, 40.50 + ch_dt, pan=0.14, gain=0.055)

    # -----------------------------------------------------------------------
    # 5. Distant Bronze Temple Bell (bonshō) at 49.5s & 86.2s
    # -----------------------------------------------------------------------
    def add_bonsho(t_strike: float, pan: float, level: float):
        bn = int(8.2 * SR)
        bt = np.arange(bn, dtype=np.float64) / SR
        # Authentic Sensō-ji D2/D3 bronze bell with slow ~0.62 Hz thermal wave beating!
        f0 = 146.83  # D3 primary hum
        bell = (
            0.55 * np.sin(2.0 * math.pi * (f0 * 0.5) * bt) * np.exp(-bt / 3.8)    # Sub hum D2
            + 1.00 * np.sin(2.0 * math.pi * f0 * bt) * np.exp(-bt / 3.2)          # Prime A
            + 0.68 * np.sin(2.0 * math.pi * (f0 + 0.62) * bt) * np.exp(-bt / 3.1) # Thermal beating twin!
            + 0.36 * np.sin(2.0 * math.pi * (f0 * 2.003) * bt) * np.exp(-bt / 2.1)
            + 0.22 * np.sin(2.0 * math.pi * (f0 * 2.756) * bt) * np.exp(-bt / 1.55)
            + 0.11 * np.sin(2.0 * math.pi * (f0 * 4.07) * bt) * np.exp(-bt / 0.95)
            + 0.05 * np.sin(2.0 * math.pi * (f0 * 5.40) * bt) * np.exp(-bt / 0.55)
        )
        # Soft heavy wooden shumoku beam strike bloom (~35 ms swell)
        bell *= (1.0 - np.exp(-bt / 0.032))
        # Soft muffled wood impact thump
        th_n = int(0.08 * SR)
        th_t = np.arange(th_n, dtype=np.float64) / SR
        sos_th = signal.butter(2, [65.0, 220.0], btype="bandpass", fs=SR, output="sos")
        thump = signal.sosfilt(sos_th, rng.standard_normal(th_n)) * np.exp(-th_t / 0.022) * 0.22
        bell[:th_n] += thump

        # Distance air softening
        sos_dist = signal.butter(2, 1350.0, btype="lowpass", fs=SR, output="sos")
        bell = signal.sosfilt(sos_dist, bell)
        tail_f = int(0.3 * SR)
        bell[-tail_f:] *= np.linspace(1.0, 0.0, tail_f)
        add_mono_panned(foley, bell, t_strike, pan=pan, gain=level * 0.55)
        add_mono_panned(foley_reverb_send, bell, t_strike, pan=pan, gain=level * 0.95)

    add_bonsho(49.50, pan=0.34, level=0.145)
    add_bonsho(86.20, pan=0.18, level=0.105)

    # -----------------------------------------------------------------------
    # 6. Delicate Evening Glass Wind Chimes (fūrin) at 53s - 58s
    # -----------------------------------------------------------------------
    furin_events = [
        (53.25, 2793.8, -0.44, 0.028),
        (53.68, 3322.4, 0.48, 0.024),
        (54.45, 2960.0, -0.32, 0.030),
        (54.82, 3729.3, 0.36, 0.022),
        (55.70, 2637.0, 0.52, 0.026),
        (56.12, 3520.0, -0.48, 0.025),
        (56.95, 3136.0, 0.28, 0.024),
        (57.58, 3951.1, -0.38, 0.020),
    ]
    for ft0, fhz, fpan, fgain in furin_events:
        fn = int(1.4 * SR)
        ft = np.arange(fn, dtype=np.float64) / SR
        glass = (
            1.00 * np.sin(2.0 * math.pi * fhz * ft) * np.exp(-ft / 0.48)
            + 0.42 * np.sin(2.0 * math.pi * (fhz * 1.006) * ft) * np.exp(-ft / 0.42)
            + 0.22 * np.sin(2.0 * math.pi * (fhz * 2.41) * ft) * np.exp(-ft / 0.16)
        ) * (1.0 - np.exp(-ft / 0.0018))
        add_mono_panned(foley, glass, ft0, pan=fpan, gain=fgain)
        add_mono_panned(foley_reverb_send, glass, ft0, pan=fpan, gain=fgain * 0.85)

    # -----------------------------------------------------------------------
    # 7. Twilight Crickets (suzumushi) at Weeping Sakura (61s - 72s)
    # -----------------------------------------------------------------------
    cricket_voices = [
        (61.1, 71.8, 4280.0, 21.5, 1.18, -0.64, 0.016),
        (62.2, 72.1, 4590.0, 24.0, 1.42, 0.58, 0.014),
        (63.6, 70.8, 4110.0, 19.5, 1.65, -0.32, 0.012),
    ]
    for c_start, c_end, carrier_hz, pulse_hz, period, cpan, cgain in cricket_voices:
        t_cur = c_start
        while t_cur < c_end:
            chirp_dur = rng.uniform(0.32, 0.48)
            cn = int(round(chirp_dur * SR))
            ct = np.arange(cn, dtype=np.float64) / SR
            # Soft wing-stroke pulse train modulating gentle sinusoidal bell-cricket carrier
            win = np.sin(math.pi * ct / chirp_dur) ** 1.4
            pulses = np.maximum(0.0, np.sin(2.0 * math.pi * pulse_hz * ct)) ** 1.8
            chirp = np.sin(2.0 * math.pi * carrier_hz * ct) * pulses * win
            # Smooth edge attenuation across 61-63s fade-in and 70-72s fade-out
            fade_c = float(
                np.clip((t_cur - 60.8) / 2.0, 0.0, 1.0)
                * np.clip((72.4 - t_cur) / 2.2, 0.0, 1.0)
            )
            add_mono_panned(foley, chirp, t_cur, pan=cpan, gain=cgain * fade_c)
            t_cur += period * rng.uniform(0.86, 1.15)

    # Open-air reverb blend on foley events (bonshō, chimes, bells, timber station)
    foley_wet = convolve_stereo(foley_reverb_send, hall_ir)
    foley += 0.58 * foley_wet

    # Gentle high-pass > 35 Hz & clean fade-in/out
    sos_fhp = signal.butter(2, 35.0, btype="highpass", fs=SR, output="sos")
    foley = apply_sos_stereo(foley, sos_fhp)
    fade_in = 0.5 - 0.5 * np.cos(math.pi * np.clip(t / 1.5, 0.0, 1.0))
    fade_out = 0.5 + 0.5 * np.cos(math.pi * np.clip((t - 87.8) / 2.2, 0.0, 1.0))
    foley *= (fade_in * fade_out)[:, None]
    return foley


# ---------------------------------------------------------------------------
# STEM 3 — WARM LOW-END FOUNDATION (MONO BELOW 75 Hz, HPF AT 28 Hz)
# ---------------------------------------------------------------------------

def synth_contrabass_note(freq: float, dur: float, vel: float, rng: np.random.Generator) -> np.ndarray:
    """
    Warm orchestral contrabass & pure sub-harmonic foundation:
    - Deep fundamental + gentle warm 2nd/3rd arco harmonics (low-passed softly at 220 Hz)
    - Smooth bowed attack & release (zero sub clicks)
    """
    att = min(0.38, max(0.14, dur * 0.22))
    rel = min(0.55, max(0.24, dur * 0.22))
    total = dur + rel + 0.05
    n = int(round(total * SR))
    t = np.arange(n, dtype=np.float64) / SR

    env = smoothstep_arr(t, 0.0, att) * (1.0 - smoothstep_arr(t, dur, dur + rel))
    # Subtle natural arco warmth
    vib = 2.0 ** ((4.5 * smoothstep_arr(t, 0.35, 1.0) * np.sin(2.0 * math.pi * 4.2 * t)) / 1200.0)
    ph = np.cumsum(2.0 * math.pi * (freq * vib) / SR) + rng.uniform(0.0, 6.28)
    sig = (
        1.00 * np.sin(ph)
        + 0.36 * np.sin(2.0 * ph)
        + 0.12 * np.sin(3.0 * ph)
    ) * env

    sos_lp = signal.butter(3, 210.0, btype="lowpass", fs=SR, output="sos")
    sig = signal.sosfilt(sos_lp, sig)
    tail_f = min(n, int(0.03 * SR))
    sig[-tail_f:] *= np.linspace(1.0, 0.0, tail_f)
    return sig * (0.38 * vel)


def synthesize_stem3_bass(seed: int = 5077) -> np.ndarray:
    """
    Warm mono-centered contrabass & sub foundation supporting the 90s harmonic arc.
    Strictly mono below 75 Hz and cleanly high-passed at 28 Hz.
    """
    rng = np.random.default_rng(seed)
    bass_mono = np.zeros(N_SAMPLES, dtype=np.float64)

    bass_score = [
        # Act I (0-15s): Gentle warm entry at 4.2s
        (4.2, "B1", 3.6, 0.42),
        (7.8, "G1", 3.6, 0.48),
        (11.4, "A1", 3.6, 0.52),
        # Act II (15-30s): Buoyant warm promenade bass
        (15.0, "D2", 3.6, 0.56),
        (18.75, "F#1", 1.8, 0.52),
        (20.62, "B1", 1.8, 0.54),
        (22.5, "G1", 1.8, 0.58),
        (24.37, "E1", 1.8, 0.56),
        (26.25, "A1", 3.6, 0.60),
        # Act III (30-46s): Propulsive deep foundation
        (30.0, "B1", 3.9, 0.66),
        (34.0, "G1", 3.9, 0.74),
        (38.0, "F#1", 3.9, 0.76),
        (42.0, "E1", 2.4, 0.72),
        (44.2, "A1", 2.0, 0.56),
        # Act IV (46-60s): Spacious open sunset pedal
        (46.2, "D2", 4.4, 0.46),
        (50.6, "G1", 4.2, 0.48),
        (54.8, "E1", 3.2, 0.44),
        (57.8, "F#1", 2.4, 0.42),
        # Act V (60-74s): Tender dusk foundation under solo cello
        (60.0, "B1", 3.9, 0.46),
        (64.0, "G1", 3.6, 0.50),
        (67.6, "E1", 3.4, 0.48),
        (71.0, "A1", 3.0, 0.58),
        # Act VI (74-90s): Lush deep nostalgic finale swelling & resolving cleanly
        (74.0, "D2", 4.0, 0.78),
        (78.0, "G1", 4.0, 0.88),
        (82.0, "A1", 2.8, 0.76),
        (84.8, "D2", 3.2, 0.50),
        (84.8, "D1", 2.8, 0.42),  # Warm 36.7 Hz D1 cinematic resonance!
    ]

    for t0, pitch, dur, vel in bass_score:
        w = synth_contrabass_note(note_hz(pitch), dur, vel, rng)
        idx0 = int(round(t0 * SR))
        cnt = min(len(w), N_SAMPLES - idx0)
        if cnt > 0 and idx0 >= 0:
            bass_mono[idx0:idx0 + cnt] += w[:cnt]

    # Strict 28 Hz high-pass filter (zero DC / sub-sonic rumble)
    sos_hp28 = signal.butter(4, 28.0, btype="highpass", fs=SR, output="sos")
    bass_mono = signal.sosfiltfilt(sos_hp28, bass_mono)

    t = np.arange(N_SAMPLES, dtype=np.float64) / SR
    bass_arc = envelope_piecewise(t, [
        (0.0, 0.38), (11.0, 0.56), (15.5, 0.72), (29.5, 0.78),
        (34.0, 1.12), (41.8, 1.34), (46.8, 0.44), (58.0, 0.46),
        (66.0, 0.52), (73.8, 1.05), (80.5, 1.50), (84.8, 0.62), (90.0, 0.35),
    ])
    fade_in = 0.5 - 0.5 * np.cos(math.pi * np.clip(t / 1.5, 0.0, 1.0))
    fade_out = 0.5 + 0.5 * np.cos(math.pi * np.clip((t - 87.8) / 2.2, 0.0, 1.0))
    bass_mono *= bass_arc * fade_in * fade_out

    # Strictly mono-centered stereo output
    return np.stack([bass_mono, bass_mono], axis=1)


# ---------------------------------------------------------------------------
# OPTIONAL SCORE OVERRIDE LOADER (audio/score_stem.wav)
# ---------------------------------------------------------------------------

def load_score_override(path: Path) -> np.ndarray:
    """Load an optional external audio/score_stem.wav and conform to 90.0s @ 48 kHz stereo."""
    cmd = [
        "ffmpeg", "-v", "error", "-i", str(path),
        "-ar", str(SR), "-ac", "2", "-f", "f32le", "pipe:1",
    ]
    res = subprocess.run(cmd, check=True, stdout=subprocess.PIPE)
    raw = np.frombuffer(res.stdout, dtype=np.float32).astype(np.float64).reshape(-1, 2)
    out = np.zeros((N_SAMPLES, 2), dtype=np.float64)
    cnt = min(N_SAMPLES, raw.shape[0])
    out[:cnt] = raw[:cnt]
    # Apply smooth 1.5s fade-in and 2.2s fade-out so override blends cleanly
    t = np.arange(N_SAMPLES, dtype=np.float64) / SR
    fade_in = 0.5 - 0.5 * np.cos(math.pi * np.clip(t / 1.5, 0.0, 1.0))
    fade_out = 0.5 + 0.5 * np.cos(math.pi * np.clip((t - 87.8) / 2.2, 0.0, 1.0))
    out *= (fade_in * fade_out)[:, None]
    return out


# ---------------------------------------------------------------------------
# BROADCAST MASTERING CHAIN + EBU R128 CALIBRATION
# ---------------------------------------------------------------------------

def enforce_mono_below_hz(stereo: np.ndarray, cutoff_hz: float = 75.0) -> np.ndarray:
    """Keep all energy below cutoff_hz strictly mono-centered; preserve stereo above."""
    sos_lo = signal.butter(4, cutoff_hz, btype="lowpass", fs=SR, output="sos")
    lo = apply_sos_stereo(stereo, sos_lo, zero_phase=True)
    hi = stereo - lo
    lo_mono = 0.5 * (lo[:, 0] + lo[:, 1])
    out = np.empty_like(stereo)
    out[:, 0] = lo_mono + hi[:, 0]
    out[:, 1] = lo_mono + hi[:, 1]
    return out


def gentle_glue_compressor(
    stereo: np.ndarray,
    threshold_db: float = -16.0,
    ratio: float = 1.85,
    attack_ms: float = 38.0,
    release_ms: float = 320.0,
) -> np.ndarray:
    """
    Musical stereo-linked RMS glue compressor preserving wide cinematic LRA (>= 8 LU).
    """
    # Compute smooth linked RMS envelope in 10 ms blocks (fast & artifact-free)
    hop = 128
    mono_sq = 0.5 * (stereo[:, 0] ** 2 + stereo[:, 1] ** 2)
    n_blocks = (len(mono_sq) + hop - 1) // hop
    padded = np.pad(mono_sq, (0, n_blocks * hop - len(mono_sq)))
    rms_blocks = np.sqrt(np.mean(padded.reshape(n_blocks, hop), axis=1) + 1e-12)
    level_db = 20.0 * np.log10(rms_blocks)

    # Soft-knee 6 dB compression transfer curve
    knee = 6.0
    over = level_db - threshold_db
    gr_db = np.zeros_like(level_db)
    in_knee = (over > -knee * 0.5) & (over < knee * 0.5)
    above = over >= knee * 0.5
    gr_db[in_knee] = (1.0 / ratio - 1.0) * ((over[in_knee] + knee * 0.5) ** 2) / (2.0 * knee)
    gr_db[above] = (1.0 / ratio - 1.0) * over[above]

    # Smooth attack/release ballistics on gain reduction curve
    dt_blk = hop / SR
    a_att = math.exp(-dt_blk / (attack_ms * 0.001))
    a_rel = math.exp(-dt_blk / (release_ms * 0.001))
    smooth_gr = np.zeros_like(gr_db)
    cur = 0.0
    for i, g in enumerate(gr_db):
        coeff = a_att if g < cur else a_rel
        cur = coeff * cur + (1.0 - coeff) * g
        smooth_gr[i] = cur

    gain_blk = 10.0 ** (smooth_gr / 20.0)
    idx_full = np.arange(len(stereo), dtype=np.float64) / hop
    gain_full = np.interp(idx_full, np.arange(n_blocks, dtype=np.float64), gain_blk)
    return stereo * gain_full[:, None]


def true_peak_limiter(stereo: np.ndarray, ceiling_dbtp: float = -1.35) -> np.ndarray:
    """
    Transparent lookahead 4x-oversampled true-peak limiter guaranteeing <= -1.0 dBTP.
    """
    ceiling = 10.0 ** (ceiling_dbtp / 20.0)
    # 4x polyphase oversampled peak envelope for exact inter-sample true-peak protection
    os_l = signal.resample_poly(stereo[:, 0], 4, 1)
    os_r = signal.resample_poly(stereo[:, 1], 4, 1)
    os_abs = np.maximum(np.abs(os_l), np.abs(os_r))
    # Max over each 4-sample group -> per-sample true peak
    n = len(stereo)
    tp_env = np.max(os_abs[:n * 4].reshape(n, 4), axis=1)

    # Lookahead maximum filter (6 ms) so gain smoothly ducks before transients arrive
    lookahead = int(round(0.006 * SR))
    # Fast sliding-window max via stride/block envelope
    blk = 32
    nb = (n + blk - 1) // blk
    pad_tp = np.pad(tp_env, (0, nb * blk - n))
    blk_max = np.max(pad_tp.reshape(nb, blk), axis=1)
    la_blks = max(1, lookahead // blk)
    # Forward lookahead max across la_blks
    win_max = np.copy(blk_max)
    for k in range(1, la_blks + 1):
        win_max[:-k] = np.maximum(win_max[:-k], blk_max[k:])

    req_gain = np.minimum(1.0, ceiling / np.maximum(win_max, 1e-9))
    # Smooth release (90 ms) & fast attack (2 ms)
    dt_blk = blk / SR
    a_att = math.exp(-dt_blk / 0.0018)
    a_rel = math.exp(-dt_blk / 0.095)
    g_smooth = np.ones_like(req_gain)
    cur = 1.0
    for i, g in enumerate(req_gain):
        coeff = a_att if g < cur else a_rel
        cur = coeff * cur + (1.0 - coeff) * g
        g_smooth[i] = min(cur, g)

    gain_full = np.interp(
        np.arange(n, dtype=np.float64) / blk,
        np.arange(nb, dtype=np.float64),
        g_smooth,
    )
    out = stereo * gain_full[:, None]
    # Hard safety clip strictly at ceiling (should rarely/never engage)
    return np.clip(out, -ceiling, ceiling)


def measure_ebur128(wav_path: Path) -> Dict[str, float]:
    """Run ffmpeg ebur128=peak=true and parse Integrated LUFS, LRA, and True Peak dBTP."""
    cmd = [
        "ffmpeg", "-hide_banner", "-nostats",
        "-i", str(wav_path),
        "-af", "ebur128=peak=true",
        "-f", "null", "-",
    ]
    res = subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    text = res.stderr
    metrics: Dict[str, float] = {}

    # Parse Summary section at end of ebur128 stderr
    in_summary = False
    for line in text.splitlines():
        s = line.strip()
        if "Summary:" in s:
            in_summary = True
            continue
        if not in_summary:
            continue
        if s.startswith("I:"):
            metrics["lufs"] = float(s.split()[1])
        elif s.startswith("LRA:"):
            metrics["lra"] = float(s.split()[1])
        elif s.startswith("Peak:"):
            metrics["true_peak_dbtp"] = float(s.split()[1])
    return metrics


def master_stems(
    stem1_score: np.ndarray,
    stem2_foley: np.ndarray,
    stem3_bass: np.ndarray,
    target_lufs: float = -14.0,
) -> Tuple[np.ndarray, Dict[str, float]]:
    """
    Combine all 3 stems and apply cinema broadcast mastering:
    - 28 Hz rumble high-pass
    - Mono-centered low-end below 75 Hz
    - -2.5 dB low-mid mud carve at 300 Hz (Q=1.1)
    - +1.5 dB silky air sheen high-shelf at 10 kHz
    - World-sound stem lifted +2.75 dB against the score
    - Gentle glue bus compression (preserving LRA >= 8 LU)
    - Iterative EBU R128 loudness calibration + 4x true-peak ceiling <= -1.0 dBTP
    """
    # Cinema balance: Score lush and expressive, Foley vivid & atmospheric, Bass warm & grounded.
    # The world-sound stem sits FOLEY_LIFT_DB above its original 1.12 fader so the lagoon,
    # bicycle, birdsong and bells read clearly under the score (loudness is re-calibrated below).
    foley_gain = 1.12 * (10.0 ** (FOLEY_LIFT_DB / 20.0))
    mix = 1.00 * stem1_score + foley_gain * stem2_foley + 0.72 * stem3_bass

    # 1. Clean 28 Hz sub-sonic rumble high-pass
    sos_hp28 = signal.butter(4, 28.0, btype="highpass", fs=SR, output="sos")
    mix = apply_sos_stereo(mix, sos_hp28, zero_phase=True)

    # 2. Strictly mono-centered low-end below 75 Hz
    mix = enforce_mono_below_hz(mix, cutoff_hz=75.0)

    # 3. Clean low-mid mud carve (-2.5 dB @ 300 Hz, covering 250-350 Hz)
    sos_carve = rbj_peaking_sos(300.0, q=1.1, gain_db=-2.5)
    mix = apply_sos_stereo(mix, sos_carve)

    # 4. Silky +1.5 dB 10 kHz cinema air sheen
    sos_air = rbj_highshelf_sos(10000.0, slope=0.8, gain_db=1.5)
    mix = apply_sos_stereo(mix, sos_air)

    # 5. Gentle glue bus compression (only kissing loud orchestral swells; preserves LRA >= 8 LU!)
    mix = gentle_glue_compressor(mix, threshold_db=-9.5, ratio=1.55, attack_ms=42.0, release_ms=340.0)

    # 6. Smooth master fade-in (0-1.5s) and resolution to silence (87.8-90.0s)
    t = np.arange(N_SAMPLES, dtype=np.float64) / SR
    fade_in = 0.5 - 0.5 * np.cos(math.pi * np.clip(t / 1.5, 0.0, 1.0))
    fade_out = 0.5 + 0.5 * np.cos(math.pi * np.clip((t - 87.8) / 2.2, 0.0, 1.0))
    mix *= (fade_in * fade_out)[:, None]
    # Exact digital silence on final 40 ms
    mix[-int(0.04 * SR):, :] = 0.0

    # 7. Iterative EBU R128 loudness calibration + 4x true-peak ceiling (-1.35 dBTP)
    gain_db = 0.0
    metrics: Dict[str, float] = {}
    master = mix
    for iteration in range(3):
        scaled = mix * (10.0 ** (gain_db / 20.0))
        master = true_peak_limiter(scaled, ceiling_dbtp=-1.35)
        master[-int(0.04 * SR):, :] = 0.0
        write_wav_24bit(MASTER_PATH, master, SR)
        metrics = measure_ebur128(MASTER_PATH)
        err = target_lufs - metrics.get("lufs", target_lufs)
        if abs(err) <= 0.25 and metrics.get("true_peak_dbtp", 0.0) <= -1.05:
            break
        gain_db += err

    return master, metrics


# ---------------------------------------------------------------------------
# Main CLI Entry Point
# ---------------------------------------------------------------------------

def main() -> int:
    parser = argparse.ArgumentParser(description="Synthesize 90s 48kHz/24-bit 3-stem cinema soundtrack.")
    parser.add_argument("--force-synth", action="store_true", help="Ignore audio/score_stem.wav override.")
    args = parser.parse_args()

    t_start = time.time()
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    STEMS_DIR.mkdir(parents=True, exist_ok=True)

    print("[audio_synth] Generating 4.5-second decorrelated stereo hall convolution IR...")
    hall_ir = generate_hall_ir(duration_sec=4.5, seed=2026)

    if SCORE_OVERRIDE_PATH.exists() and not args.force_synth:
        print(f"[audio_synth] Loading Stem 1 override from {SCORE_OVERRIDE_PATH}...")
        stem1 = load_score_override(SCORE_OVERRIDE_PATH)
    else:
        print("[audio_synth] Synthesizing Stem 1 — Warm Organic Cinema Score (Ghibli / Shinkai)...")
        stem1 = synthesize_stem1_score(hall_ir, seed=1042)

    print("[audio_synth] Synthesizing Stem 2 — Frame-Accurate Spatial World Foley...")
    stem2 = synthesize_stem2_foley(hall_ir, seed=3088)

    print("[audio_synth] Synthesizing Stem 3 — Warm Low-End Contrabass & Sub Foundation...")
    stem3 = synthesize_stem3_bass(seed=5077)

    # Save individual 48 kHz / 24-bit stems for inspection (lightly peak-protected)
    print("[audio_synth] Writing individual 48 kHz / 24-bit stereo stems to audio/stems/...")
    write_wav_24bit(STEMS_DIR / "stem1_score.wav", np.clip(stem1, -0.95, 0.95), SR, seed=9101)
    write_wav_24bit(STEMS_DIR / "stem2_foley.wav", np.clip(stem2, -0.95, 0.95), SR, seed=9102)
    write_wav_24bit(STEMS_DIR / "stem3_bass.wav", np.clip(stem3, -0.95, 0.95), SR, seed=9103)

    print("[audio_synth] Running broadcast mastering & EBU R128 loudness calibration...")
    _, metrics = master_stems(stem1, stem2, stem3, target_lufs=-14.0)

    elapsed = time.time() - t_start
    print(
        f"[audio_synth] Done in {elapsed:.1f}s -> {MASTER_PATH}\n"
        f"  Integrated Loudness : {metrics.get('lufs', float('nan')):.2f} LUFS (target -14.0 +/- 1.5)\n"
        f"  True Peak           : {metrics.get('true_peak_dbtp', float('nan')):.2f} dBTP (ceiling <= -1.0)\n"
        f"  Loudness Range (LRA): {metrics.get('lra', float('nan')):.2f} LU (target >= 8.0)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
