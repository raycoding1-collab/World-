// Synchronous procedural PBR texture generator for Pelican, Cruiser Bicycle & Basket.
// Generates only the 7 texture sets actually consumed by bicycle.js, basket.js, and pelican.js
// with zero Web Worker or IndexedDB dependencies so Vite bundling & headless execution are rock-solid.
import { dataTex } from './util.js';
import { JOBS } from './texcore.js';

const HERO_TEXTURE_KEYS = ['wicker', 'baguette', 'plumage', 'feather', 'tyre', 'leather', 'flake'];

function toTextures(raw) {
  if (!raw.alb) return dataTex(raw.nrm, raw.w, raw.h);
  return {
    map: dataTex(raw.alb, raw.w, raw.h, { srgb: raw.srgb }),
    normalMap: dataTex(raw.nrm, raw.w, raw.h),
    roughnessMap: dataTex(raw.rgh, raw.w, raw.h)
  };
}

export function makeHeroTextures() {
  const T = {};
  for (const key of HERO_TEXTURE_KEYS) {
    if (JOBS[key]) {
      T[key] = toTextures(JOBS[key]());
    }
  }
  return T;
}
