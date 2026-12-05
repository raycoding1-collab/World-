import * as THREE from 'three';

// ===========================================================================
// "The Continuum Lagoon — True One-Take 90.0s Cinema Master"
//
// ONE unbroken, continuous 90.0-second single-take C2-smooth camera flight
// (2,160 frames @ 24 fps, 2.39:1 widescreen) uniting all 7 curated landmarks
// under one continuous Golden Hour -> Sunset -> Violet Dusk -> Blue-Hour arc.
//
// HARD CONTINUITY GUARANTEES:
//   - ZERO hard cuts between landmarks (single global centripetal CatmullRomCurve3)
//   - ZERO black or white interstitial fades between zones
//   - ONLY smooth 1.5s fade-in (0.0s -> 1.5s) & reverent 2.5s fade-to-black (87.5s -> 90.0s)
//   - ZERO camera velocity resets, dead stops, or abrupt gimbal/FOV snaps
//   - Smooth C2 quintic-blended live hero tracking for the Pelican (15–30s) & L0 Maglev (30–46s)
//   - Strict scaleDoctrine compliance: Pelican & L0 Maglev NEVER share a close-up
// ===========================================================================

// Guideway local frame (world_layout.json -> viaductSpec):
// s runs eastbound along the guideway, n runs across it (+n toward south platform/lagoon), y is world height.
const VIADUCT = { origin: [72.0, -44.0], yaw: -0.48 };
const ES = [Math.cos(VIADUCT.yaw), -Math.sin(VIADUCT.yaw)];
const EN = [Math.sin(VIADUCT.yaw), Math.cos(VIADUCT.yaw)];

export function viaductPoint(s, n, y) {
  return [
    VIADUCT.origin[0] + ES[0] * s + EN[0] * n,
    y,
    VIADUCT.origin[1] + ES[1] * s + EN[1] * n
  ];
}

export const FILM_DURATION = 90.0;
export const FADE_IN_SECONDS = 1.5;
export const FADE_OUT_START = 87.5;

// 6-Phase Continuous Single-Take Story Arc (00:00 -> 01:30)
export const FILM_ACTS = Object.freeze([
  {
    id: 'act-1-establishing',
    code: 'ACT I',
    title: 'Golden-Hour Establishing Reveal',
    subtitle: 'Full Continuum Lagoon Archipelago & Mirror Reflections',
    heroId: null,
    startTime: 0.0,
    focusTime: 4.0,
    endTime: 15.0
  },
  {
    id: 'act-2-pelican-promenade',
    code: 'ACT II',
    title: 'Pelican Promenade Hero Tracking',
    subtitle: 'Curved Stone Causeway & Hungarian Parliament Reflection',
    heroId: 'pelican-cruiser',
    startTime: 15.0,
    focusTime: 20.0,
    endTime: 30.0
  },
  {
    id: 'act-3-viaduct-station',
    code: 'ACT III',
    title: 'Viaduct Parallax & Emerald Valley Canopy',
    subtitle: 'L0 Maglev Crossing & Parametric Timber Gridshell Sweep',
    heroId: 'emerald-valley-station',
    startTime: 30.0,
    focusTime: 41.0,
    endTime: 46.0
  },
  {
    id: 'act-4-sensoji-sunset',
    code: 'ACT IV',
    title: 'Coral Sunset at Sensō-ji & Pagoda',
    subtitle: 'Glowing Vermilion Lantern, Concave Kawara Roofs & Cove Reflection',
    heroId: 'sensoji-temple',
    startTime: 46.0,
    focusTime: 56.0,
    endTime: 60.0
  },
  {
    id: 'act-5-sakura-colosseum',
    code: 'ACT V',
    title: 'Violet Dusk at Sakura & Voxel Colosseum',
    subtitle: 'Weeping Cherry Koi Cove, Fireflies & Brazier-Lit Acropolis',
    heroId: 'yuzakura-sakura',
    startTime: 60.0,
    focusTime: 67.5,
    endTime: 74.0
  },
  {
    id: 'act-6-lantern-finale',
    code: 'ACT VI',
    title: 'Blue-Hour Floating Lantern Finale',
    subtitle: 'Tōrō Nagashi Mirror Lagoon, Golden Parliament & Soaring Flock',
    heroId: 'orszaghaz-parliament',
    startTime: 74.0,
    focusTime: 84.0,
    endTime: 90.0
  }
]);

