import * as THREE from 'three';

// ===========================================================================
// "The Pelican's Evening Round": the 90-second film as a shot list.
//
// At the end of the day the pelican rides its bread round across the lagoon bridge,
// and the camera hands off from the bird to each landmark and back. One continuous
// sun carries the film from golden hour to blue hour (world_layout.json -> timeOfDayArc).
//
// Shots start and end on whole seconds, so with the exporter's subframes (all inside
// [t, t + 1/96 s)) no frame ever blends two shots. Cuts are hard.
//
// Shot kinds:
//  - world:    camera keys in world space.
//  - pelican:  camera and aim as offsets in the rider's frame [ahead, up, side(+right)].
//  - backdrop: camera on the far side of the pelican from a landmark, so with a long lens
//              the landmark towers behind the bird.
// Optional `track: { l0: w }` biases the aim toward the live eastbound maglev.
// ===========================================================================

// Guideway frame (world_layout.json -> viaductSpec): s runs along the track, n across it
// (+n toward the southbound side), y is height.
const VIADUCT = { origin: [72.0, -44.0], yaw: -0.48 };
const ES = [Math.cos(VIADUCT.yaw), -Math.sin(VIADUCT.yaw)];
const EN = [Math.sin(VIADUCT.yaw), Math.cos(VIADUCT.yaw)];
function viaduct(s, n, y) {
  return [VIADUCT.origin[0] + ES[0] * s + EN[0] * n, y, VIADUCT.origin[1] + ES[1] * s + EN[1] * n];
}

const LANDMARK = {
  parliamentDome: [-50.0, 16.0, -55.0],
  pagoda: [58.0, 14.0, 40.0],
  sakura: [-56.0, 5.0, 34.0]
};

export const FILM_DURATION = 90.0;
export const FADE_IN_SECONDS = 1.6;

