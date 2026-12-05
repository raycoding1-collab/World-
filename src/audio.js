import { WORLD_LAYOUT } from './config.js';

// ---------------------------------------------------------------------------
// 6-Act 90.0-Second Cinema Phase Timestamps (Locked to One-Take Master Arc)
// ---------------------------------------------------------------------------

export const CINEMA_AUDIO_PHASES = Object.freeze([
  {
    id: 'act-1-reveal',
    startTime: 0.0,
    endTime: 15.0,
    zoneId: 'overview',
    // Warm Dmaj9 Golden-Hour Establishing Wonder: D3, A3, E4, F#4, C#5
    chord: [146.83, 220.0, 329.63, 369.99, 554.37],
    subFreq: 73.42,
    subGain: 0.042,
    padCutoff: 960,
    padGain: 0.125,
    windGain: 0.072,
    windCutoff: 520,
    waterGain: 0.042,
    arpScale: [293.66, 369.99, 440.0, 554.37, 659.25, 739.99],
    arpRate: 0.42,
    arpDecay: 2.4,
    arpGain: 0.030,
    timbre: 'felt-harp'
  },
  {
    id: 'act-2-promenade',
    startTime: 15.0,
    endTime: 30.0,
    zoneId: 'pelican-cruiser',
    // Playful Warm Pelican Promenade in Dmaj7 / Gmaj7: D3, A3, B3, F#4, D5
    chord: [146.83, 220.0, 246.94, 369.99, 587.33],
    subFreq: 73.42,
    subGain: 0.048,
    padCutoff: 1180,
    padGain: 0.132,
    windGain: 0.056,
    windCutoff: 370,
    waterGain: 0.078,
    arpScale: [369.99, 440.0, 493.88, 587.33, 659.25, 739.99],
    arpRate: 0.56,
    arpDecay: 1.75,
    arpGain: 0.034,
    timbre: 'promenade'
  },
  {
    id: 'act-3-propulsion',
    startTime: 30.0,
    endTime: 46.0,
    zoneId: 'l0-scmaglev',
    // Crisp Rhythmic Propulsion (Bm7 -> Gmaj7 -> Dmaj7): B2, F#3, D4, A4, E5
    chord: [123.47, 185.0, 293.66, 440.0, 659.25],
    subFreq: 61.74,
    subGain: 0.058,
    padCutoff: 1420,
    padGain: 0.145,
    windGain: 0.092,
    windCutoff: 740,
    waterGain: 0.046,
    arpScale: [293.66, 369.99, 440.0, 587.33, 659.25, 880.0],
    arpRate: 0.78,
    arpDecay: 1.45,
    arpGain: 0.036,
    timbre: 'propulsion'
  },
  {
    id: 'act-4-sensoji',
    startTime: 46.0,
    endTime: 60.0,
    zoneId: 'sensoji-temple',
    // Coral Sunset at Senso-ji (Serene Japanese Yo / In-sen modal suspension): D3, A3, D4, G4, A4
    chord: [146.83, 220.0, 293.66, 392.0, 440.0],
    subFreq: 73.42,
    subGain: 0.056,
    padCutoff: 880,
    padGain: 0.130,
    windGain: 0.054,
    windCutoff: 360,
    waterGain: 0.056,
    arpScale: [293.66, 329.63, 392.0, 440.0, 493.88, 587.33],
    arpRate: 0.44,
    arpDecay: 2.35,
    arpGain: 0.036,
    timbre: 'koto'
  },
  {
    id: 'act-5-sakura',
    startTime: 60.0,
    endTime: 74.0,
    zoneId: 'yuzakura-sakura',
    // Violet Dusk at Weeping Sakura & Colosseum (Tender Bm9 -> Em9): B2, F#3, A3, D4, F#4
    chord: [123.47, 185.0, 220.0, 293.66, 369.99],
    subFreq: 61.74,
    subGain: 0.046,
    padCutoff: 920,
    padGain: 0.128,
    windGain: 0.052,
    windCutoff: 330,
    waterGain: 0.068,
    arpScale: [369.99, 440.0, 493.88, 587.33, 659.25, 739.99],
    arpRate: 0.48,
    arpDecay: 2.2,
    arpGain: 0.034,
    timbre: 'sakura-koto'
  },
  {
    id: 'act-6-finale',
    startTime: 74.0,
    endTime: 90.0,
    zoneId: 'overview',
    // Lush Nostalgic Blue-Hour Lantern Finale (Dmaj9 -> Gmaj9 -> Dadd9): D3, A3, E4, F#4, A4
    chord: [146.83, 220.0, 329.63, 369.99, 440.0],
    subFreq: 73.42,
    subGain: 0.064,
    padCutoff: 1260,
    padGain: 0.155,
    windGain: 0.036,
    windCutoff: 270,
    waterGain: 0.058,
    arpScale: [293.66, 329.63, 369.99, 440.0, 587.33, 659.25],
    arpRate: 0.38,
    arpDecay: 2.9,
    arpGain: 0.032,
    timbre: 'finale-harp'
  }
]);

