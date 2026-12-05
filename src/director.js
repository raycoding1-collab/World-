import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { WORLD_LAYOUT, WATER_Y, MOOD_PRESETS, getMoodPreset } from './config.js';
import {
  createFilm,
  FILM_ACTS,
  FILM_CHAPTER_TIMES,
  FILM_DURATION,
  FADE_IN_SECONDS,
  FADE_OUT_START as FILM_FADE_OUT_START,
  ONE_TAKE_KNOTS,
  filmFade,
  getShotIndexAt
} from './film.js';
import { createReels, isReelsCut } from './reels.js';

export const TOUR_DURATION = FILM_DURATION; // Exact 90.0s cinema master (2,160 frames @ 24 fps)
export const FADE_IN_DURATION = FADE_IN_SECONDS; // Smooth 1.5s fade-in: 0.0s -> 1.5s
export const FADE_OUT_START = FILM_FADE_OUT_START; // Reverent 2.5s fade-to-black: 87.5s -> 90.0s

// 6 Continuous Single-Take Acts of The Continuum Lagoon (see src/film.js).
export const CINEMA_ACTS = FILM_ACTS;

// ---------------------------------------------------------------------------
// Math & Interpolation Helpers
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapTime(t, duration = TOUR_DURATION) {
  const m = t % duration;
  return m < 0 ? m + duration : m;
}

export function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Quintic smootherstep (C2 continuous: zero 1st & 2nd derivatives at endpoints)
function smootherstep(t) {
  const u = clamp(t, 0, 1);
  return u * u * u * (u * (u * 6 - 15) + 10);
}

function easeInOutCubic(t) {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

function lerpAngleDeg(a, b, t) {
  const diff = ((b - a + 540) % 360) - 180;
  return a + diff * t;
}

// Exact continuous film fade:
//   - 0.0s .. 1.5s: smooth fade-in (1 - smoothstep(0, 1.5, t))
//   - 1.5s .. 87.5s: strictly 0.0 (ZERO interstitial fades)
//   - 87.5s .. 90.0s: reverent fade-to-black (smoothstep(87.5, 90.0, t))
export function computeCinemaFade(t) {
  if (!Number.isFinite(t)) return 0.0;
  return filmFade(t, FADE_OUT_START, TOUR_DURATION);
}

// Open 1D Catmull-Rom interpolation matching open 3D spline parameterization
function sampleOpenCatmullRom1D(values, u) {
  const n = values.length;
  if (n === 0) return 44.0;
  if (n === 1) return values[0];

  const p = clamp(u, 0, 1) * (n - 1);
  const i1 = Math.min(Math.floor(p), n - 2);
  const f = p - i1;

  const v1 = values[i1];
  const v2 = values[i1 + 1];
  const v0 = i1 > 0 ? values[i1 - 1] : 2 * v1 - v2;
  const v3 = i1 + 2 < n ? values[i1 + 2] : 2 * v2 - v1;

  const f2 = f * f;
  const f3 = f2 * f;
  return (
    0.5 *
    (2 * v1 +
      (-v0 + v2) * f +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * f2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * f3)
  );
}

// ---------------------------------------------------------------------------
// Mood Normalization & C2 Blending
// ---------------------------------------------------------------------------

function parseMood(raw) {
  const base = MOOD_PRESETS.default;
  const m = raw || base;
  return {
    name: m.name || base.name,
    sunElevationDeg: m.sunElevationDeg ?? base.sunElevationDeg,
    sunAzimuthDeg: m.sunAzimuthDeg ?? base.sunAzimuthDeg,
    sunColor: new THREE.Color(m.sunColor || base.sunColor),
    sunIntensity: m.sunIntensity ?? base.sunIntensity,
    hemiSkyColor: new THREE.Color(m.hemiSkyColor || base.hemiSkyColor),
    hemiGroundColor: new THREE.Color(m.hemiGroundColor || base.hemiGroundColor),
    hemiIntensity: m.hemiIntensity ?? base.hemiIntensity,
    fogColor: new THREE.Color(m.fogColor || base.fogColor),
    fogDensity: m.fogDensity ?? base.fogDensity,
    skyZenith: new THREE.Color(m.skyZenith || base.skyZenith),
    skyHorizon: new THREE.Color(m.skyHorizon || base.skyHorizon),
    skyGlowColor: new THREE.Color(m.skyGlowColor || base.skyGlowColor),
    exposure: m.exposure ?? base.exposure,
    bloomStrength: m.bloomStrength ?? base.bloomStrength
  };
}

function createBlendScratch() {
  return {
    name: '',
    sunElevationDeg: 17.5,
    sunAzimuthDeg: 230,
    sunColor: new THREE.Color(),
    sunIntensity: 3.4,
    hemiSkyColor: new THREE.Color(),
    hemiGroundColor: new THREE.Color(),
    hemiIntensity: 0.42,
    fogColor: new THREE.Color(),
    fogDensity: 0.0021,
    skyZenith: new THREE.Color(),
    skyHorizon: new THREE.Color(),
    skyGlowColor: new THREE.Color(),
    exposure: 1.08,
    bloomStrength: 0.25
  };
}

function blendTwoMoods(a, b, alpha, out) {
  const s = smootherstep(alpha);
  out.name = s < 0.5 ? a.name : b.name;
  out.sunElevationDeg = THREE.MathUtils.lerp(a.sunElevationDeg, b.sunElevationDeg, s);
  out.sunAzimuthDeg = lerpAngleDeg(a.sunAzimuthDeg, b.sunAzimuthDeg, s);
  out.sunColor.lerpColors(a.sunColor, b.sunColor, s);
  out.sunIntensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, s);
  out.hemiSkyColor.lerpColors(a.hemiSkyColor, b.hemiSkyColor, s);
  out.hemiGroundColor.lerpColors(a.hemiGroundColor, b.hemiGroundColor, s);
  out.hemiIntensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, s);
  out.fogColor.lerpColors(a.fogColor, b.fogColor, s);
  out.fogDensity = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, s);
  out.skyZenith.lerpColors(a.skyZenith, b.skyZenith, s);
  out.skyHorizon.lerpColors(a.skyHorizon, b.skyHorizon, s);
  out.skyGlowColor.lerpColors(a.skyGlowColor, b.skyGlowColor, s);
  out.exposure = THREE.MathUtils.lerp(a.exposure, b.exposure, s);
  out.bloomStrength = THREE.MathUtils.lerp(a.bloomStrength, b.bloomStrength, s);
  return out;
}