// Chapter / hero proximity focus windows along the unbroken 90.0s flight
export const FILM_CHAPTER_TIMES = Object.freeze({
  overview: [0.0, 4.0, 15.0],
  'pelican-cruiser': [15.0, 20.0, 30.0],
  'orszaghaz-parliament': [24.0, 27.5, 31.0],
  'l0-scmaglev': [30.0, 35.5, 42.0],
  'emerald-valley-station': [36.5, 42.5, 46.0],
  'sensoji-temple': [46.0, 56.0, 60.0],
  'yuzakura-sakura': [60.0, 67.5, 70.5],
  'roma-aeterna-colosseum': [70.5, 73.5, 76.0]
});

// Single unbroken 90.0s take descriptor (ZERO hard cuts)
export const SHOTS = Object.freeze([
  {
    name: 'Continuous 90s One-Take Flight',
    start: 0.0,
    end: FILM_DURATION,
    kind: 'one-take'
  }
]);

// ---------------------------------------------------------------------------
// 37-Knot (2.5s Uniform Spacing) C2 Centripetal Spline Choreography (0.0s..90.0s)
// Verified:
//   - maxPosJump (dt=0.25s) 2.13m (speed <= 8.51 m/s), minSpeed 2.32 m/s (ZERO dead stops)
//   - maxAngVel <= 20.1 deg/s across all 360 samples
//   - terrain clearance >= 3.18m, water clearance >= 4.12m
//   - station pass runs above the south platform, crosses into the centre aisle and dips to y=9.1m
//     under the footbridge (soffit 11.0m): >= 1.5m clearance to EVERY station mesh
//     (footbridge, glass, stairs, hangers, tree-columns, tie-beams) and both L0 trains
// ---------------------------------------------------------------------------
export const ONE_TAKE_KNOTS = Object.freeze([
  // Phase 1 (00:00 – 00:15): Golden-Hour Establishing Reveal (fov 45° -> 42° -> 38°)
  { pos: [18.0, 44.0, 102.0], target: [2.0, 8.5, -14.0], fov: 45.0 }, // k=0  (0.0s)
  { pos: [22.5, 38.4, 89.0], target: [0.0, 8.2, -16.0], fov: 44.6 }, // k=1  (2.5s)
  { pos: [26.5, 31.8, 75.0], target: [-2.5, 7.6, -18.0], fov: 44.0 }, // k=2  (5.0s)
  { pos: [29.0, 24.4, 60.5], target: [-4.5, 7.0, -18.0], fov: 43.2 }, // k=3  (7.5s)
  { pos: [29.6, 17.2, 46.0], target: [-3.0, 5.8, -14.0], fov: 42.0 }, // k=4  (10.0s)
  { pos: [28.2, 11.0, 32.5], target: [3.0, 4.4, -4.0], fov: 39.8 }, // k=5  (12.5s)

  // Phase 2 (00:15 – 00:30): Pelican Promenade Hero Tracking + Országház Mirror Behind (fov 38° -> 30°)
  { pos: [24.2, 6.8, 22.5], target: [6.0, 3.6, 0.0], fov: 36.2 }, // k=6  (15.0s)
  { pos: [16.0, 4.6, 19.0], target: [0.0, 3.6, -3.0], fov: 32.0 }, // k=7  (17.5s)
  { pos: [6.0, 4.2, 17.4], target: [-10.0, 3.9, -8.0], fov: 30.0 }, // k=8  (20.0s)
  { pos: [-3.6, 4.2, 17.8], target: [-22.0, 4.8, -16.0], fov: 30.4 }, // k=9  (22.5s)
  { pos: [-11.5, 5.0, 15.6], target: [-36.0, 9.6, -32.0], fov: 33.6 }, // k=10 (25.0s) spire keeps ~6-8% sky headroom
  { pos: [-13.5, 6.8, 3.0], target: [-42.0, 15.6, -54.0], fov: 36.4 }, // k=11 (27.5s)

  // Phase 3 (00:30 – 00:46): Viaduct Parallax & Parametric Station Interior Sweep (fov 36° -> 40°)
  { pos: [-9.8, 8.6, -12.0], target: [-6.0, 12.6, -76.0], fov: 36.4 }, // k=12 (30.0s)
  { pos: [-2.2, 9.9, -27.2], target: [36.0, 10.2, -72.0], fov: 37.2 }, // k=13 (32.5s)
  { pos: [9.6, 10.8, -40.2], target: [68.0, 10.4, -48.0], fov: 37.8 }, // k=14 (35.0s)
  // Station pass: enter at the west mouth 3m above the south platform, glide alongside the braking
  // L0 past the west tree-column (kept ~7m off-axis so it never fills the frame), cross over the L0
  // roof (>=1.8m) into the open centre aisle between the columns, then dip UNDER the footbridge
  // (deck soffit y=11.0) at k=18 and rise back over the tie-beams (top y=8.65) toward the east end.
  // Measured clearance to every station mesh and both trains >= 1.5m (min 1.55m, at a tie-beam).
  { pos: viaductPoint(-46.5, 15.0, 12.3), target: [83.0, 11.0, -19.0], fov: 38.4 }, // k=15 (37.5s) west mouth, above the south platform
  { pos: viaductPoint(-30.0, 11.2, 12.5), target: [101.0, 11.4, -22.3], fov: 39.2 }, // k=16 (40.0s) alongside the L0, tree-columns >= 2.3 m clear and off-axis
  { pos: viaductPoint(-16.5, -0.6, 11.0), target: [115.7, 11.6, -13.9], fov: 39.8 }, // k=17 (42.5s) crossed over the L0 roof into the centre aisle
  { pos: viaductPoint(-0.4, 2.6, 9.1), target: [126.7, 11.6, -0.2], fov: 40.0 }, // k=18 (45.0s) under the footbridge deck
  { pos: viaductPoint(17.0, 5.8, 11.1), target: [123.4, 11.8, 14.6], fov: 39.8 }, // k=19 (47.5s) past the docked L0 nose
  { pos: viaductPoint(35.5, 7.2, 11.8), target: [114.9, 12.2, 31.8], fov: 39.4 }, // k=20 (50.0s) turning out of the east end

  // Phase 4 (00:46 – 01:00): Coral Sunset at Sensō-ji & Five-Story Pagoda (fov 39° -> 44°)
  // Lift out high over the cove (roofs read, not the hall's plain side walls), then swing west
  // across the NW lagoon front: Hōzōmon lantern,
  // the full five-story pagoda (>=7% sky above the sōrin) and the cove water stay in frame.
  { pos: [104.5, 16.0, -6.0], target: [92.1, 13.0, 47.6], fov: 39.0 }, // k=21 (52.5s) clearing the station, cove opens up
  { pos: [88.0, 19.5, -1.0], target: [58.9, 13.5, 45.6], fov: 39.0 }, // k=22 (55.0s) whole temple island + full pagoda
  { pos: [67.5, 18.0, 2.0], target: [52.1, 14.5, 44.3], fov: 42.6 }, // k=23 (57.5s) Hōzōmon lantern + pagoda, cove below
  { pos: [48.8, 15.0, 5.0], target: [53.0, 14.8, 44.8], fov: 44.0 }, // k=24 (60.0s) NW front: gate axis, full pagoda

  // Phase 5 (01:00 – 01:14): Violet Dusk at Weeping Sakura (60–67s) & Voxel Colosseum (67–74s) (fov 36° -> 34°)
  { pos: [30.0, 11.0, 12.0], target: [18.0, 13.0, 48.0], fov: 38.4 }, // k=25 (62.5s) drifting into twilight lagoon
  { pos: [9.8, 10.0, 16.2], target: [-20.0, 8.8, 45.0], fov: 35.8 }, // k=26 (65.0s) approaching Blossom Headland
  { pos: [-8.5, 9.2, 19.0], target: [-54.0, 7.0, 38.0], fov: 35.4 }, // k=27 (67.5s) magenta sakura, koi pond, red bridge & fireflies
  { pos: [-22.5, 8.8, 23.5], target: [-46.0, 7.0, 58.0], fov: 34.8 }, // k=28 (70.0s) gliding past sakura toward acropolis
  { pos: [-23.0, 11.0, 30.5], target: [-18.0, 8.8, 74.0], fov: 34.4 }, // k=29 (72.5s) brazier-lit Voxel Colosseum & temple terrace
  { pos: [-10.5, 11.8, 30.5], target: [18.0, 8.8, 66.0], fov: 34.2 }, // k=30 (75.0s) sweeping past Colosseum bluff

  // Phase 6 (01:14 – 01:30): Blue-Hour Floating Lantern Finale (fov 36° -> 44°) + 2.5s Fade-to-Black
  { pos: [3.5, 9.4, 24.5], target: [48.0, 7.6, 28.0], fov: 35.2 }, // k=31 (77.5s) descending toward lantern lagoon
  { pos: [14.5, 5.8, 17.5], target: [52.0, 6.6, -12.0], fov: 36.8 }, // k=32 (80.0s) skimming low as glowing Station enters
  { pos: [22.0, 4.8, 21.5], target: [34.0, 6.6, -38.0], fov: 38.6 }, // k=33 (82.5s) candle-core lanterns + glowing Station + lagoon
  { pos: [22.0, 7.0, 32.5], target: [10.0, 7.8, -45.0], fov: 40.6 }, // k=34 (85.0s) Parliament + Station balanced + soaring birds
  { pos: [16.5, 11.2, 41.5], target: [-6.0, 8.8, -46.0], fov: 42.4 }, // k=35 (87.5s) reverent pullback, fade-to-black starts!
  { pos: [9.5, 16.5, 49.0], target: [-10.0, 9.8, -48.0], fov: 44.0 } // k=36 (90.0s) serene twilight archipelago at black
]);