export function getCinemaPhaseAt(timeSec) {
  const t = Number.isFinite(timeSec) ? Math.max(0, Math.min(89.999, timeSec)) : 0;
  for (let i = 0; i < CINEMA_AUDIO_PHASES.length; i++) {
    const p = CINEMA_AUDIO_PHASES[i];
    if (t >= p.startTime && t < p.endTime) return p;
  }
  return CINEMA_AUDIO_PHASES[CINEMA_AUDIO_PHASES.length - 1];
}

// ---------------------------------------------------------------------------
// Zone Musical Profiles (frequencies in Hz, warm organic cinema voicings)
// ---------------------------------------------------------------------------

export const ZONE_AUDIO_PROFILES = Object.freeze({
  overview: {
    chord: [146.83, 220.0, 329.63, 369.99, 554.37],
    subFreq: 73.42,
    subGain: 0.045,
    padCutoff: 980,
    padGain: 0.135,
    windGain: 0.072,
    windCutoff: 420,
    waterGain: 0.052,
    shimmerScale: [293.66, 369.99, 440.0, 554.37, 659.25],
    shimmerRate: 0.36,
    shimmerDecay: 2.5,
    shimmerGain: 0.030,
    timbre: 'felt-harp'
  },
  'orszaghaz-parliament': {
    chord: [146.83, 220.0, 293.66, 369.99, 493.88],
    subFreq: 73.42,
    subGain: 0.056,
    padCutoff: 860,
    padGain: 0.145,
    windGain: 0.062,
    windCutoff: 340,
    waterGain: 0.068,
    shimmerScale: [293.66, 369.99, 440.0, 493.88, 587.33],
    shimmerRate: 0.32,
    shimmerDecay: 2.8,
    shimmerGain: 0.026,
    timbre: 'felt-harp'
  },
  'emerald-valley-station': {
    chord: [146.83, 220.0, 329.63, 440.0, 554.37],
    subFreq: 73.42,
    subGain: 0.048,
    padCutoff: 1320,
    padGain: 0.132,
    windGain: 0.074,
    windCutoff: 520,
    waterGain: 0.044,
    shimmerScale: [329.63, 440.0, 493.88, 659.25, 739.99],
    shimmerRate: 0.52,
    shimmerDecay: 1.9,
    shimmerGain: 0.034,
    timbre: 'propulsion'
  },
  'l0-scmaglev': {
    chord: [123.47, 185.0, 293.66, 440.0, 659.25],
    subFreq: 61.74,
    subGain: 0.056,
    padCutoff: 1450,
    padGain: 0.138,
    windGain: 0.092,
    windCutoff: 740,
    waterGain: 0.045,
    shimmerScale: [293.66, 369.99, 440.0, 587.33, 659.25],
    shimmerRate: 0.68,
    shimmerDecay: 1.55,
    shimmerGain: 0.035,
    timbre: 'propulsion'
  },
  'sensoji-temple': {
    chord: [146.83, 220.0, 293.66, 392.0, 440.0],
    subFreq: 73.42,
    subGain: 0.058,
    padCutoff: 880,
    padGain: 0.135,
    windGain: 0.056,
    windCutoff: 350,
    waterGain: 0.058,
    shimmerScale: [293.66, 329.63, 392.0, 440.0, 587.33],
    shimmerRate: 0.42,
    shimmerDecay: 2.35,
    shimmerGain: 0.036,
    timbre: 'koto'
  },
  'roma-aeterna-colosseum': {
    chord: [98.0, 146.83, 220.0, 246.94, 369.99],
    subFreq: 98.0,
    subGain: 0.058,
    padCutoff: 780,
    padGain: 0.142,
    windGain: 0.058,
    windCutoff: 340,
    waterGain: 0.050,
    shimmerScale: [293.66, 369.99, 440.0, 493.88, 587.33],
    shimmerRate: 0.30,
    shimmerDecay: 2.7,
    shimmerGain: 0.028,
    timbre: 'felt-harp'
  },
  'yuzakura-sakura': {
    chord: [123.47, 185.0, 220.0, 293.66, 369.99],
    subFreq: 61.74,
    subGain: 0.044,
    padCutoff: 960,
    padGain: 0.128,
    windGain: 0.054,
    windCutoff: 340,
    waterGain: 0.072,
    shimmerScale: [369.99, 440.0, 493.88, 587.33, 659.25],
    shimmerRate: 0.46,
    shimmerDecay: 2.1,
    shimmerGain: 0.036,
    timbre: 'sakura-koto'
  },
  'pelican-cruiser': {
    chord: [146.83, 220.0, 246.94, 369.99, 587.33],
    subFreq: 73.42,
    subGain: 0.046,
    padCutoff: 1180,
    padGain: 0.132,
    windGain: 0.062,
    windCutoff: 410,
    waterGain: 0.074,
    shimmerScale: [369.99, 440.0, 493.88, 587.33, 659.25],
    shimmerRate: 0.52,
    shimmerDecay: 1.75,
    shimmerGain: 0.034,
    timbre: 'promenade'
  }
});

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG, Pink/Brown Noise & Soft-Limiter Curve
// ---------------------------------------------------------------------------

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

