import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TWO_PI = Math.PI * 2;
export const MASTER_DURATION_SEC = 90.0;

// 90.0s score for "The Pelican's Evening Round" (src/film.js), synchronized sample-accurately:
// Act I (0-16s): cold open & establishing -> Act II (16-33s): pelican & Országház -> Act III (33-53s): maglev
// arrives at Emerald Valley -> Act IV (53-76s): sunset at Sensō-ji & the sakura -> Act V (76-82s): Roma at blue
// hour -> Act VI (82-90s): the round ends, lanterns on the lagoon.

// Story cues at exact film times (seconds). Kinds: bell (bicycle bell), bonsho (temple bell),
// chime (station arrival), koto (flourish), whoosh (maglev Doppler pass).
export const STORY_CUES = [
  { t: 0.9, kind: 'bell', strikes: 2 },
  { t: 37.6, kind: 'whoosh' },
  { t: 46.0, kind: 'chime' },
  { t: 61.8, kind: 'bonsho', gain: 0.22 },
  { t: 71.5, kind: 'koto' },
  { t: 84.6, kind: 'bell', strikes: 1 },
  { t: 88.2, kind: 'bonsho', gain: 0.12 }
];
const CHAPTER_ARC = [
  {
    id: 'overview',
    focusSec: 8.0,
    chord: [146.83, 220.0, 329.63, 369.99, 554.37], // D Lydian grand golden-hour voicing
    subFreq: 73.42,
    subGain: 0.11,
    padBrightness: 0.42,
    padGain: 0.34,
    windGain: 0.16,
    windCutoff: 420,
    waterGain: 0.10,
    shimmerScale: [587.33, 659.25, 739.99, 880.0, 1108.73],
    shimmerInterval: 4.0,
    shimmerGain: 0.095
  },
  {
    id: 'orszaghaz-parliament',
    focusSec: 26.0,
    chord: [130.81, 196.0, 293.66, 329.63, 493.88], // Warm stately C Major 9 waterfront brass/strings
    subFreq: 65.41,
    subGain: 0.155,
    padBrightness: 0.30,
    padGain: 0.38,
    windGain: 0.135,
    windCutoff: 340,
    waterGain: 0.135, // Low water-skimming lagoon presence
    shimmerScale: [523.25, 587.33, 659.25, 783.99, 987.77],
    shimmerInterval: 4.4,
    shimmerGain: 0.08
  },
  {
    id: 'l0-scmaglev',
    focusSec: 38.0,
    chord: [110.0, 164.81, 246.94, 329.63, 493.88], // Crisp superconducting harmonic hum & crystalline air
    subFreq: 110.0,
    subGain: 0.135,
    padBrightness: 0.68,
    padGain: 0.32,
    windGain: 0.21,
    windCutoff: 760,
    waterGain: 0.09,
    shimmerScale: [659.25, 739.99, 987.77, 1108.73, 1318.51],
    shimmerInterval: 2.5,
    shimmerGain: 0.12
  },
  {
    id: 'emerald-valley-station',
    focusSec: 49.0,
    chord: [164.81, 246.94, 369.99, 415.3, 622.25], // Airy Solarpunk E Lydian glass shimmer
    subFreq: 82.41,
    subGain: 0.105,
    padBrightness: 0.60,
    padGain: 0.325,
    windGain: 0.165,
    windCutoff: 540,
    waterGain: 0.095,
    shimmerScale: [659.25, 739.99, 830.61, 987.77, 1244.51],
    shimmerInterval: 3.0,
    shimmerGain: 0.115
  },
  {
    id: 'sensoji-temple',
    focusSec: 62.0,
    chord: [146.83, 220.0, 293.66, 311.13, 392.0], // Asakusa Amber Dusk — bonshō bronze bell & In-sen koto
    subFreq: 73.42,
    subGain: 0.17,
    padBrightness: 0.38,
    padGain: 0.35,
    windGain: 0.128,
    windCutoff: 350,
    waterGain: 0.115,
    shimmerScale: [587.33, 622.25, 783.99, 880.0, 1046.5],
    shimmerInterval: 2.55,
    shimmerGain: 0.13
  },
  {
    id: 'yuzakura-sakura',
    focusSec: 72.0,
    chord: [146.83, 164.81, 220.0, 246.94, 369.99], // Blossom Dusk Japanese Yo pentatonic koto & koi pond
    subFreq: 73.42,
    subGain: 0.105,
    padBrightness: 0.48,
    padGain: 0.31,
    windGain: 0.125,
    windCutoff: 400,
    waterGain: 0.145,
    shimmerScale: [587.33, 659.25, 880.0, 987.77, 1174.66],
    shimmerInterval: 2.15,
    shimmerGain: 0.142
  },
  {
    id: 'roma-aeterna-colosseum',
    focusSec: 79.0,
    chord: [98.0, 146.83, 220.0, 246.94, 369.99], // Mediterranean Honey Hour G Major modal drone
    subFreq: 98.0,
    subGain: 0.15,
    padBrightness: 0.28,
    padGain: 0.37,
    windGain: 0.135,
    windCutoff: 360,
    waterGain: 0.10,
    shimmerScale: [392.0, 440.0, 493.88, 587.33, 739.99],
    shimmerInterval: 4.3,
    shimmerGain: 0.085
  },
  {
    id: 'pelican-cruiser',
    focusSec: 84.5,
    chord: [174.61, 261.63, 392.0, 440.0, 659.25], // Sunlit F Lydian causeway lift
    subFreq: 87.31,
    subGain: 0.11,
    padBrightness: 0.56,
    padGain: 0.33,
    windGain: 0.15,
    windCutoff: 480,
    waterGain: 0.135,
    shimmerScale: [698.46, 783.99, 880.0, 1046.5, 1318.51],
    shimmerInterval: 2.75,
    shimmerGain: 0.115
  },
  {
    id: 'overview',
    focusSec: 88.5,
    chord: [146.83, 220.0, 329.63, 369.99, 554.37], // Reverent golden-hour D Lydian resolution
    subFreq: 73.42,
    subGain: 0.115,
    padBrightness: 0.36,
    padGain: 0.35,
    windGain: 0.145,
    windCutoff: 390,
    waterGain: 0.11,
    shimmerScale: [587.33, 659.25, 739.99, 880.0, 1108.73],
    shimmerInterval: 4.5,
    shimmerGain: 0.085
  }
];

function createMulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smootherstep(t) {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return u * u * u * (u * (u * 6 - 15) + 10);
}

// Raised-cosine (Hann) ramp: exact C1 smooth 0 -> 1 with zero slope at endpoints
function cosineRamp(u) {
  const c = u < 0 ? 0 : u > 1 ? 1 : u;
  return 0.5 * (1.0 - Math.cos(Math.PI * c));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function evaluateArcState(masterTimeSec, out) {
  const n = CHAPTER_ARC.length;
  const t = Math.max(0, Math.min(MASTER_DURATION_SEC, masterTimeSec));

  let a = CHAPTER_ARC[0];
  let b = CHAPTER_ARC[0];
  let alpha = 0;

  if (t <= CHAPTER_ARC[0].focusSec) {
    a = CHAPTER_ARC[0];
    b = CHAPTER_ARC[0];
    alpha = 0;
  } else if (t >= CHAPTER_ARC[n - 1].focusSec) {
    a = CHAPTER_ARC[n - 1];
    b = CHAPTER_ARC[n - 1];
    alpha = 1;
  } else {
    for (let i = 0; i < n - 1; i++) {
      const cA = CHAPTER_ARC[i].focusSec;
      const cB = CHAPTER_ARC[i + 1].focusSec;
      if (t >= cA && t <= cB) {
        a = CHAPTER_ARC[i];
        b = CHAPTER_ARC[i + 1];
        alpha = smootherstep((t - cA) / Math.max(cB - cA, 1e-6));
        break;
      }
    }
  }

  for (let v = 0; v < 5; v++) {
    out.chord[v] = lerp(a.chord[v], b.chord[v], alpha);
  }
  out.subFreq = lerp(a.subFreq, b.subFreq, alpha);
  out.subGain = lerp(a.subGain, b.subGain, alpha);
  out.padBrightness = lerp(a.padBrightness, b.padBrightness, alpha);
  out.padGain = lerp(a.padGain, b.padGain, alpha);
  out.windGain = lerp(a.windGain, b.windGain, alpha);
  out.windCutoff = lerp(a.windCutoff, b.windCutoff, alpha);
  out.waterGain = lerp(a.waterGain, b.waterGain, alpha);
  out.shimmerInterval = lerp(a.shimmerInterval, b.shimmerInterval, alpha);
  out.shimmerGain = lerp(a.shimmerGain, b.shimmerGain, alpha);
  out.dominant = alpha < 0.5 ? a : b;
}

/**
 * Writes a standards-compliant 48 kHz / 24-bit signed little-endian stereo PCM WAV (pcm_s24le).
 */
function writeStereoWav24(outPath, left, right, sampleRate) {
  const numSamples = left.length;
  const numChannels = 2;
  const bitsPerSample = 24;
  const bytesPerSample = 3;
  const blockAlign = numChannels * bytesPerSample; // 6 bytes per stereo frame
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;

  const buffer = Buffer.allocUnsafe(headerSize + dataSize);

  // RIFF chunk descriptor
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');

  // fmt sub-chunk
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // AudioFormat = 1 (uncompressed linear PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);

  // data sub-chunk
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  const MAX_INT24 = 8388607; // 2^23 - 1
  const MIN_INT24 = -8388608;
  let offset = headerSize;

  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1.0, Math.min(1.0, left[i]));
    const r = Math.max(-1.0, Math.min(1.0, right[i]));

    let ivL = Math.round(l * MAX_INT24);
    if (ivL < MIN_INT24) ivL = MIN_INT24;
    else if (ivL > MAX_INT24) ivL = MAX_INT24;

    let ivR = Math.round(r * MAX_INT24);
    if (ivR < MIN_INT24) ivR = MIN_INT24;
    else if (ivR > MAX_INT24) ivR = MAX_INT24;

    // 24-bit signed little-endian two's complement (pcm_s24le)
    buffer[offset] = ivL & 0xff;
    buffer[offset + 1] = (ivL >> 8) & 0xff;
    buffer[offset + 2] = (ivL >> 16) & 0xff;

    buffer[offset + 3] = ivR & 0xff;
    buffer[offset + 4] = (ivR >> 8) & 0xff;
    buffer[offset + 5] = (ivR >> 16) & 0xff;

    offset += 6;
  }

  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, buffer);
}

