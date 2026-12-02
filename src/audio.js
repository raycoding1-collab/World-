import { WORLD_LAYOUT } from './config.js';

// ---------------------------------------------------------------------------
// Zone Musical Profiles (frequencies in Hz, consonant cinema voicings)
// ---------------------------------------------------------------------------

export const ZONE_AUDIO_PROFILES = Object.freeze({
  overview: {
    // D Lydian open spacious voicing: D3, A3, E4, F#4, C#5
    chord: [146.83, 220.0, 329.63, 369.99, 554.37],
    subFreq: 73.42,
    subGain: 0.045,
    padCutoff: 980,
    padGain: 0.14,
    windGain: 0.085,
    windCutoff: 420,
    waterGain: 0.055,
    shimmerScale: [587.33, 659.25, 739.99, 880.0, 1108.73],
    shimmerRate: 0.14,
    shimmerDecay: 2.6,
    shimmerGain: 0.028
  },
  'orszaghaz-parliament': {
    // Warm stately C Major 9 brass/string resonance: C3, G3, D4, E4, B4
    chord: [130.81, 196.0, 293.66, 329.63, 493.88],
    subFreq: 65.41,
    subGain: 0.06,
    padCutoff: 780,
    padGain: 0.16,
    windGain: 0.075,
    windCutoff: 340,
    waterGain: 0.065,
    shimmerScale: [523.25, 587.33, 659.25, 783.99, 987.77],
    shimmerRate: 0.11,
    shimmerDecay: 3.0,
    shimmerGain: 0.022
  },
  'emerald-valley-station': {
    // Airy Solarpunk glass shimmer in E Lydian: E3, B3, F#4, G#4, D#5
    chord: [164.81, 246.94, 369.99, 415.3, 622.25],
    subFreq: 82.41,
    subGain: 0.04,
    padCutoff: 1450,
    padGain: 0.13,
    windGain: 0.09,
    windCutoff: 560,
    waterGain: 0.048,
    shimmerScale: [659.25, 739.99, 830.61, 987.77, 1244.51],
    shimmerRate: 0.22,
    shimmerDecay: 2.1,
    shimmerGain: 0.036
  },
  'l0-scmaglev': {
    // Crisp airy superconducting magnetic-levitation harmonic hum & high-speed crystalline wind
    chord: [110.0, 164.81, 246.94, 329.63, 493.88],
    subFreq: 110.0,
    subGain: 0.056,
    padCutoff: 1620,
    padGain: 0.132,
    windGain: 0.105,
    windCutoff: 760,
    waterGain: 0.045,
    shimmerScale: [659.25, 739.99, 987.77, 1108.73, 1318.51],
    shimmerRate: 0.28,
    shimmerDecay: 1.75,
    shimmerGain: 0.036
  },
  'sensoji-temple': {
    // Asakusa Amber Dusk — resonant bonshō bronze bell overtone, serene In-sen koto shimmer & soft cedar breeze
    chord: [146.83, 220.0, 293.66, 311.13, 392.0],
    subFreq: 73.42,
    subGain: 0.072,
    padCutoff: 880,
    padGain: 0.145,
    windGain: 0.068,
    windCutoff: 350,
    waterGain: 0.062,
    shimmerScale: [587.33, 622.25, 783.99, 880.0, 1046.5],
    shimmerRate: 0.24,
    shimmerDecay: 2.4,
    shimmerGain: 0.04
  },
  'roma-aeterna-colosseum': {
    // Warm Mediterranean G Major / golden modal drone: G2, D3, A3, B3, F#4
    chord: [98.0, 146.83, 220.0, 246.94, 369.99],
    subFreq: 98.0,
    subGain: 0.065,
    padCutoff: 740,
    padGain: 0.155,
    windGain: 0.072,
    windCutoff: 360,
    waterGain: 0.052,
    shimmerScale: [392.0, 440.0, 493.88, 587.33, 739.99],
    shimmerRate: 0.12,
    shimmerDecay: 2.9,
    shimmerGain: 0.024
  },
  'yuzakura-sakura': {
    // Blossom Dusk Japanese Yo / pentatonic koto shimmer: D3, E3, A3, B3, F#4
    chord: [146.83, 164.81, 220.0, 246.94, 369.99],
    subFreq: 73.42,
    subGain: 0.042,
    padCutoff: 1120,
    padGain: 0.13,
    windGain: 0.068,
    windCutoff: 410,
    waterGain: 0.078,
    shimmerScale: [587.33, 659.25, 880.0, 987.77, 1174.66],
    shimmerRate: 0.32,
    shimmerDecay: 1.85,
    shimmerGain: 0.044
  },
  'pelican-cruiser': {
    // Playful sunlit bright F Lydian harmonic lift: F3, C4, G4, A4, E5
    chord: [174.61, 261.63, 392.0, 440.0, 659.25],
    subFreq: 87.31,
    subGain: 0.045,
    padCutoff: 1380,
    padGain: 0.135,
    windGain: 0.082,
    windCutoff: 490,
    waterGain: 0.068,
    shimmerScale: [698.46, 783.99, 880.0, 1046.5, 1318.51],
    shimmerRate: 0.24,
    shimmerDecay: 1.65,
    shimmerGain: 0.034
  }
});

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG & Soft-Limiter Curve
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
    // Crossfade last 0.25s into start for click-free loop seam
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.25), Math.floor(length / 4));
    for (let i = 0; i < fadeSamples; i++) {
      const w = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      data[tailIdx] = data[tailIdx] * (1 - w) + data[i] * w;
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
// Adaptive Real-Time Web Audio Engine
// ---------------------------------------------------------------------------

export function createAudioEngine({ layout = WORLD_LAYOUT } = {}) {
  let ctx = null;
  let initialized = false;
  let disposed = false;
  let muted = true; // Starts muted/suspended cleanly (zero headless autoplay warnings)
  let userVolume = 0.68; // Strictly capped <= 0.72
  let activeZoneId = 'overview';
  let shimmerAccum = 0;
  let shimmerStep = 0;
  let elapsedTime = 0;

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
  let shimmerBus = null;
  const padVoices = [];
  const activeNodes = [];

  const listeners = new Set();

  function emitChange() {
    const payload = { muted, ready: initialized, volume: userVolume, zoneId: activeZoneId };
    for (const cb of listeners) {
      try {
        cb(payload);
      } catch (_) {
        // Ignore subscriber errors
      }
    }
  }

  function getProfile(zoneId) {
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
    const initProfile = getProfile(activeZoneId);

    // Master non-clipping bus: mix -> DynamicsCompressor -> SoftLimiter (-1.1 dBFS) -> MasterGain -> Destination
    const mixBus = ctx.createGain();
    mixBus.gain.setValueAtTime(1.0, now);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, now);
    compressor.knee.setValueAtTime(12, now);
    compressor.ratio.setValueAtTime(6, now);
    compressor.attack.setValueAtTime(0.015, now);
    compressor.release.setValueAtTime(0.25, now);

    const limiter = ctx.createWaveShaper();
    limiter.curve = createSoftLimiterCurve(0.88);
    limiter.oversample = '2x';

    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);

    mixBus.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);

    // 1. Coastal Breeze Layer (filtered pink/brown noise)
    const windBuf = createPinkBrownNoiseBuffer(ctx, 6.0, 1087);
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = windBuf;
    windSrc.loop = true;

    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.setValueAtTime(initProfile.windCutoff, now);
    windFilter.Q.setValueAtTime(0.9, now);

    windGain = ctx.createGain();
    windGain.gain.setValueAtTime(initProfile.windGain, now);

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(mixBus);
    windSrc.start(now);
    activeNodes.push(windSrc);

    // 2. Mirror Lagoon Water Undertone (dual resonant bandpass shimmer)
    const waterBuf = createPinkBrownNoiseBuffer(ctx, 5.5, 8353);
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = waterBuf;
    waterSrc.loop = true;

    waterFilterA = ctx.createBiquadFilter();
    waterFilterA.type = 'bandpass';
    waterFilterA.frequency.setValueAtTime(210, now);
    waterFilterA.Q.setValueAtTime(1.8, now);

    waterFilterB = ctx.createBiquadFilter();
    waterFilterB.type = 'bandpass';
    waterFilterB.frequency.setValueAtTime(460, now);
    waterFilterB.Q.setValueAtTime(2.2, now);

    waterGain = ctx.createGain();
    waterGain.gain.setValueAtTime(initProfile.waterGain, now);

    waterSrc.connect(waterFilterA);
    waterSrc.connect(waterFilterB);
    waterFilterA.connect(waterGain);
    waterFilterB.connect(waterGain);
    waterGain.connect(mixBus);
    waterSrc.start(now);
    activeNodes.push(waterSrc);

    // 3. Evolving Warm 5-Voice Detuned Harmonic Pad
    padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(initProfile.padCutoff, now);
    padFilter.Q.setValueAtTime(0.7, now);

    padGain = ctx.createGain();
    padGain.gain.setValueAtTime(initProfile.padGain, now);

    padFilter.connect(padGain);
    padGain.connect(mixBus);

    const panPositions = [-0.55, -0.25, 0.0, 0.28, 0.55];
    const detunesCents = [-5.5, 4.0, -3.0, 5.0, -4.2];
    const voiceWeights = [0.26, 0.22, 0.20, 0.18, 0.14];

    for (let i = 0; i < 5; i++) {
      const freq = initProfile.chord[i] || 220;
      const oscA = ctx.createOscillator();
      oscA.type = i < 2 ? 'sine' : 'triangle';
      oscA.frequency.setValueAtTime(freq, now);
      oscA.detune.setValueAtTime(detunesCents[i], now);

      const oscB = ctx.createOscillator();
      oscB.type = 'sine';
      oscB.frequency.setValueAtTime(freq, now);
      oscB.detune.setValueAtTime(-detunesCents[i] * 0.85, now);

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
      outNode.connect(padFilter);

      oscA.start(now);
      oscB.start(now);
      activeNodes.push(oscA, oscB);
      padVoices.push({ oscA, oscB, vGain });
    }

    // 4. Warm Sub-Harmonic Foundation (temple bonshō undertone, maglev hum & sovereign quay warmth)
    subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(initProfile.subFreq, now);

    subGain = ctx.createGain();
    subGain.gain.setValueAtTime(initProfile.subGain, now);
    subOsc.connect(subGain);
    subGain.connect(mixBus);
    subOsc.start(now);
    activeNodes.push(subOsc);

    // 5. Localized Shimmer / Micro-Texture Bus (bonshō bell, In-sen koto, maglev Doppler chimes)
    shimmerBus = ctx.createGain();
    shimmerBus.gain.setValueAtTime(1.0, now);
    const shimmerFilter = ctx.createBiquadFilter();
    shimmerFilter.type = 'lowpass';
    shimmerFilter.frequency.setValueAtTime(2400, now);
    shimmerBus.connect(shimmerFilter);
    shimmerFilter.connect(mixBus);

    initialized = true;
    return true;
  }

  function triggerBonshoBell(now, panValue) {
    // Warm Asakusa bonshō bronze temple bell: fundamental D3 + classic bell partials (2.0x, 2.76x)
    const partials = [
      { freq: 146.83, amp: 0.034, decay: 4.4 },
      { freq: 147.35, amp: 0.016, decay: 4.1 }, // gentle acoustic bronze beating
      { freq: 293.66, amp: 0.014, decay: 2.9 },
      { freq: 405.25, amp: 0.008, decay: 2.1 }
    ];
    let busNode = shimmerBus;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(panValue * 0.4, now);
      panner.connect(shimmerBus);
      busNode = panner;
    }
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(p.amp, now + 0.045);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.045 + p.decay);
      osc.connect(env);
      env.connect(busNode);
      osc.start(now);
      osc.stop(now + p.decay + 0.12);
    }
  }

  function triggerMicroShimmer(profile) {
    if (!ctx || !shimmerBus || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const scale = profile.shimmerScale;
    const noteIdx = (shimmerStep * 3 + Math.floor(shimmerStep / 2)) % scale.length;
    const step = shimmerStep;
    shimmerStep += 1;
    const freq = scale[noteIdx];
    const panVal = Math.sin(shimmerStep * 1.9) * 0.55;

    const isKoto = activeZoneId === 'yuzakura-sakura' || activeZoneId === 'sensoji-temple';
    const isMaglev = activeZoneId === 'l0-scmaglev';

    // Periodic resonant bonshō temple bronze bell at Sensō-ji
    if (activeZoneId === 'sensoji-temple' && step % 3 === 0) {
      triggerBonshoBell(now, panVal);
    }

    const osc = ctx.createOscillator();
    osc.type = isKoto ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isMaglev ? freq * 1.035 : freq, now);
    if (isMaglev) {
      // Subtle aerodynamic high-speed Doppler glide
      osc.frequency.exponentialRampToValueAtTime(freq * 0.965, now + profile.shimmerDecay);
    }

    const env = ctx.createGain();
    const peak = Math.min(profile.shimmerGain, 0.048);
    const attack = isKoto ? 0.022 : isMaglev ? 0.18 : 0.14;
    const decay = profile.shimmerDecay;

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);

    let outNode = env;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      if (isMaglev) {
        const dir = step % 2 === 0 ? 1 : -1;
        panner.pan.setValueAtTime(-0.62 * dir, now);
        panner.pan.linearRampToValueAtTime(0.62 * dir, now + attack + decay * 0.85);
      } else {
        panner.pan.setValueAtTime(panVal, now);
      }
      env.connect(panner);
      outNode = panner;
    }

    osc.connect(env);
    outNode.connect(shimmerBus);

    osc.start(now);
    osc.stop(now + attack + decay + 0.08);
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

    const nextZone =
      directorState?.mode === 'tour' && Number.isFinite(directorState?.time) && directorState.time >= 85.0
        ? 'overview'
        : directorState?.chapter?.id ||
          directorState?.chapter?.heroId ||
          activeZoneId ||
          'overview';
    activeZoneId = ZONE_AUDIO_PROFILES[nextZone] ? nextZone : 'overview';

    if (!initialized || !ctx || muted || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const profile = getProfile(activeZoneId);
    const camY = directorState?.cameraPosition ? directorState.cameraPosition[1] : 18.0;

    // Gentle cosine-matched master attenuation during 87.5s..90.0s visual fade-to-black
    const fadeAmt = Math.max(0, Math.min(1, Number(directorState?.fade) || 0));
    const effectiveMaster = Math.max(0.0001, Math.min(userVolume, 0.72) * (1.0 - fadeAmt));
    masterGain.gain.setTargetAtTime(effectiveMaster, now, 0.14);

    // Altitude-driven wind & water presence
    const altFactor = Math.max(0, Math.min(1, (camY - 4) / 48));
    const waterProximity = 1.0 - Math.max(0, Math.min(1, (camY - 3) / 26));

    // Breathing LFOs for living coastal air, cedar breeze, and high-speed maglev Doppler slipstream
    const isMaglev = activeZoneId === 'l0-scmaglev';
    const maglevSwoosh = isMaglev
      ? 1.0 + 0.34 * Math.pow(0.5 + 0.5 * Math.sin(elapsedTime * 0.85), 2)
      : 1.0;
    const windBreath =
      (1.0 + 0.24 * Math.sin(elapsedTime * 0.23) + 0.12 * Math.sin(elapsedTime * 0.51)) *
      maglevSwoosh;
    const targetWindCutoff = (profile.windCutoff + altFactor * 220) * windBreath;
    const targetWindGain =
      profile.windGain * (0.85 + altFactor * 0.35) * (isMaglev ? 0.88 + 0.22 * maglevSwoosh : 1.0);

    const waterSwell = 0.8 + 0.28 * Math.sin(elapsedTime * 0.37);
    const targetWaterGain = profile.waterGain * (0.55 + waterProximity * 0.85) * waterSwell;

    windFilter.frequency.setTargetAtTime(Math.max(140, Math.min(1450, targetWindCutoff)), now, 0.45);
    windGain.gain.setTargetAtTime(targetWindGain, now, 0.45);

    waterFilterA.frequency.setTargetAtTime(195 + 42 * Math.sin(elapsedTime * 0.19), now, 0.4);
    waterFilterB.frequency.setTargetAtTime(430 + 75 * Math.cos(elapsedTime * 0.27), now, 0.4);
    waterGain.gain.setTargetAtTime(targetWaterGain, now, 0.45);

    // Smooth harmonic pad & timbre morph across zones
    const padSwell = 0.92 + 0.08 * Math.sin(elapsedTime * 0.31);
    padFilter.frequency.setTargetAtTime(profile.padCutoff * padSwell, now, 1.1);
    padGain.gain.setTargetAtTime(profile.padGain, now, 0.9);

    for (let i = 0; i < padVoices.length; i++) {
      const f = profile.chord[i] || profile.chord[0];
      padVoices[i].oscA.frequency.setTargetAtTime(f, now, 1.35);
      padVoices[i].oscB.frequency.setTargetAtTime(f, now, 1.45);
    }

    subOsc.frequency.setTargetAtTime(profile.subFreq, now, 1.35);
    subGain.gain.setTargetAtTime(profile.subGain, now, 0.95);

    // Occasional zone-tuned harmonic shimmer overtone (paused during end fade-to-black)
    if (fadeAmt < 0.25) {
      shimmerAccum += safeDt * profile.shimmerRate;
      if (shimmerAccum >= 1.0) {
        shimmerAccum -= 1.0;
        triggerMicroShimmer(profile);
      }
    }
  }

  function dispose() {
    disposed = true;
    listeners.clear();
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