function blendWeightedMoods(moods, weights, out) {
  let wSum = 0;
  let maxW = -1;
  let dominant = moods[0];
  let sunElev = 0;
  let azSin = 0;
  let azCos = 0;
  let sunInt = 0;
  let hemiInt = 0;
  let fogDens = 0;
  let exp = 0;
  let bloom = 0;

  out.sunColor.setRGB(0, 0, 0);
  out.hemiSkyColor.setRGB(0, 0, 0);
  out.hemiGroundColor.setRGB(0, 0, 0);
  out.fogColor.setRGB(0, 0, 0);
  out.skyZenith.setRGB(0, 0, 0);
  out.skyHorizon.setRGB(0, 0, 0);
  out.skyGlowColor.setRGB(0, 0, 0);

  for (let i = 0; i < moods.length; i++) {
    const w = weights[i];
    if (w <= 1e-6) continue;
    const m = moods[i];
    wSum += w;
    if (w > maxW) {
      maxW = w;
      dominant = m;
    }
    sunElev += m.sunElevationDeg * w;
    const rad = THREE.MathUtils.degToRad(m.sunAzimuthDeg);
    azSin += Math.sin(rad) * w;
    azCos += Math.cos(rad) * w;
    sunInt += m.sunIntensity * w;
    hemiInt += m.hemiIntensity * w;
    fogDens += m.fogDensity * w;
    exp += m.exposure * w;
    bloom += m.bloomStrength * w;

    out.sunColor.r += m.sunColor.r * w;
    out.sunColor.g += m.sunColor.g * w;
    out.sunColor.b += m.sunColor.b * w;
    out.hemiSkyColor.r += m.hemiSkyColor.r * w;
    out.hemiSkyColor.g += m.hemiSkyColor.g * w;
    out.hemiSkyColor.b += m.hemiSkyColor.b * w;
    out.hemiGroundColor.r += m.hemiGroundColor.r * w;
    out.hemiGroundColor.g += m.hemiGroundColor.g * w;
    out.hemiGroundColor.b += m.hemiGroundColor.b * w;
    out.fogColor.r += m.fogColor.r * w;
    out.fogColor.g += m.fogColor.g * w;
    out.fogColor.b += m.fogColor.b * w;
    out.skyZenith.r += m.skyZenith.r * w;
    out.skyZenith.g += m.skyZenith.g * w;
    out.skyZenith.b += m.skyZenith.b * w;
    out.skyHorizon.r += m.skyHorizon.r * w;
    out.skyHorizon.g += m.skyHorizon.g * w;
    out.skyHorizon.b += m.skyHorizon.b * w;
    out.skyGlowColor.r += m.skyGlowColor.r * w;
    out.skyGlowColor.g += m.skyGlowColor.g * w;
    out.skyGlowColor.b += m.skyGlowColor.b * w;
  }

  const inv = wSum > 1e-6 ? 1 / wSum : 1;
  out.name = dominant.name;
  out.sunElevationDeg = sunElev * inv;
  out.sunAzimuthDeg = ((THREE.MathUtils.radToDeg(Math.atan2(azSin, azCos)) % 360) + 360) % 360;
  out.sunIntensity = sunInt * inv;
  out.hemiIntensity = hemiInt * inv;
  out.fogDensity = fogDens * inv;
  out.exposure = exp * inv;
  out.bloomStrength = bloom * inv;

  out.sunColor.multiplyScalar(inv);
  out.hemiSkyColor.multiplyScalar(inv);
  out.hemiGroundColor.multiplyScalar(inv);
  out.fogColor.multiplyScalar(inv);
  out.skyZenith.multiplyScalar(inv);
  out.skyHorizon.multiplyScalar(inv);
  out.skyGlowColor.multiplyScalar(inv);
  return out;
}

// ---------------------------------------------------------------------------
// Asset Normalization Helpers
// ---------------------------------------------------------------------------