export const SHOTS = [
  {
    // 1. Cold open: out of black onto the basket of baguettes and the pelican's head, eye & amber bill.
    name: 'Cold open: the bread basket',
    start: 0, end: 6, kind: 'pelican',
    keys: [
      { cam: [2.45, 1.82, 1.72], aim: [0.28, 1.76, 0.0], fov: 32.0 },
      { cam: [2.05, 1.88, 1.48], aim: [0.22, 1.86, 0.0], fov: 30.0 }
    ]
  },
  {
    // 2. Establishing: the whole archipelago in late golden light.
    name: 'Establishing glide',
    start: 6, end: 16, kind: 'world',
    keys: [
      { pos: [10.0, 58.0, 128.0], target: [4.0, 8.0, -10.0], fov: 44 },
      { pos: [-2.0, 50.0, 108.0], target: [0.0, 8.6, -14.0], fov: 43.5 },
      { pos: [-14.0, 42.0, 88.0], target: [-8.0, 9.4, -20.0], fov: 42.5 }
    ]
  },
  {
    // 3. The pelican crosses the bridge crown; the Parliament towers behind on a long lens.
    name: 'Pelican before Országház',
    start: 16, end: 24, kind: 'backdrop',
    landmark: LANDMARK.parliamentDome,
    dist: [9.5, 8.0], height: [1.9, 2.1], side: [-1.2, 1.4], aimBlend: 0.035, fov: [22, 21]
  },
  {
    // 4. Low water-skim toward the golden Parliament with full planar mirror reflection across the lagoon.
    name: 'Országház across the mirror',
    start: 24, end: 33, kind: 'world',
    keys: [
      { pos: [-16.0, 8.4, 16.0], target: [-48.0, 9.2, -53.0], fov: 39 },
      { pos: [-10.0, 5.8, 2.5], target: [-49.5, 9.6, -54.5], fov: 37 },
      { pos: [-5.5, 4.6, -9.5], target: [-48.0, 9.8, -56.0], fov: 35.5 }
    ]
  },
  {
    // 5. The maglev bursts out across the lagoon viaduct; the camera pans with it.
    name: 'L0 across the lagoon',
    start: 33, end: 45, kind: 'world',
    keys: [
      { pos: [2.0, 7.6, -34.0], target: [-6.0, 9.8, -66.0], fov: 37 },
      { pos: [10.5, 10.4, -31.0], target: [20.0, 9.8, -60.0], fov: 37.5 },
      { pos: [18.0, 12.6, -24.0], target: [42.0, 10.0, -52.0], fov: 36 },
      { pos: [24.0, 14.0, -12.0], target: [58.0, 10.4, -44.0], fov: 35 }
    ],
    track: { l0: 0.55 }
  },
  {
    // 6. Into Emerald Valley: the train glides in and dwells; the camera dollies along the
    //    platform beside it, under the gridshell.
    name: 'Emerald Valley arrival',
    start: 45, end: 53, kind: 'world',
    keys: [
      { pos: viaduct(-36.0, 14.5, 10.6), target: viaduct(6.0, 9.4, 10.0), fov: 40 },
      { pos: viaduct(-24.0, 14.8, 10.9), target: viaduct(12.0, 9.3, 10.1), fov: 39 },
      { pos: viaduct(-12.0, 15.2, 11.4), target: viaduct(20.0, 9.2, 10.2), fov: 38 }
    ]
  },
  {
    // 7. Sunset: the pelican rides west with the pagoda glowing behind.
    name: 'Pelican before Sensō-ji',
    start: 53, end: 61, kind: 'backdrop',
    landmark: LANDMARK.pagoda,
    dist: [8.0, 7.0], height: [1.8, 2.1], side: [4.6, 3.6], aimBlend: 0.05, fov: [24, 23]
  },
  {
    // 8. Afterglow: push toward Sensō-ji as its lanterns come on (clean sky headroom above pagoda sōrin).
    name: 'Sensō-ji lantern light',
    start: 61, end: 68, kind: 'world',
    keys: [
      { pos: [20.5, 12.8, 9.5], target: [60.0, 14.4, 38.5], fov: 39.5 },
      { pos: [27.0, 11.4, 16.0], target: [60.0, 15.2, 41.0], fov: 37.5 }
    ]
  },
  {
    // 9. Early blue hour over the weeping sakura; the pelican passes beneath on the west loop.
    name: 'Yūzakura at dusk',
    start: 68, end: 76, kind: 'world',
    // Close and low, pushing in under the weeping curtains as the stone lanterns glow.
    keys: [
      { pos: [-38.0, 5.6, 21.0], target: [-56.0, 6.6, 35.0], fov: 44 },
      { pos: [-43.5, 4.4, 25.5], target: [-56.0, 7.2, 35.0], fov: 41 }
    ]
  },
  {
    // 10. Blue hour: orbit over Roma Aeterna as the braziers burn.
    name: 'Roma Aeterna braziers',
    start: 76, end: 82, kind: 'world',
    // From the south the ensemble separates: the Colosseum's broken ruin face (left) and the
    // marble temple (right), with the lagoon and the lit Parliament beyond.
    keys: [
      { pos: [-18.0, 15.0, 98.0], target: [-4.0, 8.5, 60.0], fov: 38 },
      { pos: [-4.0, 14.0, 99.0], target: [-2.0, 8.5, 59.0], fov: 37 },
      { pos: [8.0, 13.0, 96.0], target: [0.0, 8.5, 58.0], fov: 36 }
    ]
  },
  {
    // 11. The round ends: the pelican brakes on the bridge crown; pull back to the lit lagoon.
    name: 'Finale: the lagoon at blue hour',
    start: 82, end: 90, kind: 'pelican',
    keys: [
      { cam: [-3.0, 1.9, 4.4], aim: [0.4, 1.3, 0.0], fov: 34 },
      { cam: [-6.0, 4.5, 9.0], aim: [-12.0, 3.2, -8.0], fov: 38 },
      { cam: [-10.0, 12.0, 26.0], aim: [-38.0, 7.0, -40.0], fov: 44 }
    ],
    anchor: 'rest'
  }
];

export const FILM_ACTS = Object.freeze([
  { id: 'act-a', code: 'ACT I', title: 'Cold Open & Golden-Hour Establishing', startTime: 0.0, endTime: 16.0 },
  { id: 'act-b', code: 'ACT II', title: 'The Quay: Pelican & Országház', startTime: 16.0, endTime: 33.0 },
  { id: 'act-c', code: 'ACT III', title: 'The Maglev Arrives at Emerald Valley', startTime: 33.0, endTime: 53.0 },
  { id: 'act-d', code: 'ACT IV', title: 'Sunset at Sensō-ji & the Weeping Sakura', startTime: 53.0, endTime: 76.0 },
  { id: 'act-e', code: 'ACT V', title: 'Roma Aeterna at Blue Hour', startTime: 76.0, endTime: 82.0 },
  { id: 'act-f', code: 'ACT VI', title: 'The Round Ends', startTime: 82.0, endTime: 90.0 }
]);

// Chapter (HUD title / proximity) timing for each hero in the film.
export const FILM_CHAPTER_TIMES = {
  overview: [0.0, 10.0, 16.0],
  'orszaghaz-parliament': [16.0, 28.0, 33.0],
  'l0-scmaglev': [33.0, 39.0, 45.0],
  'emerald-valley-station': [45.0, 49.0, 53.0],
  'sensoji-temple': [53.0, 64.0, 68.0],
  'yuzakura-sakura': [68.0, 72.0, 76.0],
  'roma-aeterna-colosseum': [76.0, 79.0, 82.0],
  'pelican-cruiser': [82.0, 85.0, 90.0]
};

// ---------------------------------------------------------------------------

