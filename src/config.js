import * as THREE from 'three';
import worldLayout from '../world_layout.json' with { type: 'json' };

export const WORLD_LAYOUT = worldLayout;
export const WATER_Y = worldLayout.waterLevel ?? 0.0;
export const VIADUCT_SPEC = Object.freeze(worldLayout.viaductSpec || {});

// Layer 0 = sky, mountains, terrain, seawalls, viaduct & hero architecture (reflected in mirror lagoon).
// Layer 1 = shoreline grass/reeds, low mist sprites & fine non-hero particles (main camera only).
export const NO_REFLECT_LAYER = 1;

export const REFLECTION_CONFIG = Object.freeze({
  resolutionScale: 0.5,
  clipBias: 0.04
});

export const HERO_MAP = Object.freeze(
  Object.fromEntries(worldLayout.heroes.map((hero) => [hero.id, hero]))
);

export const MOOD_PRESETS = Object.freeze({
  default: worldLayout.defaultMood,
  ...Object.fromEntries(
    worldLayout.heroes.map((hero) => [hero.id, hero.moodPreset])
  )
});

export function getMoodPreset(id = 'default') {
  return MOOD_PRESETS[id] || MOOD_PRESETS.default;
}

export const RENDERER_CONFIG = Object.freeze({
  path: 'PathA_WebGL',
  antialias: true,
  powerPreference: 'high-performance',
  toneMapping: THREE.ACESFilmicToneMapping,
  toneMappingExposure: worldLayout.defaultMood.exposure ?? 1.08,
  outputColorSpace: THREE.SRGBColorSpace,
  shadowMapEnabled: true,
  shadowMapType: THREE.PCFShadowMap, // PCFSoftShadowMap was removed in three r0.187 (it mismatches sampler types)
  shadowMapSize: 2048,
  shadowFrustumHalfSize: 155,
  shadowNear: 12,
  shadowFar: 440,
  shadowBias: -0.00035,
  shadowNormalBias: 0.06,
  maxPixelRatio: 2
});

export const POST_CONFIG = Object.freeze({
  msaaSamples: 4,
  bloom: {
    threshold: 1.45,
    strength: worldLayout.defaultMood.bloomStrength ?? 0.25,
    radius: 0.55
  },
  grade: {
    grainStrength: 0.024,
    vignetteStrength: 0.26,
    vignetteSoftness: 0.64,
    contrast: 1.035,
    saturation: 1.03,
    shadowLift: -0.005
  }
});

export const QUALITY_PRESETS = Object.freeze({
  high: {
    terrainSegments: 220,
    waterSegments: 160,
    shadowMapSize: 2048,
    msaaSamples: 4,
    mistCount: 36,
    treeScale: 1.0
  },
  medium: {
    terrainSegments: 160,
    waterSegments: 112,
    shadowMapSize: 1024,
    msaaSamples: 2,
    mistCount: 22,
    treeScale: 0.75
  },
  cinema4k: {
    terrainSegments: 240,
    waterSegments: 180,
    shadowMapSize: 4096,
    msaaSamples: 4,
    mistCount: 44,
    treeScale: 1.0
  }
});

export const CAMERA_DEFAULTS = Object.freeze({
  fov: worldLayout.establishingCamera.fov ?? 46,
  near: 0.25,
  far: 1400.0
});