function normalizeAssets(assetsInput) {
  const list = [];
  const map = new Map();
  if (!assetsInput) return { list, map };

  if (Array.isArray(assetsInput)) {
    for (const a of assetsInput) {
      if (!a) continue;
      list.push(a);
      if (a.id) map.set(a.id, a);
    }
  } else if (assetsInput instanceof Map) {
    for (const [id, a] of assetsInput.entries()) {
      if (!a) continue;
      const entry = a.id ? a : { ...a, id };
      list.push(entry);
      map.set(id, entry);
    }
  } else if (typeof assetsInput === 'object') {
    for (const [id, a] of Object.entries(assetsInput)) {
      if (!a) continue;
      list.push(a);
      map.set(a.id || id, a);
    }
  }
  return { list, map };
}

function queryAssetWorldPosition(asset, heroFallback, outVec) {
  if (asset) {
    if (typeof asset.getWorldPosition === 'function') {
      const res = asset.getWorldPosition(outVec);
      if (res && res.isVector3) {
        outVec.copy(res);
        return outVec;
      }
      if (Number.isFinite(outVec.x)) return outVec;
    }
    const obj = asset.root || asset.group || asset.object;
    if (obj && typeof obj.getWorldPosition === 'function') {
      obj.getWorldPosition(outVec);
      return outVec;
    }
  }
  if (heroFallback && heroFallback.position) {
    outVec.set(heroFallback.position.x, heroFallback.position.y, heroFallback.position.z);
    return outVec;
  }
  return outVec.set(0, 1.6, 6.4);
}

// ---------------------------------------------------------------------------
// 37-Knot (2.5s Spacing) C2 Centripetal Spline Choreography — 90.0s One-Take
// Unbroken single-take cinema flight uniting all 7 landmarks across 6 acts.
// ---------------------------------------------------------------------------

export function buildChoreography(layout = WORLD_LAYOUT) {
  const heroById = Object.fromEntries((layout.heroes || []).map((h) => [h.id, h]));
  const knots = ONE_TAKE_KNOTS;

  const positionCurve = new THREE.CatmullRomCurve3(
    knots.map((k) => new THREE.Vector3(k.pos[0], k.pos[1], k.pos[2])),
    false,
    'centripetal',
    0.5
  );

  const targetCurve = new THREE.CatmullRomCurve3(
    knots.map((k) => new THREE.Vector3(k.target[0], k.target[1], k.target[2])),
    false,
    'centripetal',
    0.5
  );

  const fovKnots = knots.map((k) => k.fov);

  // 6 continuous single-take acts mapped cleanly for interactive chapter pills & HUD captions
  const chapters = FILM_ACTS.map((act, index) => {
    const hero = act.heroId ? heroById[act.heroId] : null;
    const focusU = clamp(act.focusTime / TOUR_DURATION, 0, 1);
    return {
      index,
      id: act.id,
      heroId: act.heroId || null,
      actCode: act.code,
      title: act.title,
      fullName: hero?.name || act.title,
      subtitle: act.subtitle || hero?.subtitle || layout.worldSubtitle || '',
      moodId: act.heroId || 'default',
      mood: parseMood(hero?.moodPreset || layout.defaultMood || MOOD_PRESETS.default),
      startTime: act.startTime,
      focusTime: act.focusTime,
      endTime: act.endTime,
      vantagePos: positionCurve.getPoint(focusU).clone(),
      vantageTarget: targetCurve.getPoint(focusU).clone(),
      vantageFov: sampleOpenCatmullRom1D(fovKnots, focusU)
    };
  });

  // One continuous time-of-day arc across the film (world_layout.json -> timeOfDayArc).
  // Per-chapter hero moods are kept only for free-explore mode, so the sky never jumps palettes.
  const arcKeys = layout.timeOfDayArc?.keys;
  const moodKeyframes =
    Array.isArray(arcKeys) && arcKeys.length >= 2
      ? arcKeys.map((k) => ({ time: k.u * TOUR_DURATION, mood: parseMood(k.mood) }))
      : [
          ...chapters.map((ch) => ({ time: ch.focusTime, mood: ch.mood })),
          { time: 88.0, mood: parseMood(layout.defaultMood || MOOD_PRESETS.default) }
        ];

  return { knots, positionCurve, targetCurve, fovKnots, chapters, moodKeyframes, heroById };
}

// ---------------------------------------------------------------------------
// Main Director Factory
// ---------------------------------------------------------------------------