function createPinkBrownNoiseBuffer(ctx, durationSec = 5.0, seed = 4219) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = createMulberry32(seed);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let brown = 0;
    for (let i = 0; i < length; i++) {
      const white = rand() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;

      brown = (brown + white * 0.03) * 0.985;
      data[i] = Math.max(-0.95, Math.min(0.95, pink * 0.65 + brown * 1.4));
    }
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.25), Math.floor(length / 4));
    for (let i = 0; i < fadeSamples; i++) {
      const w = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      data[tailIdx] = data[tailIdx] * (1 - w) + data[i] * w;
    }
  }
  return buffer;
}

// Lightweight stereo open-air hall impulse response for live Web Audio ConvolverNode
function createHallImpulseBuffer(ctx, durationSec = 2.8, seed = 2026) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = createMulberry32(seed);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const env = Math.min(1.0, t / 0.045) * Math.exp((-6.2 * t) / durationSec);
      const w = (rand() * 2 - 1) * env;
      // Gentle air-damping lowpass
      lp = lp * 0.72 + w * 0.28;
      data[i] = lp * 0.36;
    }
  }
  return buffer;
}

// Soft safety ceiling at ~0.88 (-1.11 dBFS) guaranteeing strictly <= -1.0 dBFS output
function createSoftLimiterCurve(ceiling = 0.88, samples = 2048) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = ceiling * Math.tanh(x / ceiling);
  }
  return curve;
}

// ---------------------------------------------------------------------------
// Adaptive Real-Time Web Audio Engine (Organic Timbres, 6-Act Cinema Sync)
// ---------------------------------------------------------------------------

