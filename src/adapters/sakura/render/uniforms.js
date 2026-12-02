import * as THREE from 'three';

export const shared = {
  uTime: { value: 0 },

  uSunDir: { value: new THREE.Vector3(-0.6, 0.3, -0.7).normalize() },
  uSunColor: { value: new THREE.Color('#ffba92') },
  uSkyZenith: { value: new THREE.Color('#1f2448') },
  uSkyHorizon: { value: new THREE.Color('#de8f94') },
  uSkyAway: { value: new THREE.Color('#5c638c') },
  uGroundBounce: { value: new THREE.Color('#282024') },
  uFogColor: { value: new THREE.Color('#c29394') },
  uFogSunColor: { value: new THREE.Color('#ffad8c') },
  uFogParams: { value: new THREE.Vector2(0.0024, 0.015) },

  uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
  uWindStrength: { value: 0.9 },
  uGust: { value: 0.25 },

  uLightPos: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -100, 0, 0.001)) },
  uLightColor: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },

  uCanopy: { value: null },
  uCanopyMin: { value: new THREE.Vector3(-12, -1, -12) },
  uCanopyInvSize: { value: new THREE.Vector3(1 / 24, 1 / 14, 1 / 24) }
};

export function pickShared(...names) {
  const out = {};
  for (const n of names) out[n] = shared[n];
  return out;
}

export const ALL_LIGHTING = [
  'uTime', 'uSunDir', 'uSunColor', 'uSkyZenith', 'uSkyHorizon', 'uSkyAway', 'uGroundBounce',
  'uFogColor', 'uFogSunColor', 'uFogParams', 'uWindDir', 'uWindStrength', 'uGust',
  'uCanopy', 'uCanopyMin', 'uCanopyInvSize',
  'uLightPos', 'uLightColor'
];

export function lightingUniforms(extra = {}) {
  return { ...pickShared(...ALL_LIGHTING), ...extra };
}