export function createDirector({
  camera,
  renderer,
  domElement,
  world,
  assets,
  layout = WORLD_LAYOUT
}) {
  const { positionCurve, targetCurve, fovKnots, chapters, moodKeyframes, heroById } =
    buildChoreography(layout);
  const normalizedAssets = normalizeAssets(assets);
  const waterY = layout.waterLevel ?? WATER_Y ?? 0.0;
  const viaduct = layout.viaductSpec || heroById['l0-scmaglev']?.viaductSpec || {
    origin: [72.0, 8.88, -44.0],
    yaw: -0.48,
    trackOffsetZ: 9.3443,
    southTrackOffsetZ: 9.3443,
    showcaseS: -72.0,
    trackY: 8.88
  };
  const viaductOriginX = viaduct.origin ? viaduct.origin[0] : 72.0;
  const viaductOriginZ = viaduct.origin ? viaduct.origin[2] : -44.0;
  const viaductYaw = viaduct.yaw ?? -0.48;
  const viaductCos = Math.cos(viaductYaw);
  const viaductSin = Math.sin(viaductYaw);

  // OrbitControls for Interactive Explorer Mode
  const controlsDom = domElement || renderer?.domElement;
  const controls = new OrbitControls(camera, controlsDom);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.492;
  controls.minPolarAngle = 0.08;
  controls.minDistance = 3.0;
  controls.maxDistance = 260.0;
  controls.enablePan = true;
  controls.panSpeed = 0.75;
  controls.rotateSpeed = 0.65;
  controls.zoomSpeed = 0.9;
  controls.enabled = false;

  // Director Runtime State
  let mode = 'tour'; // 'tour' | 'explore'
  let paused = false;
  let tourTime = 0.0;
  let currentFade = 0.0;
  let manualCameraLock = false;
  let lockedMood = null;
  let hudVisible = true;
  let lastChapterIndex = -1;

  // Smooth transition glide (used for jumpToChapter & Explore->Tour re-entry)
  let glide = null;

  // Scratch vectors & matrices to avoid per-frame allocations
  const _pos = new THREE.Vector3();
  const _target = new THREE.Vector3();
  const _pelicanPos = new THREE.Vector3();
  const _l0Pos = new THREE.Vector3();
  const _l0LiveTarget = new THREE.Vector3();
  const _trackTarget = new THREE.Vector3();
  const _heroPos = new THREE.Vector3();
  const _lookMatrix = new THREE.Matrix4();
  const _targetQuat = new THREE.Quaternion();
  const _up = new THREE.Vector3(0, 1, 0);
  const _currentTarget = new THREE.Vector3();
  const _moodScratch = createBlendScratch();

  // Precomputed hero proximity & explore mood blending metadata
  const heroList = layout.heroes || [];
  const heroMoods = heroList.map((h) => parseMood(h.moodPreset || getMoodPreset(h.id)));
  const defaultMoodParsed = parseMood(layout.defaultMood || MOOD_PRESETS.default);
  const exploreMoodPool = [defaultMoodParsed, ...heroMoods];
  const exploreMoodWeights = new Float64Array(exploreMoodPool.length);
  const proximities = Object.fromEntries(heroList.map((h) => [h.id, 0]));

  // Subscriber callbacks
  const stateListeners = new Set();
  const hudListeners = new Set();

  // Cancel active Explore glide immediately if the user grabs OrbitControls
  const onControlsStart = () => {
    if (mode === 'explore' && glide) {
      glide = null;
    }
  };
  controls.addEventListener('start', onControlsStart);

  // -------------------------------------------------------------------------
  // Ground & Water Clearance Enforcement
  // -------------------------------------------------------------------------

  function enforceClearance(pos, minAboveGround = 2.6) {
    const minWaterY = waterY + Math.min(2.2, minAboveGround + 0.8);
    let minY = minWaterY;
    if (world && typeof world.getGroundHeight === 'function') {
      const gh = world.getGroundHeight(pos.x, pos.z);
      if (Number.isFinite(gh)) {
        // Strictly guarantee >= 2.5m terrain clearance across every Act & mode
        minY = Math.max(minY, gh + minAboveGround);
      }
    }
    if (pos.y < minY) {
      pos.y = minY;
    }
    return pos;
  }

  // -------------------------------------------------------------------------
  // Chapter, Act & Smooth C2 Mood Blending
  // -------------------------------------------------------------------------

  function getChapterIndexAtTime(t) {
    const ct = clamp(t, 0, TOUR_DURATION);
    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];
      if (ct >= ch.startTime && (ct < ch.endTime || i === chapters.length - 1)) {
        return i;
      }
    }
    return 0;
  }

  function getActAtTime(t) {
    const ct = clamp(t, 0, TOUR_DURATION);
    for (let i = 0; i < CINEMA_ACTS.length; i++) {
      const act = CINEMA_ACTS[i];
      if (ct >= act.startTime && (ct < act.endTime || i === CINEMA_ACTS.length - 1)) {
        return act;
      }
    }
    return CINEMA_ACTS[0];
  }

  function evaluateTourMood(t) {
    const ct = clamp(t, 0, TOUR_DURATION);
    const n = moodKeyframes.length;
    if (ct <= moodKeyframes[0].time) {
      return blendTwoMoods(moodKeyframes[0].mood, moodKeyframes[0].mood, 0, _moodScratch);
    }
    if (ct >= moodKeyframes[n - 1].time) {
      return blendTwoMoods(moodKeyframes[n - 1].mood, moodKeyframes[n - 1].mood, 1, _moodScratch);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = moodKeyframes[i];
      const b = moodKeyframes[i + 1];
      if (ct >= a.time && ct <= b.time) {
        const alpha = (ct - a.time) / Math.max(b.time - a.time, 0.001);
        return blendTwoMoods(a.mood, b.mood, alpha, _moodScratch);
      }
    }
    return blendTwoMoods(moodKeyframes[0].mood, moodKeyframes[0].mood, 0, _moodScratch);
  }

  function evaluateExploreMood(camPos) {
    const altBoost = smoothstep(26.0, 58.0, camPos.y);
    exploreMoodWeights[0] = 0.28 + altBoost * 2.4;

    for (let i = 0; i < heroList.length; i++) {
      const h = heroList[i];
      const dx = camPos.x - h.position.x;
      const dz = camPos.z - h.position.z;
      const d2 = dx * dx + dz * dz;
      const sigma = h.id === 'pelican-cruiser' ? 28.0 : 54.0;
      exploreMoodWeights[i + 1] = Math.exp(-d2 / (2 * sigma * sigma));
    }
    return blendWeightedMoods(exploreMoodPool, exploreMoodWeights, _moodScratch);
  }

  function applyFade(fadeValue) {
    currentFade = clamp(fadeValue, 0, 1);
    if (world && typeof world.setFade === 'function') {
      world.setFade(currentFade);
    } else if (world?.post && typeof world.post.setFade === 'function') {
      world.post.setFade(currentFade);
    }
  }

  // -------------------------------------------------------------------------
  // Unified Single-Take C2 Spline + Live Hero Tracking Evaluator (ZERO cuts)
  // -------------------------------------------------------------------------

  const filmCtx = {
    getPelicanPose(outPos, outFwd) {
      const a = normalizedAssets.map.get('pelican-cruiser');
      if (a && typeof a.getPose === 'function') return a.getPose(outPos, outFwd);
      queryAssetWorldPosition(a, heroById['pelican-cruiser'], outPos);
      outFwd.set(1, 0, 0);
      return null;
    },
    getPelicanRestPose(outPos, outFwd) {
      const a = normalizedAssets.map.get('pelican-cruiser');
      if (a && typeof a.getRestPose === 'function') return a.getRestPose(outPos, outFwd);
      return this.getPelicanPose(outPos, outFwd);
    },
    getL0Position(out) {
      const a = normalizedAssets.map.get('l0-scmaglev');
      if (!a || typeof a.getWorldPosition !== 'function') return false;
      a.getWorldPosition(out);
      return true;
    }
  };
  const film = createFilm(filmCtx);
  // `?cut=reels`: 9:16 portrait shots on the same world clock (src/reels.js)
  const reels = isReelsCut() ? createReels({ film, ...filmCtx }) : null;
  let reelTime = 0.0;

  function evaluateSplinePose(t, outPos, outTarget, { includeLiveTracking = true } = {}) {
    const ct = clamp(t, 0, TOUR_DURATION);
    const res = reels
      ? reels.evaluate(reelTime, outPos, outTarget, { includeLiveTracking })
      : film.evaluate(ct, outPos, outTarget, { includeLiveTracking });
    enforceClearance(outPos, 2.4);
    return res.fov;
  }

  // -------------------------------------------------------------------------
  // Proximity Computation
  // -------------------------------------------------------------------------

  function computeProximities(camPos, t, activeChapterIdx) {
    const ct = clamp(t, 0, TOUR_DURATION);
    for (let i = 0; i < heroList.length; i++) {
      const hero = heroList[i];
      const asset = normalizedAssets.map.get(hero.id);
      let dist;
      if (hero.id === 'pelican-cruiser' && asset) {
        queryAssetWorldPosition(asset, hero, _heroPos);
        dist = camPos.distanceTo(_heroPos);
      } else if (hero.id === 'l0-scmaglev' && asset) {
        _heroPos.set(hero.position.x, hero.position.y, hero.position.z);
        const anchorDist = camPos.distanceTo(_heroPos);
        queryAssetWorldPosition(asset, hero, _heroPos);
        dist = Math.min(anchorDist, camPos.distanceTo(_heroPos));
      } else {
        _heroPos.set(hero.position.x, hero.position.y, hero.position.z);
        dist = camPos.distanceTo(_heroPos);
      }

      let prox = smoothstep(95.0, 18.0, dist);

      // Boost active chapter hero smoothly in Tour mode
      if (mode === 'tour' && activeChapterIdx > 0) {
        const ch = chapters[activeChapterIdx];
        if (ch && ch.heroId === hero.id) {
          const halfSpan = Math.max((ch.endTime - ch.startTime) * 0.5, 4.0);
          const distT = Math.abs(ct - ch.focusTime);
          const chBoost = 1.0 - smoothstep(halfSpan * 0.35, halfSpan * 1.15, distT);
          prox = Math.max(prox, chBoost * 0.96);
        }
      }
      proximities[hero.id] = clamp(prox, 0, 1);
    }
    return proximities;
  }

  // -------------------------------------------------------------------------
  // Camera Orientation Application
  // -------------------------------------------------------------------------

  function applyCameraLookAt(pos, target, fov, { slerpFactor = 1.0 } = {}) {
    camera.position.copy(pos);
    _currentTarget.copy(target);

    _lookMatrix.lookAt(camera.position, _currentTarget, _up);
    _targetQuat.setFromRotationMatrix(_lookMatrix);

    if (slerpFactor >= 0.999) {
      camera.quaternion.copy(_targetQuat);
    } else {
      camera.quaternion.slerp(_targetQuat, clamp(slerpFactor, 0.01, 1.0));
    }

    if (Math.abs(camera.fov - fov) > 1e-4) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
  }

  function applyBlendedMood(mood, immediate = false) {
    if (!world || typeof world.applyMood !== 'function' || !mood) return;
    if (immediate) {
      world.applyMood(mood, { immediate: true });
    } else {
      world.applyMood(mood, { immediate: false, speed: 14.0 });
    }
  }

  // -------------------------------------------------------------------------
  // State Snapshot & Notifications
  // -------------------------------------------------------------------------

  function getChapters() {
    return chapters.map((ch) => ({
      index: ch.index,
      id: ch.id,
      heroId: ch.heroId,
      actCode: ch.actCode,
      title: ch.title,
      fullName: ch.fullName,
      subtitle: ch.subtitle,
      moodId: ch.moodId,
      moodName: ch.mood.name,
      startTime: ch.startTime,
      focusTime: ch.focusTime,
      endTime: ch.endTime
    }));
  }

  function getActs() {
    return CINEMA_ACTS.map((a) => ({ ...a }));
  }

  function getActiveChapterIndex() {
    if (mode === 'tour') {
      return getChapterIndexAtTime(tourTime);
    }
    if (camera.position.y > 46.0) return 0;
    let bestIdx = 0;
    let bestDist = 72.0;
    for (let i = 1; i < chapters.length; i++) {
      const h = heroById[chapters[i].heroId];
      if (!h) continue;
      const d = Math.hypot(camera.position.x - h.position.x, camera.position.z - h.position.z);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function getState() {
    const chapterIndex = getActiveChapterIndex();
    const ch = chapters[chapterIndex] || chapters[0];
    const act = getActAtTime(tourTime);
    return {
      time: tourTime,
      duration: TOUR_DURATION,
      progress: clamp(tourTime / TOUR_DURATION, 0, 1),
      fade: currentFade,
      mode,
      paused,
      hudVisible,
      manualCameraLock,
      chapterIndex,
      act,
      chapter: {
        index: ch.index,
        id: ch.id,
        heroId: ch.heroId,
        actCode: ch.actCode,
        title: ch.title,
        fullName: ch.fullName,
        subtitle: ch.subtitle,
        moodId: ch.moodId,
        moodName: _moodScratch.name || ch.mood.name
      },
      moodName: _moodScratch.name || ch.mood.name,
      cameraPosition: [camera.position.x, camera.position.y, camera.position.z],
      cameraTarget: [_currentTarget.x, _currentTarget.y, _currentTarget.z],
      fov: camera.fov,
      proximities: { ...proximities }
    };
  }

  function emitState() {
    if (stateListeners.size === 0) return;
    const snap = getState();
    for (const cb of stateListeners) {
      try {
        cb(snap);
      } catch (_) {
        // Keep director loop resilient
      }
    }
  }

  // -------------------------------------------------------------------------
  // Public Control Actions
  // -------------------------------------------------------------------------

  function setHudVisible(visible) {
    hudVisible = Boolean(visible);
    for (const cb of hudListeners) {
      try {
        cb(hudVisible);
      } catch (_) {
        // Ignore listener error
      }
    }
    emitState();
  }

  function setMode(nextMode) {
    const normalized = nextMode === 'explore' ? 'explore' : 'tour';
    if (normalized === mode && !manualCameraLock) return;

    manualCameraLock = false;
    lockedMood = null;

    if (normalized === 'explore') {
      mode = 'explore';
      glide = null;
      applyFade(0.0);
      controls.target.copy(_currentTarget);
      controls.enabled = true;
      controls.update();
    } else {
      const fromPos = camera.position.clone();
      const fromTarget = controls.target.clone();
      const fromFov = camera.fov;
      controls.enabled = false;
      mode = 'tour';
      glide = {
        kind: 'tour-reentry',
        elapsed: 0,
        duration: 1.25,
        fromPos,
        fromTarget,
        fromFov,
        targetTime: tourTime
      };
    }
    emitState();
  }

  function toggleMode() {
    setMode(mode === 'tour' ? 'explore' : 'tour');
  }

  function pause() {
    paused = true;
    emitState();
  }

  function resume() {
    manualCameraLock = false;
    lockedMood = null;
    paused = false;
    emitState();
  }

  function togglePause() {
    if (paused) resume();
    else pause();
  }

  function jumpToChapter(index) {
    const idx = ((Math.floor(index) % chapters.length) + chapters.length) % chapters.length;
    const ch = chapters[idx];
    manualCameraLock = false;
    lockedMood = null;
    applyFade(0.0);

    const fromPos = camera.position.clone();
    const fromTarget = mode === 'explore' ? controls.target.clone() : _currentTarget.clone();
    const fromFov = camera.fov;

    if (mode === 'tour') {
      glide = {
        kind: 'tour-chapter',
        elapsed: 0,
        duration: 1.8,
        fromPos,
        fromTarget,
        fromFov,
        targetTime: ch.focusTime,
        toPos: ch.vantagePos.clone(),
        toTarget: ch.vantageTarget.clone(),
        toFov: ch.vantageFov
      };
      tourTime = ch.focusTime;
    } else {
      glide = {
        kind: 'explore-chapter',
        elapsed: 0,
        duration: 1.8,
        fromPos,
        fromTarget,
        fromFov,
        toPos: ch.vantagePos.clone(),
        toTarget: ch.vantageTarget.clone(),
        toFov: ch.vantageFov
      };
    }
    emitState();
  }

  // -------------------------------------------------------------------------
  // STRICT DETERMINISTIC CLOCK (QA, 180° Shutter Sub-Frames & 4K Master Export)
  // Zero variable-dt damping or slerp lag: exact pure function of t ∈ [0, 90].
  // -------------------------------------------------------------------------

  function setTime(t) {
    manualCameraLock = false;
    lockedMood = null;
    glide = null;
    mode = 'tour';
    controls.enabled = false;
    if (reels) {
      reelTime = clamp(Number(t) || 0, 0.0, reels.duration);
      tourTime = clamp(reels.worldTime(reelTime), 0.0, TOUR_DURATION);
    } else {
      tourTime = clamp(Number(t) || 0, 0.0, TOUR_DURATION);
    }

    // 1. Evaluate base spline position for initial proximity & immediate mood lock
    evaluateSplinePose(tourTime, _pos, _target, { includeLiveTracking: false });
    const chapterIdx = getChapterIndexAtTime(tourTime);
    const mood = evaluateTourMood(tourTime);
    applyBlendedMood(mood, true);

    // 2. Apply exact deterministic fade (0.0 for t <= 87.5s, silky smoothstep 0 -> 1 over [87.5, 90.0])
    applyFade(reels ? reels.fade(reelTime) : computeCinemaFade(tourTime));

    // 3. Deterministically advance world & EVERY asset strictly from exact time t
    const deterministicDt = 1 / 24;
    if (world && typeof world.update === 'function') {
      world.update(tourTime, deterministicDt);
    }
    computeProximities(_pos, tourTime, chapterIdx);
    for (const asset of normalizedAssets.list) {
      if (asset && typeof asset.update === 'function') {
        const prox = asset.id ? (proximities[asset.id] ?? 0) : 0;
        asset.update(tourTime, deterministicDt, prox);
      }
    }

    // 4. Re-evaluate final camera pose with exact live L0/Pelican positions & ZERO slerp lag
    const fov = evaluateSplinePose(tourTime, _pos, _target, { includeLiveTracking: true });
    applyCameraLookAt(_pos, _target, fov, { slerpFactor: 1.0 });
    controls.target.copy(_target);
    computeProximities(_pos, tourTime, chapterIdx);

    lastChapterIndex = chapterIdx;
    emitState();
    return getState();
  }

  // Deterministic direct camera lock for QA hero / establishing / 1:1 seam-crop shots
  function setCamera(posArray, targetArray, fov = 44, moodId = null) {
    manualCameraLock = true;
    paused = true;
    glide = null;
    controls.enabled = false;
    applyFade(0.0);

    _pos.set(posArray[0], posArray[1], posArray[2]);
    _target.set(targetArray[0], targetArray[1], targetArray[2]);
    applyCameraLookAt(_pos, _target, fov ?? camera.fov, { slerpFactor: 1.0 });
    controls.target.copy(_target);

    if (moodId) {
      lockedMood = typeof moodId === 'string' ? parseMood(getMoodPreset(moodId)) : parseMood(moodId);
      blendTwoMoods(lockedMood, lockedMood, 1.0, _moodScratch);
      applyBlendedMood(lockedMood, true);
    }

    const chIdx = getActiveChapterIndex();
    computeProximities(_pos, tourTime, chIdx);
    emitState();
    return getState();
  }

  // -------------------------------------------------------------------------
  // Per-Frame Interactive Update Loop
  // -------------------------------------------------------------------------

  function update(dt = 0.016) {
    const safeDt = clamp(dt, 0.0001, 0.1);

    if (manualCameraLock) {
      computeProximities(camera.position, tourTime, getActiveChapterIndex());
      return getState();
    }

    if (mode === 'tour') {
      if (glide) {
        glide.elapsed += safeDt;
        const raw = clamp(glide.elapsed / glide.duration, 0, 1);
        const eased = easeInOutCubic(raw);

        const targetFov = evaluateSplinePose(glide.targetTime, _pos, _target, {
          includeLiveTracking: true
        });
        _pos.lerpVectors(glide.fromPos, _pos, eased);
        _target.lerpVectors(glide.fromTarget, _target, eased);
        const fov = THREE.MathUtils.lerp(glide.fromFov, targetFov, eased);

        enforceClearance(_pos);
        applyCameraLookAt(_pos, _target, fov, { slerpFactor: 1.0 });
        controls.target.copy(_target);
        applyFade(computeCinemaFade(glide.targetTime) * eased);

        const mood = evaluateTourMood(glide.targetTime);
        applyBlendedMood(mood, false);

        if (raw >= 1.0) {
          tourTime = clamp(glide.targetTime, 0.0, TOUR_DURATION);
          glide = null;
        }
      } else {
        let wrappedRestart = false;
        if (!paused) {
          const nextT = tourTime + safeDt;
          if (nextT >= TOUR_DURATION) {
            tourTime = wrapTime(nextT, TOUR_DURATION);
            wrappedRestart = true;
          } else {
            tourTime = nextT;
          }
        }

        // Pose world & heroes for exact tourTime BEFORE framing so live tracking never lags a frame
        if (world && typeof world.update === 'function') {
          world.update(tourTime, safeDt);
        }
        const chIdxPre = getChapterIndexAtTime(tourTime);
        for (const asset of normalizedAssets.list) {
          if (asset && typeof asset.update === 'function') {
            const prox = asset.id ? (proximities[asset.id] ?? 0) : 0;
            asset.update(tourTime, safeDt, prox);
          }
        }

        // Evaluate unbroken C2 single-take pose (matches deterministic export bit-for-bit)
        const fov = evaluateSplinePose(tourTime, _pos, _target, {
          includeLiveTracking: true
        });
        applyCameraLookAt(_pos, _target, fov, { slerpFactor: 1.0 });
        controls.target.copy(_target);
        applyFade(computeCinemaFade(tourTime));

        const mood = evaluateTourMood(tourTime);
        applyBlendedMood(mood, wrappedRestart);
        computeProximities(camera.position, tourTime, chIdxPre);
      }

      if (glide) {
        if (world && typeof world.update === 'function') {
          world.update(tourTime, safeDt);
        }
        const chIdxNow = getChapterIndexAtTime(tourTime);
        computeProximities(camera.position, tourTime, chIdxNow);
        for (const asset of normalizedAssets.list) {
          if (asset && typeof asset.update === 'function') {
            const prox = asset.id ? (proximities[asset.id] ?? 0) : 0;
            asset.update(tourTime, safeDt, prox);
          }
        }
      }
    } else {
      // Interactive Explorer Mode
      applyFade(0.0);
      if (glide) {
        glide.elapsed += safeDt;
        const raw = clamp(glide.elapsed / glide.duration, 0, 1);
        const eased = easeInOutCubic(raw);

        camera.position.lerpVectors(glide.fromPos, glide.toPos, eased);
        controls.target.lerpVectors(glide.fromTarget, glide.toTarget, eased);
        const fov = THREE.MathUtils.lerp(glide.fromFov, glide.toFov, eased);
        if (Math.abs(camera.fov - fov) > 1e-4) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
        if (raw >= 1.0) {
          glide = null;
        }
      }

      controls.update();
      enforceClearance(camera.position);
      _currentTarget.copy(controls.target);

      const mood = lockedMood || evaluateExploreMood(camera.position);
      applyBlendedMood(mood, false);

      // Keep living world & assets gently animated in Explorer Mode
      tourTime = wrapTime(tourTime + safeDt, TOUR_DURATION);
      if (world && typeof world.update === 'function') {
        world.update(tourTime, safeDt);
      }
      const chIdxExp = getActiveChapterIndex();
      computeProximities(camera.position, tourTime, chIdxExp);
      for (const asset of normalizedAssets.list) {
        if (asset && typeof asset.update === 'function') {
          const prox = asset.id ? (proximities[asset.id] ?? 0) : 0;
          asset.update(tourTime, safeDt, prox);
        }
      }
    }

    const chapterIdx = getActiveChapterIndex();
    computeProximities(camera.position, tourTime, chapterIdx);

    if (chapterIdx !== lastChapterIndex) {
      lastChapterIndex = chapterIdx;
      emitState();
    }

    return getState();
  }

  // -------------------------------------------------------------------------
  // Initial Camera Pose & Global QA/Export Hook Registration
  // -------------------------------------------------------------------------

  {
    const initFov = evaluateSplinePose(0.0, _pos, _target, { includeLiveTracking: false });
    applyCameraLookAt(_pos, _target, initFov, { slerpFactor: 1.0 });
    controls.target.copy(_target);
    const initMood = evaluateTourMood(0.0);
    applyBlendedMood(initMood, true);
    applyFade(0.0);
    computeProximities(_pos, 0.0, 0);
    lastChapterIndex = 0;
  }

  // Expose deterministic QA & 4K export hooks on window.__WORLD_DIRECTOR__ and window.__setFrameTime
  const globalHook = {
    TOUR_DURATION,
    setTime,
    setCamera,
    setMode,
    jumpToChapter,
    pause,
    resume,
    getChapters,
    getActs,
    getState,
    setHudVisible
  };

  if (typeof window !== 'undefined') {
    window.__WORLD_DIRECTOR__ = globalHook;
    window.__setFrameTime = setTime;
    if (
      !window.__WORLD_RENDER_MOTION_BLUR_FRAME__ &&
      world &&
      typeof world.renderMotionBlurFrame === 'function'
    ) {
      window.__WORLD_RENDER_MOTION_BLUR_FRAME__ = (subTimes) =>
        world.renderMotionBlurFrame(subTimes, setTime);
    }
  }

  const publicApi = {
    TOUR_DURATION,
    acts: CINEMA_ACTS,
    chapters,
    controls,
    update,
    setTime,
    setCamera,
    setMode,
    toggleMode,
    jumpToChapter,
    pause,
    resume,
    togglePause,
    getChapters,
    getActs,
    getState,
    getProximities: () => ({ ...proximities }),
    getActiveMood: () => _moodScratch,
    setHudVisible,
    onStateChange(cb) {
      if (typeof cb === 'function') stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },
    onHudVisibilityChange(cb) {
      if (typeof cb === 'function') hudListeners.add(cb);
      return () => hudListeners.delete(cb);
    },
    dispose() {
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      stateListeners.clear();
      hudListeners.clear();
      if (typeof window !== 'undefined') {
        if (window.__WORLD_DIRECTOR__ === globalHook) {
          delete window.__WORLD_DIRECTOR__;
        }
        if (window.__setFrameTime === setTime) {
          delete window.__setFrameTime;
        }
      }
    }
  };

  return publicApi;
}
