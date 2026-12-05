import * as THREE from 'three';
import REELS_CUT from './reels_cut.json';

// 9:16 Reels cut (`?cut=reels`): a sequence of portrait shots, each with its own camera move,
// cut on whole seconds (frame boundaries at 24 fps, so 180-degree shutter sub-frames never
// straddle a cut). Reel time r maps to world time `shot.world + (r - shot.start)`; everything
// except the camera and the fade runs on world time, so the world is exactly the film's world.
//
// Shot camera keys are spaced evenly over the shot and joined with a centripetal Catmull-Rom
// spline at constant parameter speed (the camera is already moving on the first frame).
// frame: "world"   keys are world coordinates
//        "pelican" keys are (forward, left, up) offsets from the live Pelican pose
//        "film"    position follows the verified one-take film path at the same world time,
//                  target leans toward the live L0 nose by `trackL0`

export { REELS_CUT };

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(x) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function curveOf(points) {
  const v = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  if (v.length === 1) v.push(v[0].clone());
  return new THREE.CatmullRomCurve3(v, false, 'centripetal', 0.5);
}

export function isReelsCut() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('cut') === 'reels';
}

export function createReels({ film, getPelicanPose, getL0Position } = {}) {
  const cut = REELS_CUT;
  const shots = cut.shots.map((s) => ({
    ...s,
    frame: s.frame || 'world',
    pos: s.keys[0].pos ? curveOf(s.keys.map((k) => k.pos)) : null,
    target: s.keys[0].target ? curveOf(s.keys.map((k) => k.target)) : null,
    fovs: s.keys.map((k) => k.fov)
  }));

  const _p = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const _l = new THREE.Vector3();
  const _o = new THREE.Vector3();
  const _a = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  function shotAt(r) {
    const ct = clamp(r, 0, cut.duration);
    for (const s of shots) if (ct < s.end) return s;
    return shots[shots.length - 1];
  }

  function local(r, s) {
    return clamp((clamp(r, 0, cut.duration) - s.start) / (s.end - s.start), 0, 1);
  }

  function worldTime(r) {
    const s = shotAt(r);
    return s.world + (clamp(r, 0, cut.duration) - s.start);
  }

  function fade(r) {
    const ct = clamp(r, 0, cut.duration);
    const fin = ct < cut.fadeIn ? 1 - smoothstep01(ct / cut.fadeIn) : 0;
    const fout = smoothstep01((ct - (cut.duration - cut.fadeOut)) / cut.fadeOut);
    return Math.max(fin, fout);
  }

  function offset(local3, out) {
    // (forward, left, up) in the Pelican frame -> world offset
    return out
      .copy(_f)
      .multiplyScalar(local3.x)
      .addScaledVector(_l, local3.y)
      .addScaledVector(_up, local3.z);
  }

  function evaluate(r, outPos, outTarget, { includeLiveTracking = true } = {}) {
    const s = shotAt(r);
    const u = local(r, s);
    const w = worldTime(r);
    const n = s.fovs.length;
    const fp = u * (n - 1);
    const i = Math.min(Math.floor(fp), Math.max(0, n - 2));
    const fov = n > 1 ? s.fovs[i] + (s.fovs[i + 1] - s.fovs[i]) * (fp - i) : s.fovs[0];

    if (s.frame === 'pelican' && typeof getPelicanPose === 'function') {
      getPelicanPose(_p, _f);
      _f.y = 0;
      if (_f.lengthSq() < 1e-8) _f.set(1, 0, 0);
      _f.normalize();
      _l.crossVectors(_up, _f).normalize();
      outPos.copy(_p).add(offset(s.pos.getPoint(u, _o), _a));
      outTarget.copy(_p).add(offset(s.target.getPoint(u, _o), _a));
    } else if (s.frame === 'film' && film) {
      film.evaluate(w, outPos, outTarget, { includeLiveTracking });
      if (s.target) s.target.getPoint(u, outTarget);
      if (s.trackL0 && includeLiveTracking && typeof getL0Position === 'function' && getL0Position(_a)) {
        // lead nose sits ~8 m ahead of the reported position along the eastbound guideway
        _a.x += 0.887 * 8.0;
        _a.z += 0.462 * 8.0;
        _a.y = Math.max(_a.y + 1.2, 9.8);
        outTarget.lerp(_a, s.trackL0);
      }
    } else {
      s.pos.getPoint(u, outPos);
      s.target.getPoint(u, outTarget);
    }
    return { fov, worldTime: w, shot: s };
  }

  return { cut, shots, duration: cut.duration, worldTime, fade, evaluate, shotAt };
}