export function createAudioEngine({ layout = WORLD_LAYOUT } = {}) {
  let ctx = null;
  let initialized = false;
  let disposed = false;
  let muted = true; // Starts muted/suspended cleanly (zero headless autoplay warnings)
  let userVolume = 0.68; // Strictly capped <= 0.72
  let activeZoneId = 'overview';
  let activePhaseId = CINEMA_AUDIO_PHASES[0].id;
  let shimmerAccum = 0;
  let shimmerStep = 0;
  let elapsedTime = 0;
  let lastTourTime = -1;
  const firedTourCues = new Set();

  // Live audio graph references (created lazily on first user unlock)
  let masterGain = null;
  let windFilter = null;
  let windGain = null;
  let waterFilterA = null;
  let waterFilterB = null;
  let waterGain = null;
  let padFilter = null;
  let padGain = null;
  let subOsc = null;
  let subGain = null;
  let scoreBus = null;
  const padVoices = [];
  const activeNodes = [];

  const listeners = new Set();

  function emitChange() {
    const payload = {
      muted,
      ready: initialized,
      volume: userVolume,
      zoneId: activeZoneId,
      phaseId: activePhaseId
    };
    for (const cb of listeners) {
      try {
        cb(payload);
      } catch (_) {
        // Ignore subscriber errors
      }
    }
  }

  function getZoneProfile(zoneId) {
    return ZONE_AUDIO_PROFILES[zoneId] || ZONE_AUDIO_PROFILES.overview;
  }

  function buildGraph() {
    if (initialized || disposed) return true;
    const AudioCtx =
      typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return false;

    try {
      ctx = new AudioCtx();
    } catch (_) {
      return false;
    }

    const now = ctx.currentTime;
    const initProfile = getZoneProfile(activeZoneId);

    // Master non-clipping broadcast bus: mix -> LowMidCarve -> Compressor -> SoftLimiter -> MasterGain
    const mixBus = ctx.createGain();
    mixBus.gain.setValueAtTime(1.0, now);

    const lowMidCarve = ctx.createBiquadFilter();
    lowMidCarve.type = 'peaking';
    lowMidCarve.frequency.setValueAtTime(300, now);
    lowMidCarve.Q.setValueAtTime(1.1, now);
    lowMidCarve.gain.setValueAtTime(-2.5, now);

    const airShelf = ctx.createBiquadFilter();
    airShelf.type = 'highshelf';
    airShelf.frequency.setValueAtTime(9500, now);
    airShelf.gain.setValueAtTime(1.5, now);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-15, now);
    compressor.knee.setValueAtTime(12, now);
    compressor.ratio.setValueAtTime(3.2, now);
    compressor.attack.setValueAtTime(0.025, now);
    compressor.release.setValueAtTime(0.28, now);

    const limiter = ctx.createWaveShaper();
    limiter.curve = createSoftLimiterCurve(0.88);
    limiter.oversample = '2x';

    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);

    mixBus.connect(lowMidCarve);
    lowMidCarve.connect(airShelf);
    airShelf.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Subtle Stereo Hall Reverb Send (high-passed > 140 Hz, air-damped < 4.5 kHz)
    let reverbInput = null;
    if (typeof ctx.createConvolver === 'function') {
      try {
        const convolver = ctx.createConvolver();
        convolver.buffer = createHallImpulseBuffer(ctx, 2.8, 2026);
        const revHp = ctx.createBiquadFilter();
        revHp.type = 'highpass';
        revHp.frequency.setValueAtTime(145, now);
        const revLp = ctx.createBiquadFilter();
        revLp.type = 'lowpass';
        revLp.frequency.setValueAtTime(4200, now);
        const revWet = ctx.createGain();
        revWet.gain.setValueAtTime(0.42, now);

        revHp.connect(convolver);
        convolver.connect(revLp);
        revLp.connect(revWet);
        revWet.connect(mixBus);
        reverbInput = revHp;
      } catch (_) {
        reverbInput = null;
      }
    }

    // 1. Coastal Breeze Layer (altitude-modulated filtered pink/brown noise)
    const windBuf = createPinkBrownNoiseBuffer(ctx, 6.0, 1087);
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = windBuf;
    windSrc.loop = true;

    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.setValueAtTime(initProfile.windCutoff, now);
    windFilter.Q.setValueAtTime(0.85, now);

    windGain = ctx.createGain();
    windGain.gain.setValueAtTime(initProfile.windGain, now);

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(mixBus);
    windSrc.start(now);
    activeNodes.push(windSrc);

    // 2. Mirror Lagoon Water Lapping (dual resonant bandpass swell)
    const waterBuf = createPinkBrownNoiseBuffer(ctx, 5.5, 8353);
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = waterBuf;
    waterSrc.loop = true;

    waterFilterA = ctx.createBiquadFilter();
    waterFilterA.type = 'bandpass';
    waterFilterA.frequency.setValueAtTime(215, now);
    waterFilterA.Q.setValueAtTime(1.7, now);

    waterFilterB = ctx.createBiquadFilter();
    waterFilterB.type = 'bandpass';
    waterFilterB.frequency.setValueAtTime(470, now);
    waterFilterB.Q.setValueAtTime(2.1, now);

    waterGain = ctx.createGain();
    waterGain.gain.setValueAtTime(initProfile.waterGain, now);

    waterSrc.connect(waterFilterA);
    waterSrc.connect(waterFilterB);
    waterFilterA.connect(waterGain);
    waterFilterB.connect(waterGain);
    waterGain.connect(mixBus);
    waterSrc.start(now);
    activeNodes.push(waterSrc);

    // 3. Warm Bowed String Ensemble (formant-filtered sine+triangle with 5.2 Hz vibrato, ZERO sawtooth!)
    const stringFormant = ctx.createBiquadFilter();
    stringFormant.type = 'peaking';
    stringFormant.frequency.setValueAtTime(620, now);
    stringFormant.Q.setValueAtTime(1.1, now);
    stringFormant.gain.setValueAtTime(2.6, now);

    padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(initProfile.padCutoff, now);
    padFilter.Q.setValueAtTime(0.65, now);

    padGain = ctx.createGain();
    padGain.gain.setValueAtTime(initProfile.padGain, now);

    stringFormant.connect(padFilter);
    padFilter.connect(padGain);
    padGain.connect(mixBus);
    if (reverbInput) padGain.connect(reverbInput);

    // Gentle 5.2 Hz bowed vibrato LFO shared across upper string voices
    const vibLfo = ctx.createOscillator();
    vibLfo.type = 'sine';
    vibLfo.frequency.setValueAtTime(5.15, now);
    const vibDepth = ctx.createGain();
    vibDepth.gain.setValueAtTime(9.5, now); // +/- 9.5 cents natural vibrato
    vibLfo.connect(vibDepth);
    vibLfo.start(now);
    activeNodes.push(vibLfo);

    // Orchestral seating spread: cello right-center, viola center, violins left-center
    const panPositions = [0.34, 0.14, -0.06, -0.28, -0.44];
    const detunesCents = [-5.0, 4.2, -3.4, 5.2, -4.4];
    const voiceWeights = [0.25, 0.22, 0.20, 0.18, 0.15];

    for (let i = 0; i < 5; i++) {
      const freq = initProfile.chord[i] || 220;
      const oscA = ctx.createOscillator();
      oscA.type = i < 2 ? 'sine' : 'triangle'; // Never sawtooth
      oscA.frequency.setValueAtTime(freq, now);
      oscA.detune.setValueAtTime(detunesCents[i], now);

      const oscB = ctx.createOscillator();
      oscB.type = 'sine';
      oscB.frequency.setValueAtTime(freq, now);
      oscB.detune.setValueAtTime(-detunesCents[i] * 0.85, now);

      if (i >= 2) {
        vibDepth.connect(oscA.detune);
      }

      const vGain = ctx.createGain();
      vGain.gain.setValueAtTime(voiceWeights[i], now);

      let outNode = vGain;
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(panPositions[i], now);
        vGain.connect(panner);
        outNode = panner;
      }

      oscA.connect(vGain);
      oscB.connect(vGain);
      outNode.connect(stringFormant);

      oscA.start(now);
      oscB.start(now);
      activeNodes.push(oscA, oscB);
      padVoices.push({ oscA, oscB, vGain });
    }

    // 4. Warm Mono-Centered Contrabass / Sub Foundation (< 75 Hz mono)
    subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(initProfile.subFreq, now);

    const subHp = ctx.createBiquadFilter();
    subHp.type = 'highpass';
    subHp.frequency.setValueAtTime(28, now);

    subGain = ctx.createGain();
    subGain.gain.setValueAtTime(initProfile.subGain, now);
    subOsc.connect(subHp);
    subHp.connect(subGain);
    subGain.connect(mixBus);
    subOsc.start(now);
    activeNodes.push(subOsc);

    // 5. Organic Plucked/Felt Score & Spatial Foley Bus (felt piano, harp, koto, bells)
    scoreBus = ctx.createGain();
    scoreBus.gain.setValueAtTime(1.0, now);
    const scoreLp = ctx.createBiquadFilter();
    scoreLp.type = 'lowpass';
    scoreLp.frequency.setValueAtTime(3400, now);
    scoreBus.connect(scoreLp);
    scoreLp.connect(mixBus);
    if (reverbInput) scoreLp.connect(reverbInput);

    initialized = true;
    return true;
  }

  function makePannedDest(now, panValue) {
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.9, Math.min(0.9, panValue)), now);
      panner.connect(scoreBus);
      return panner;
    }
    return scoreBus;
  }

  function triggerBonshoBell(now, panValue = 0.28, scale = 1.0) {
    // Distant Senso-ji bronze temple bell (D3 + thermal beating twin + authentic partials)
    const partials = [
      { freq: 73.42, amp: 0.018 * scale, decay: 4.5 },
      { freq: 146.83, amp: 0.032 * scale, decay: 4.2 },
      { freq: 147.45, amp: 0.020 * scale, decay: 4.0 },
      { freq: 293.66, amp: 0.012 * scale, decay: 2.7 },
      { freq: 404.66, amp: 0.007 * scale, decay: 1.9 }
    ];
    const dest = makePannedDest(now, panValue);
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(p.amp, now + 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.04 + p.decay);
      osc.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + p.decay + 0.14);
    }
  }

  function triggerBicycleBell(now, panValue = 0.2) {
    // Vintage twin-strike brass bicycle bell chime ("bring-bring!")
    const dest = makePannedDest(now, panValue);
    const strikes = [0, 0.135];
    for (const dt of strikes) {
      const t0 = now + dt;
      for (const ratio of [1.0, 1.0045, 2.025]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1960 * ratio, t0);
        const env = ctx.createGain();
        const amp = ratio === 1.0 ? 0.018 : ratio < 1.1 ? 0.009 : 0.006;
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp, t0 + 0.005);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.72);
        osc.connect(env);
        env.connect(dest);
        osc.start(t0);
        osc.stop(t0 + 0.78);
      }
    }
  }

  function triggerStationChime(now) {
    // Gentle Japanese timber-station arrival chime (E5 - A5 - B5 - E6)
    const dest = makePannedDest(now, 0.15);
    const notes = [659.25, 880.0, 987.77, 1318.51];
    notes.forEach((hz, idx) => {
      const t0 = now + idx * 0.34;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t0);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.018, t0 + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.35);
      osc.connect(env);
      env.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 1.42);
    });
  }

  function triggerOrganicNote(profile) {
    if (!ctx || !scoreBus || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const scale = profile.arpScale || profile.shimmerScale;
    const step = shimmerStep;
    shimmerStep += 1;
    const noteIdx = (step * 3 + Math.floor(step / 2)) % scale.length;
    const freq = scale[noteIdx];
    const panVal = Math.sin(step * 1.7) * 0.45;
    const timbre = profile.timbre || 'felt-harp';
    const isKoto = timbre === 'koto' || timbre === 'sakura-koto';
    const isPropulsion = timbre === 'propulsion';

    const dest = makePannedDest(now, panVal);
    const peak = Math.min(profile.arpGain || profile.shimmerGain || 0.032, 0.044);
    const decay = profile.arpDecay || profile.shimmerDecay || 2.1;
    const attack = isKoto ? 0.008 : isPropulsion ? 0.014 : 0.022;

    // Warm 2-partial organic instrument tone (felt piano / harp / koto — zero raw saw)
    const osc1 = ctx.createOscillator();
    osc1.type = isKoto ? 'triangle' : 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.001, now);

    // Authentic Japanese koto *oshide* graceful upward pitch-press ornament
    if (isKoto && step % 3 === 1) {
      const bendRatio = Math.pow(2, 1 / 12); // +1 semitone oshide
      osc1.frequency.setValueAtTime(freq, now + 0.06);
      osc1.frequency.exponentialRampToValueAtTime(freq * bendRatio, now + 0.24);
      osc2.frequency.setValueAtTime(freq * 2.001, now + 0.06);
      osc2.frequency.exponentialRampToValueAtTime(freq * 2.001 * bendRatio, now + 0.24);
    } else if (isPropulsion && step % 4 === 0) {
      // Subtle aerodynamic harmonic glide
      osc1.frequency.setValueAtTime(freq * 1.025, now);
      osc1.frequency.exponentialRampToValueAtTime(freq * 0.985, now + decay * 0.85);
    }

    const env1 = ctx.createGain();
    env1.gain.setValueAtTime(0.0001, now);
    env1.gain.linearRampToValueAtTime(peak, now + attack);
    env1.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);

    const env2 = ctx.createGain();
    env2.gain.setValueAtTime(0.0001, now);
    env2.gain.linearRampToValueAtTime(peak * (isKoto ? 0.42 : 0.28), now + attack);
    env2.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay * 0.55);

    osc1.connect(env1);
    osc2.connect(env2);
    env1.connect(dest);
    env2.connect(dest);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + attack + decay + 0.08);
    osc2.stop(now + attack + decay * 0.65 + 0.08);

    // Periodic ambient bonshō resonance in non-tour Senso-ji exploration mode
    if (activeZoneId === 'sensoji-temple' && step % 5 === 0) {
      triggerBonshoBell(now, panVal * 0.5, 0.75);
    }
  }

  function checkTourFoleyCues(tourTime, now) {
    if (tourTime < lastTourTime - 1.0) {
      firedTourCues.clear();
    }
    lastTourTime = tourTime;

    const cueWindow = (id, tTarget, fn) => {
      if (!firedTourCues.has(id) && tourTime >= tTarget && tourTime < tTarget + 0.45) {
        firedTourCues.add(id);
        fn();
      }
    };

    cueWindow('bike-bell-1', 18.2, () => triggerBicycleBell(now, 0.22));
    cueWindow('bike-bell-2', 26.5, () => triggerBicycleBell(now, -0.18));
    cueWindow('station-chime', 40.5, () => triggerStationChime(now));
    cueWindow('bonsho-sunset', 49.5, () => triggerBonshoBell(now, 0.34, 1.0));
    cueWindow('bonsho-finale', 86.2, () => triggerBonshoBell(now, 0.18, 0.72));
  }

  async function unmute() {
    if (disposed) return false;
    if (!initialized && !buildGraph()) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch (_) {
        return false;
      }
    }
    muted = false;
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setTargetAtTime(Math.min(userVolume, 0.72), now, 0.32);
    emitChange();
    return true;
  }

  function mute() {
    muted = true;
    if (initialized && ctx && masterGain) {
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(0.0001, now, 0.18);
    }
    emitChange();
  }

  async function toggle() {
    if (muted) return unmute();
    mute();
    return false;
  }

  function setVolume(v) {
    userVolume = Math.max(0, Math.min(0.72, Number(v) || 0));
    if (initialized && ctx && masterGain && !muted) {
      masterGain.gain.setTargetAtTime(userVolume, ctx.currentTime, 0.12);
    }
    emitChange();
  }

  function update(arg1, arg2) {
    if (disposed) return;
    // Support both update(dt, directorState) and update(directorState, dt) signatures cleanly
    let directorState;
    let dt;
    if (typeof arg1 === 'number') {
      dt = arg1;
      directorState = arg2;
    } else {
      directorState = arg1;
      dt = typeof arg2 === 'number' ? arg2 : 0.016;
    }
    const safeDt = Math.max(0.001, Math.min(dt || 0.016, 0.1));
    elapsedTime += safeDt;

    const isTour = directorState?.mode === 'tour' && Number.isFinite(directorState?.time);
    const tourTime = isTour ? Math.max(0, Math.min(90.0, directorState.time)) : null;

    let profile;
    if (isTour) {
      const phase = getCinemaPhaseAt(tourTime);
      activePhaseId = phase.id;
      activeZoneId = phase.zoneId;
      profile = phase;
    } else {
      const nextZone =
        directorState?.chapter?.id ||
        directorState?.chapter?.heroId ||
        activeZoneId ||
        'overview';
      activeZoneId = ZONE_AUDIO_PROFILES[nextZone] ? nextZone : 'overview';
      profile = getZoneProfile(activeZoneId);
    }

    if (!initialized || !ctx || muted || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const camY = directorState?.cameraPosition ? directorState.cameraPosition[1] : 18.0;

    // Smooth 1.5s head fade-in + cosine-matched tail attenuation (87.5s..90.0s)
    const fadeAmt = Math.max(0, Math.min(1, Number(directorState?.fade) || 0));
    let headGain = 1.0;
    if (isTour && tourTime < 1.5) {
      headGain = 0.5 - 0.5 * Math.cos(Math.PI * (tourTime / 1.5));
    }
    const effectiveMaster = Math.max(
      0.0001,
      Math.min(userVolume, 0.72) * headGain * (1.0 - fadeAmt)
    );
    masterGain.gain.setTargetAtTime(effectiveMaster, now, 0.14);

    // Trigger exact frame-synced foley chimes/bells during tour playback
    if (isTour) {
      checkTourFoleyCues(tourTime, now);
    }

    // Altitude-driven coastal breeze & lagoon water lapping
    const altFactor = Math.max(0, Math.min(1, (camY - 4) / 48));
    const waterProximity = 1.0 - Math.max(0, Math.min(1, (camY - 3) / 26));

    // Smooth aerodynamic maglev Doppler pass boost around 33-40s (peak 36.5s)
    let maglevSwoosh = 1.0;
    if (isTour && tourTime >= 33.0 && tourTime <= 40.5) {
      const dist = (tourTime - 36.5) / 1.4;
      maglevSwoosh = 1.0 + 0.65 * Math.exp(-0.5 * dist * dist);
    } else if (activeZoneId === 'l0-scmaglev') {
      maglevSwoosh = 1.0 + 0.28 * Math.pow(0.5 + 0.5 * Math.sin(elapsedTime * 0.8), 2);
    }

    const windBreath =
      (1.0 + 0.22 * Math.sin(elapsedTime * 0.23) + 0.10 * Math.sin(elapsedTime * 0.51)) *
      maglevSwoosh;
    const targetWindCutoff = (profile.windCutoff + altFactor * 220) * windBreath;
    const targetWindGain =
      profile.windGain * (0.85 + altFactor * 0.35) * (0.9 + 0.18 * maglevSwoosh);

    const waterSwell = 0.82 + 0.25 * Math.sin(elapsedTime * 0.34);
    const targetWaterGain = profile.waterGain * (0.55 + waterProximity * 0.85) * waterSwell;

    windFilter.frequency.setTargetAtTime(Math.max(130, Math.min(1450, targetWindCutoff)), now, 0.42);
    windGain.gain.setTargetAtTime(targetWindGain, now, 0.42);

    waterFilterA.frequency.setTargetAtTime(195 + 38 * Math.sin(elapsedTime * 0.19), now, 0.4);
    waterFilterB.frequency.setTargetAtTime(435 + 68 * Math.cos(elapsedTime * 0.27), now, 0.4);
    waterGain.gain.setTargetAtTime(targetWaterGain, now, 0.42);

    // Expressive bowed string ensemble swell & harmonic morph
    let climaxLift = 1.0;
    if (isTour && tourTime >= 74.0 && tourTime <= 85.0) {
      const crest = Math.sin(Math.PI * Math.max(0, Math.min(1, (tourTime - 74.0) / 11.0)));
      climaxLift = 1.0 + 0.26 * crest;
    }
    const padSwell = (0.90 + 0.10 * Math.sin(elapsedTime * 0.29)) * climaxLift;
    padFilter.frequency.setTargetAtTime(profile.padCutoff * padSwell, now, 1.0);
    padGain.gain.setTargetAtTime(profile.padGain * climaxLift, now, 0.85);

    for (let i = 0; i < padVoices.length; i++) {
      const f = profile.chord[i] || profile.chord[0];
      padVoices[i].oscA.frequency.setTargetAtTime(f, now, 1.25);
      padVoices[i].oscB.frequency.setTargetAtTime(f, now, 1.35);
    }

    subOsc.frequency.setTargetAtTime(profile.subFreq, now, 1.25);
    subGain.gain.setTargetAtTime(profile.subGain * climaxLift, now, 0.9);

    // Organic felt-piano / harp / koto arpeggio accents (paused during final 2.5s resolution)
    if (fadeAmt < 0.22 && (!isTour || tourTime < 87.2)) {
      const rate = profile.arpRate || profile.shimmerRate || 0.36;
      shimmerAccum += safeDt * rate;
      if (shimmerAccum >= 1.0) {
        shimmerAccum -= 1.0;
        triggerOrganicNote(profile);
      }
    }
  }

  function dispose() {
    disposed = true;
    listeners.clear();
    firedTourCues.clear();
    for (const node of activeNodes) {
      try {
        node.stop();
      } catch (_) {
        // Ignore already stopped nodes
      }
    }
    activeNodes.length = 0;
    if (ctx) {
      try {
        ctx.close();
      } catch (_) {
        // Ignore close errors
      }
      ctx = null;
    }
    initialized = false;
  }

  return {
    layout,
    isMuted: () => muted,
    isReady: () => initialized,
    getVolume: () => userVolume,
    unmute,
    mute,
    toggle,
    unlock: unmute,
    setVolume,
    update,
    onChange(cb) {
      if (typeof cb === 'function') listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose
  };
}