const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep01(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
// Gentle ease: half linear, half smoothstep, so moves start and settle without feeling floaty.
const ease = (p) => 0.5 * p + 0.5 * smoothstep01(p);

function sampleKeys(keys, p, pick, out) {
  // Catmull-Rom through key values (clamped ends), for smooth multi-key moves.
  const n = keys.length;
  if (n === 1) return out.fromArray(pick(keys[0]));
  const x = p * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  const f = x - i;
  const P = (k) => pick(keys[Math.max(0, Math.min(n - 1, k))]);
  const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
  const f2 = f * f, f3 = f2 * f;
  for (let c = 0; c < 3; c++) {
    out.setComponent(c, 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * f + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * f2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * f3));
  }
  return out;
}
function sampleScalarKeys(keys, p, pick) {
  const n = keys.length;
  if (n === 1) return pick(keys[0]);
  const x = p * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  return lerp(pick(keys[i]), pick(keys[i + 1]), smoothstep01(x - i));
}
const range = (v, p) => (Array.isArray(v) ? lerp(v[0], v[1], p) : v);

export function getShotIndexAt(t) {
  for (let i = SHOTS.length - 1; i >= 0; i--) if (t >= SHOTS[i].start) return i;
  return 0;
}

/**
 * Create the film evaluator. `ctx` supplies live hero queries:
 *   ctx.getPelicanPose(outPos, outFwd), ctx.getPelicanRestPose(outPos, outFwd) and
 *   ctx.getL0Position(outVec) -> boolean (visible).
 */
export function createFilm(ctx) {
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _pel = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _l0 = new THREE.Vector3();
  const _side = new THREE.Vector3();

  function riderFrameToWorld(local, out) {
    // local = [ahead, up, side(+right)]
    out.copy(_pel)
      .addScaledVector(_fwd, local[0])
      .addScaledVector(_right, local[2]);
    out.y += local[1];
    return out;
  }

  function evaluate(t, outPos, outTarget) {
    const ct = Math.min(Math.max(t, 0), FILM_DURATION);
    const index = getShotIndexAt(ct);
    const shot = SHOTS[index];
    const p = Math.min(1, Math.max(0, (ct - shot.start) / Math.max(1e-3, shot.end - shot.start)));
    const e = ease(p);
    let fov = 40;

    if (shot.kind === 'world') {
      sampleKeys(shot.keys, e, (k) => k.pos, outPos);
      sampleKeys(shot.keys, e, (k) => k.target, outTarget);
      fov = sampleScalarKeys(shot.keys, e, (k) => k.fov);
    } else if (shot.kind === 'pelican') {
      // `anchor: 'rest'` frames the spot where the bird brakes to a stop (deterministic for any t).
      if (shot.anchor === 'rest') ctx.getPelicanRestPose(_pel, _fwd);
      else ctx.getPelicanPose(_pel, _fwd);
      _right.set(-_fwd.z, 0, _fwd.x); // right-hand side of the direction of travel
      sampleKeys(shot.keys, e, (k) => k.cam, _a);
      sampleKeys(shot.keys, e, (k) => k.aim, _b);
      riderFrameToWorld(_a.toArray(), outPos);
      riderFrameToWorld(_b.toArray(), outTarget);
      fov = sampleScalarKeys(shot.keys, e, (k) => k.fov);
    } else if (shot.kind === 'backdrop') {
      ctx.getPelicanPose(_pel, _fwd);
      _right.set(-_fwd.z, 0, _fwd.x);
      const lm = _b.fromArray(shot.landmark);
      // Direction from the landmark through the bird (horizontal), camera beyond the bird.
      _a.set(_pel.x - lm.x, 0, _pel.z - lm.z).normalize();
      const side = _side.set(-_a.z, 0, _a.x);
      outPos.copy(_pel)
        .addScaledVector(_a, range(shot.dist, e))
        .addScaledVector(side, range(shot.side, e));
      outPos.y = _pel.y + range(shot.height, e);
      // Aim at the bird's head, leaning slightly toward the landmark so both read.
      outTarget.set(_pel.x, _pel.y + 1.35, _pel.z).lerp(lm, shot.aimBlend ?? 0.04);
      fov = range(shot.fov, e);
    }

    if (shot.track?.l0 && ctx.getL0Position(_l0)) {
      _l0.y = Math.max(_l0.y + 0.7, 9.6);
      outTarget.lerp(_l0, shot.track.l0);
    }

    return { fov, shotIndex: index, shot };
  }

  return { evaluate, shots: SHOTS, duration: FILM_DURATION };
}

// Fade from black at the head of the film and to black at the tail.
export function filmFade(t, fadeOutStart, duration) {
  const fadeIn = 1.0 - smoothstep01(t / FADE_IN_SECONDS);
  const fadeOut = t <= fadeOutStart ? 0 : smoothstep01((t - fadeOutStart) / (duration - fadeOutStart));
  return Math.max(fadeIn, fadeOut);
}