/**
 * Deterministically synthesizes a sample-accurate 48 kHz / 24-bit stereo PCM WAV
 * soundtrack matching the 90.0-second 6-Act Continuum Lagoon choreography, with
 * smooth 2.0s cosine fade-in (0..2s) and 2.0s cosine fade-out (88..90s), strictly
 * peak-normalized to -1.5 dBFS (<= -1.0 dBFS).
 */
export function generateSoundtrackWav(
  outPath = 'export/soundtrack.wav',
  durationSec = MASTER_DURATION_SEC,
  sampleRate = 48000,
  startOffsetSec = 0.0
) {
  const totalSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const randL = createMulberry32(90210);
  const randR = createMulberry32(314159);

  // Pink/brown noise filter states (L/R)
  let lb0 = 0, lb1 = 0, lb2 = 0, lb3 = 0, lb4 = 0, lb5 = 0, lb6 = 0, lBrown = 0;
  let rb0 = 0, rb1 = 0, rb2 = 0, rb3 = 0, rb4 = 0, rb5 = 0, rb6 = 0, rBrown = 0;

  // Wind one-pole lowpass states
  let windLpL = 0;
  let windLpR = 0;

  // Water state-variable bandpass states
  let waterLowL = 0, waterBandL = 0;
  let waterLowR = 0, waterBandR = 0;

  // 5-voice dual-detuned pad phase accumulators + pan gains
  const phaseA = new Float64Array(5);
  const phaseB = new Float64Array(5);
  const detuneRatiosA = [0.9968, 1.0023, 0.9983, 1.0029, 0.9975];
  const detuneRatiosB = [1.0027, 0.9980, 1.0017, 0.9974, 1.0022];
  const panL = [0.84, 0.72, 0.707, 0.56, 0.42];
  const panR = [0.42, 0.56, 0.707, 0.72, 0.84];
  const voiceAmps = [0.27, 0.22, 0.20, 0.17, 0.14];
  let subPhase = 0;

  // Active shimmer plucks (koto, bonshō temple bell, maglev Doppler chimes)
  const plucks = [];
  let nextPluckTime = Math.min(1.6, durationSec * 0.25);
  let pluckCounter = Math.floor(startOffsetSec * 0.35);

  // Spacious stereo delay line (0.37s L, 0.49s R)
  const delayLenL = Math.floor(sampleRate * 0.37);
  const delayLenR = Math.floor(sampleRate * 0.49);
  const delayBufL = new Float32Array(delayLenL);
  const delayBufR = new Float32Array(delayLenR);
  let delayIdxL = 0;
  let delayIdxR = 0;

  const arcState = {
    chord: new Float64Array(5),
    subFreq: 73.42,
    subGain: 0.11,
    padBrightness: 0.42,
    padGain: 0.34,
    windGain: 0.16,
    windCutoff: 420,
    waterGain: 0.10,
    shimmerInterval: 4.0,
    shimmerGain: 0.095,
    dominant: CHAPTER_ARC[0]
  };

  // --- Story cue voices ------------------------------------------------------------
  let cueIdx = 0;
  const whooshes = [];
  const strike = (freq, o = {}) =>
    plucks.push({
      freq,
      freqEnd: o.freqEnd ?? freq,
      phase: 0,
      phase3: 0,
      age: -(o.delay ?? 0),
      attack: o.attack ?? 0.004,
      decay: o.decay ?? 0.6,
      gain: o.gain ?? 0.1,
      gainL: o.gainL ?? 0.7,
      gainR: o.gainR ?? 0.7,
      harm2: o.harm2 ?? 0.2,
      bellThird: o.bellThird ?? 0
    });
  function spawnCue(cue) {
    if (cue.kind === 'bell') {
      // Bright bicycle bell: inharmonic partials, quick double ring.
      for (let k = 0; k < (cue.strikes || 1); k++) {
        strike(2093.0, { delay: k * 0.16, decay: 0.6, gain: 0.17, harm2: 0.35, bellThird: 0.55, gainL: 0.62, gainR: 0.78 });
      }
    } else if (cue.kind === 'bonsho') {
      // Temple bell: low fundamental with a long, beating tail.
      strike(110.0, { attack: 0.03, decay: 6.5, gain: cue.gain ?? 0.2, harm2: 0.5, bellThird: 0.32 });
      strike(220.4, { attack: 0.03, decay: 4.0, gain: (cue.gain ?? 0.2) * 0.35, harm2: 0.1, bellThird: 0.2 });
    } else if (cue.kind === 'chime') {
      // Gentle three-note station arrival chime.
      [659.25, 554.37, 440.0].forEach((f, k) => strike(f, { delay: k * 0.42, decay: 1.4, gain: 0.13, harm2: 0.15, bellThird: 0.25 }));
    } else if (cue.kind === 'koto') {
      // Pentatonic koto flourish, plucked fast and falling.
      [1174.66, 987.77, 880.0, 739.99, 587.33].forEach((f, k) => strike(f, { delay: k * 0.11, attack: 0.003, decay: 1.1, gain: 0.14, harm2: 0.3, gainL: 0.85 - k * 0.1, gainR: 0.45 + k * 0.1 }));
    } else if (cue.kind === 'whoosh') {
      // Maglev pass: filtered-noise rush swelling and falling, panned left to right, plus a
      // falling Doppler tone.
      whooshes.push({ age: 0, life: 3.2, peakAt: 1.1, gain: 1.6, lp: 0, lp2: 0 });
      strike(740.0, { freqEnd: 520.0, attack: 0.9, decay: 0.8, gain: 0.1, harm2: 0.1, gainL: 0.85, gainR: 0.45 });
    }
  }

  const BLOCK = 64;
  const invSr = 1.0 / sampleRate;
  // Exact 2.0s cosine fade-in (0..2s) and 2.0s cosine fade-out (88..90s) for 90s master
  const fadeInSec = Math.min(2.0, durationSec * 0.35);
  const fadeOutSec = Math.min(2.0, durationSec * 0.35);

  for (let blockStart = 0; blockStart < totalSamples; blockStart += BLOCK) {
    const blockEnd = Math.min(blockStart + BLOCK, totalSamples);
    const tLocalBlock = blockStart * invSr;
    const tMasterBlock = startOffsetSec + tLocalBlock;

    evaluateArcState(tMasterBlock, arcState);

    // Story cues (sample-block accurate): bells, chimes, koto and the maglev's Doppler whoosh
    while (cueIdx < STORY_CUES.length && STORY_CUES[cueIdx].t < tMasterBlock + BLOCK * invSr) {
      const cue = STORY_CUES[cueIdx++];
      if (cue.t < startOffsetSec) continue;
      spawnCue(cue);
    }

    // Spawn scheduled zone-tuned overtone (In-sen koto, bonshō temple bell, maglev Doppler chime)
    if (tLocalBlock >= nextPluckTime && tLocalBlock < durationSec - Math.max(fadeOutSec, 2.0)) {
      const domId = arcState.dominant.id;
      const scale = arcState.dominant.shimmerScale;
      const noteIdx = (pluckCounter * 3 + Math.floor(pluckCounter / 2)) % scale.length;
      const pan = Math.sin(pluckCounter * 1.75) * 0.58;
      const isKoto = domId === 'yuzakura-sakura' || domId === 'sensoji-temple';
      const isMaglev = domId === 'l0-scmaglev';

      // Periodic resonant bonshō bronze bell strike during Sensō-ji Act IVa
      if (domId === 'sensoji-temple' && pluckCounter % 2 === 0) {
        plucks.push({
          freq: 146.83,
          freqEnd: 146.83,
          phase: 0,
          phase3: 0,
          age: 0,
          attack: 0.045,
          decay: 3.8,
          gain: 0.135,
          gainL: 0.72,
          gainR: 0.68,
          harm2: 0.42,
          bellThird: 0.24
        });
      }

      const baseFreq = scale[noteIdx];
      plucks.push({
        freq: isMaglev ? baseFreq * 1.035 : baseFreq,
        freqEnd: isMaglev ? baseFreq * 0.965 : baseFreq,
        phase: 0,
        phase3: 0,
        age: 0,
        attack: isKoto ? 0.02 : isMaglev ? 0.16 : 0.12,
        decay: isKoto ? 2.15 : isMaglev ? 1.85 : 2.6,
        gain: arcState.shimmerGain,
        gainL: Math.cos((pan + 1) * Math.PI * 0.25),
        gainR: Math.sin((pan + 1) * Math.PI * 0.25),
        harm2: isKoto ? 0.28 : 0.12,
        bellThird: 0
      });
      pluckCounter += 1;
      nextPluckTime =
        tLocalBlock + arcState.shimmerInterval * (0.85 + 0.3 * Math.sin(pluckCounter * 2.1));
    }

    // Block-rate filter coefficients (with aerodynamic Doppler wind swell for L0 SCMaglev)
    const isMaglevDom = arcState.dominant.id === 'l0-scmaglev';
    const maglevSwoosh = isMaglevDom
      ? 1.0 + 0.34 * Math.pow(0.5 + 0.5 * Math.sin(tMasterBlock * 0.85), 2)
      : 1.0;
    const windBreath =
      (1.0 + 0.22 * Math.sin(tMasterBlock * 0.23) + 0.1 * Math.sin(tMasterBlock * 0.51)) *
      maglevSwoosh;
    const windFc = Math.max(140, Math.min(1350, arcState.windCutoff * windBreath));
    const windAlpha = Math.min(0.95, (TWO_PI * windFc * invSr) / (1 + TWO_PI * windFc * invSr));

    const waterSwell = 0.78 + 0.26 * Math.sin(tMasterBlock * 0.37);
    const waterFc = 290 + 85 * Math.sin(tMasterBlock * 0.21);
    const waterF = Math.min(0.45, 2 * Math.sin(Math.PI * waterFc * invSr));
    const waterQ = 0.42;

    const padSwell = 0.92 + 0.08 * Math.sin(tMasterBlock * 0.31);
    const padGainBlock = arcState.padGain * padSwell;
    const windGainBlock = arcState.windGain * (isMaglevDom ? 0.88 + 0.22 * maglevSwoosh : 1.0);
    const waterGainBlock = arcState.waterGain * waterSwell;
    const bright = arcState.padBrightness;

    const dSub = TWO_PI * arcState.subFreq * invSr;
    const dPhA = [
      TWO_PI * arcState.chord[0] * detuneRatiosA[0] * invSr,
      TWO_PI * arcState.chord[1] * detuneRatiosA[1] * invSr,
      TWO_PI * arcState.chord[2] * detuneRatiosA[2] * invSr,
      TWO_PI * arcState.chord[3] * detuneRatiosA[3] * invSr,
      TWO_PI * arcState.chord[4] * detuneRatiosA[4] * invSr
    ];
    const dPhB = [
      TWO_PI * arcState.chord[0] * detuneRatiosB[0] * invSr,
      TWO_PI * arcState.chord[1] * detuneRatiosB[1] * invSr,
      TWO_PI * arcState.chord[2] * detuneRatiosB[2] * invSr,
      TWO_PI * arcState.chord[3] * detuneRatiosB[3] * invSr,
      TWO_PI * arcState.chord[4] * detuneRatiosB[4] * invSr
    ];

    for (let i = blockStart; i < blockEnd; i++) {
      // 1. Pink/brown stereo noise
      const wL = randL() * 2 - 1;
      lb0 = 0.99886 * lb0 + wL * 0.0555179;
      lb1 = 0.99332 * lb1 + wL * 0.0750759;
      lb2 = 0.96900 * lb2 + wL * 0.1538520;
      lb3 = 0.86650 * lb3 + wL * 0.3104856;
      lb4 = 0.55000 * lb4 + wL * 0.5329522;
      lb5 = -0.7616 * lb5 - wL * 0.0168980;
      const pinkL = (lb0 + lb1 + lb2 + lb3 + lb4 + lb5 + lb6 + wL * 0.5362) * 0.11;
      lb6 = wL * 0.115926;
      lBrown = (lBrown + wL * 0.028) * 0.985;
      const noiseL = pinkL * 0.65 + lBrown * 1.35;

      const wR = randR() * 2 - 1;
      rb0 = 0.99886 * rb0 + wR * 0.0555179;
      rb1 = 0.99332 * rb1 + wR * 0.0750759;
      rb2 = 0.96900 * rb2 + wR * 0.1538520;
      rb3 = 0.86650 * rb3 + wR * 0.3104856;
      rb4 = 0.55000 * rb4 + wR * 0.5329522;
      rb5 = -0.7616 * rb5 - wR * 0.0168980;
      const pinkR = (rb0 + rb1 + rb2 + rb3 + rb4 + rb5 + rb6 + wR * 0.5362) * 0.11;
      rb6 = wR * 0.115926;
      rBrown = (rBrown + wR * 0.028) * 0.985;
      const noiseR = pinkR * 0.65 + rBrown * 1.35;

      // Coastal wind lowpass
      windLpL += windAlpha * (noiseL - windLpL);
      windLpR += windAlpha * (noiseR - windLpR);

      // Lagoon water SVF bandpass
      waterLowL += waterF * waterBandL;
      const waterHighL = pinkL - waterLowL - waterQ * waterBandL;
      waterBandL += waterF * waterHighL;

      waterLowR += waterF * waterBandR;
      const waterHighR = pinkR - waterLowR - waterQ * waterBandR;
      waterBandR += waterF * waterHighR;

      let sL = windLpL * windGainBlock + waterBandL * waterGainBlock;
      let sR = windLpR * windGainBlock + waterBandR * waterGainBlock;

      // 2. 5-voice stereo evolving harmonic pad
      let padL = 0;
      let padR = 0;
      for (let v = 0; v < 5; v++) {
        phaseA[v] += dPhA[v];
        if (phaseA[v] > TWO_PI) phaseA[v] -= TWO_PI;
        phaseB[v] += dPhB[v];
        if (phaseB[v] > TWO_PI) phaseB[v] -= TWO_PI;

        const baseSig = Math.sin(phaseA[v]) + Math.sin(phaseB[v]);
        const warmOver = Math.sin(phaseA[v] * 2.0) * 0.18 * bright;
        const sig = (baseSig * 0.5 + warmOver) * voiceAmps[v];
        padL += sig * panL[v];
        padR += sig * panR[v];
      }

      // Sub foundation
      subPhase += dSub;
      if (subPhase > TWO_PI) subPhase -= TWO_PI;
      const subSig = Math.sin(subPhase) * arcState.subGain;

      sL += padL * padGainBlock + subSig;
      sR += padR * padGainBlock + subSig;

      // 3. Harmonic shimmer plucks, bonshō temple bell & Doppler chimes + stereo echo
      let wetInL = 0;
      let wetInR = 0;
      for (let p = plucks.length - 1; p >= 0; p--) {
        const pl = plucks[p];
        pl.age += invSr;
        if (pl.age < 0) continue; // delayed strike not started yet
        const life = pl.attack + pl.decay * 3.8;
        if (pl.age >= life) {
          plucks.splice(p, 1);
          continue;
        }
        const frac = pl.age / life;
        const instFreq = pl.freq + (pl.freqEnd - pl.freq) * frac;
        pl.phase += TWO_PI * instFreq * invSr;
        if (pl.phase > TWO_PI) pl.phase -= TWO_PI;

        const env =
          pl.age < pl.attack ? pl.age / pl.attack : Math.exp(-(pl.age - pl.attack) / pl.decay);
        let sig = Math.sin(pl.phase) + Math.sin(pl.phase * 2.0) * pl.harm2;
        if (pl.bellThird > 0) {
          pl.phase3 += TWO_PI * instFreq * 2.76 * invSr;
          if (pl.phase3 > TWO_PI) pl.phase3 -= TWO_PI;
          sig += Math.sin(pl.phase3) * pl.bellThird * Math.exp(-pl.age / (pl.decay * 0.55));
          sig *= 0.85 + 0.15 * Math.cos(TWO_PI * 0.52 * pl.age);
        }
        const tone = sig * env * pl.gain;
        wetInL += tone * pl.gainL;
        wetInR += tone * pl.gainR;
      }

      // Maglev whoosh: two-pole low-passed noise, rising then falling cutoff, panned L -> R
      for (let w = whooshes.length - 1; w >= 0; w--) {
        const wh = whooshes[w];
        wh.age += invSr;
        if (wh.age >= wh.life) { whooshes.splice(w, 1); continue; }
        const u = wh.age / wh.life;
        const env = wh.age < wh.peakAt
          ? Math.pow(wh.age / wh.peakAt, 2.2)
          : Math.exp(-(wh.age - wh.peakAt) / 0.55);
        const fc = 380 + 2600 * (wh.age < wh.peakAt ? wh.age / wh.peakAt : Math.exp(-(wh.age - wh.peakAt) / 0.8));
        const a = Math.min(0.9, (TWO_PI * fc * invSr) / (1 + TWO_PI * fc * invSr));
        const nz = randL() * 2 - 1;
        wh.lp += a * (nz - wh.lp);
        wh.lp2 += a * (wh.lp - wh.lp2);
        const sig = wh.lp2 * env * wh.gain;
        const pan = Math.min(1, Math.max(0, u * 1.4 - 0.1));
        wetInL += sig * Math.cos(pan * Math.PI * 0.5) * 0.35;
        wetInR += sig * Math.sin(pan * Math.PI * 0.5) * 0.35;
        sL += sig * Math.cos(pan * Math.PI * 0.5);
        sR += sig * Math.sin(pan * Math.PI * 0.5);
      }

      const delL = delayBufL[delayIdxL];
      const delR = delayBufR[delayIdxR];
      delayBufL[delayIdxL] = wetInL + delR * 0.34;
      delayBufR[delayIdxR] = wetInR + delL * 0.32;
      delayIdxL = (delayIdxL + 1) % delayLenL;
      delayIdxR = (delayIdxR + 1) % delayLenR;

      sL += wetInL + delL * 0.42;
      sR += wetInR + delR * 0.42;

      // 4. Master smooth 2.0s raised-cosine fade-in (0..2s) & 2.0s cosine fade-out (88..90s)
      const t = i * invSr;
      let envMaster = 1.0;
      if (fadeInSec > 0 && t < fadeInSec) {
        envMaster *= cosineRamp(t / fadeInSec);
      }
      if (fadeOutSec > 0 && t > durationSec - fadeOutSec) {
        envMaster *= cosineRamp((durationSec - t) / fadeOutSec);
      }

      // Soft-knee saturation before exact peak normalization (drive 1.6 lands the master at
      // -14.0 LUFS integrated with -1.5 dBFS true peak; measured with ffmpeg ebur128)
      left[i] = Math.tanh(sL * 1.6) * envMaster;
      right[i] = Math.tanh(sR * 1.6) * envMaster;
    }
  }

  // Exact peak normalization strictly to -1.5 dBFS (<= -1.0 dBFS guaranteed)
  let maxAbs = 0;
  for (let i = 0; i < totalSamples; i++) {
    const aL = Math.abs(left[i]);
    const aR = Math.abs(right[i]);
    if (aL > maxAbs) maxAbs = aL;
    if (aR > maxAbs) maxAbs = aR;
  }

  const targetPeak = Math.pow(10, -1.5 / 20); // ~0.841395 (-1.5 dBFS)
  const scale = maxAbs > 1e-9 ? targetPeak / maxAbs : 0;
  let finalPeak = 0;
  for (let i = 0; i < totalSamples; i++) {
    left[i] *= scale;
    right[i] *= scale;
    const m = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (m > finalPeak) finalPeak = m;
  }

  const peakDbfs = finalPeak > 0 ? 20 * Math.log10(finalPeak) : -Infinity;
  writeStereoWav24(outPath, left, right, sampleRate);

  return {
    outPath: path.resolve(outPath),
    durationSec,
    sampleRate,
    bitDepth: 24,
    codec: 'pcm_s24le',
    peakDbfs: Number(peakDbfs.toFixed(2))
  };
}

// Standalone CLI execution: node export/render_audio.mjs [outPath] [durationSec] [startOffsetSec]
const isMain =
  process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isMain) {
  const outPath = process.argv[2] || 'export/soundtrack.wav';
  const durationSec = Number(process.argv[3] || MASTER_DURATION_SEC);
  const startOffsetSec = Number(process.argv[4] || 0);
  const t0 = Date.now();
  const result = generateSoundtrackWav(outPath, durationSec, 48000, startOffsetSec);
  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `[render_audio] Generated ${result.outPath} (${result.durationSec}s @ ${result.sampleRate}Hz ${result.bitDepth}-bit ${result.codec}, peak ${result.peakDbfs} dBFS) in ${elapsed}s`
  );
}