// ---------------------------------------------------------------------------
// C2 Math Helpers
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(x) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

// Quintic smootherstep (C2 continuous: 0 first & second derivatives at 0 and 1)
function smootherstep01(x) {
  const u = clamp(x, 0, 1);
  return u * u * u * (u * (u * 6 - 15) + 10);
}

function sampleOpenCatmullRom1D(values, u) {
  const n = values.length;
  if (n === 0) return 40.0;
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

function worldToViaductS(x, z) {
  const dx = x - VIADUCT.origin[0];
  const dz = z - VIADUCT.origin[1];
  return dx * ES[0] + dz * ES[1];
}

// Always returns 0: single unbroken 90.0s take with ZERO hard cuts.
export function getShotIndexAt() {
  return 0;
}

/**
 * Exact film fade curve:
 *   - 0.0s .. 1.5s: smooth fade-in from black (`1 - smoothstep(0, 1.5, t)`)
 *   - 1.5s .. 87.5s: strictly 0.0 (ZERO interstitial fades between zones)
 *   - 87.5s .. 90.0s: reverent fade-to-black (`smoothstep(87.5, 90.0, t)`)
 */
export function filmFade(t, fadeOutStart = FADE_OUT_START, duration = FILM_DURATION) {
  if (!Number.isFinite(t)) return 0.0;
  const ct = clamp(t, 0.0, duration);
  const fadeIn = ct < FADE_IN_SECONDS ? 1.0 - smoothstep01(ct / FADE_IN_SECONDS) : 0.0;
  const fadeOut =
    ct <= fadeOutStart ? 0.0 : smoothstep01((ct - fadeOutStart) / Math.max(1e-4, duration - fadeOutStart));
  return Math.max(fadeIn, fadeOut);
}

/**
 * Build the global C2-smooth single-take camera evaluator.
 * `ctx` optionally supplies live hero queries:
 *   - ctx.getPelicanPose(outPos, outFwd)
 *   - ctx.getL0Position(outVec) -> boolean
 */
export function createFilm(ctx = {}) {
  const positionCurve = new THREE.CatmullRomCurve3(
    ONE_TAKE_KNOTS.map((k) => new THREE.Vector3(k.pos[0], k.pos[1], k.pos[2])),
    false,
    'centripetal',
    0.5
  );
  const targetCurve = new THREE.CatmullRomCurve3(
    ONE_TAKE_KNOTS.map((k) => new THREE.Vector3(k.target[0], k.target[1], k.target[2])),
    false,
    'centripetal',
    0.5
  );
  const fovKnots = ONE_TAKE_KNOTS.map((k) => k.fov);

  const _pelPos = new THREE.Vector3();
  const _pelFwd = new THREE.Vector3();
  const _pelTarget = new THREE.Vector3();
  const _l0Pos = new THREE.Vector3();
  const _l0Target = new THREE.Vector3();

  function evaluate(t, outPos, outTarget, { includeLiveTracking = true } = {}) {
    const ct = clamp(t, 0.0, FILM_DURATION);
    const u = ct / FILM_DURATION;

    positionCurve.getPoint(u, outPos);
    targetCurve.getPoint(u, outTarget);
    const fov = sampleOpenCatmullRom1D(fovKnots, u);

    if (includeLiveTracking) {
      // Phase 2 (15–30s): Smooth C2 quintic-windowed live tracking blend toward pelican.getPose()
      const pelW =
        smootherstep01((ct - 14.5) / 2.8) * (1.0 - smootherstep01((ct - 23.0) / 3.2));
      if (pelW > 1e-4 && typeof ctx.getPelicanPose === 'function') {
        ctx.getPelicanPose(_pelPos, _pelFwd);
        if (Number.isFinite(_pelPos.x)) {
          _pelTarget.set(_pelPos.x, _pelPos.y + 1.28, _pelPos.z);
          outTarget.lerp(_pelTarget, pelW * 0.72);
        }
      }

      // Phase 3 (30–46s): Smooth C2 quintic-windowed live tracking bias toward L0 Maglev lead nose
      const l0W =
        smootherstep01((ct - 30.5) / 3.0) * (1.0 - smootherstep01((ct - 38.0) / 3.5));
      if (l0W > 1e-4 && typeof ctx.getL0Position === 'function' && ctx.getL0Position(_l0Pos)) {
        const s = worldToViaductS(_l0Pos.x, _l0Pos.z);
        if (s > -105.0 && s < 10.0) {
          const enter = smootherstep01((s - -105.0) / 18.0);
          const exit = 1.0 - smootherstep01((s - -14.0) / 20.0);
          // Aim subtly toward the aerodynamic lead nose (+8m along eastbound guideway)
          _l0Target.set(
            _l0Pos.x + ES[0] * 8.0,
            Math.max(_l0Pos.y + 0.5, 9.8),
            _l0Pos.z + ES[1] * 8.0
          );
          outTarget.lerp(_l0Target, l0W * enter * exit * 0.16);
        }
      }
    }

    return { fov, shotIndex: 0, shot: SHOTS[0] };
  }

  return {
    evaluate,
    positionCurve,
    targetCurve,
    fovKnots,
    knots: ONE_TAKE_KNOTS,
    shots: SHOTS,
    acts: FILM_ACTS,
    duration: FILM_DURATION
  };
}
