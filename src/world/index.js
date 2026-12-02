import { NO_REFLECT_LAYER, QUALITY_PRESETS, RENDERER_CONFIG, WORLD_LAYOUT } from '../config.js';
import { createLightingRig } from './lighting.js';
import { createEnvironment, getGroundHeight } from './environment.js';
import { createWaterReflection } from './waterReflection.js';
import { createPostProcessing } from './postprocessing.js';
import { createFloatingLanterns } from './lanterns.js';
import { createLagoonBirds, createBlueHourFireflies } from './wildlife.js';
import { WATER_Y } from '../config.js';

export { getGroundHeight };

/**
 * Unified entry point for The Continuum Lagoon world architecture.
 * Configures WebGLRenderer for Path A linear HDR + ACESFilmic single-pass tone mapping,
 * builds the terrestrial HDR PMREM lighting rig with texel-snapped directional shadows,
 * sculpted archipelago environment, half-resolution linear-HDR planar water reflections,
 * and EffectComposer finishing pipeline (with 4-subframe 180° shutter motion blur & fade-to-black).
 */
export function createWorld(renderer, scene, camera, options = {}) {
  const qualityKey = options.quality || 'high';
  const quality = QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.high;

  // Enforce locked Path A WebGLRenderer baseline settings
  renderer.toneMapping = RENDERER_CONFIG.toneMapping;
  renderer.toneMappingExposure = RENDERER_CONFIG.toneMappingExposure;
  renderer.outputColorSpace = RENDERER_CONFIG.outputColorSpace;
  renderer.shadowMap.enabled = RENDERER_CONFIG.shadowMapEnabled;
  renderer.shadowMap.type = RENDERER_CONFIG.shadowMapType;

  // Main camera sees both Layer 0 (reflected architecture/terrain/sky) & Layer 1 (reeds/mist/particles)
  if (camera && camera.layers) {
    camera.layers.enable(NO_REFLECT_LAYER);
  }

  // 1. Unified atmospheric lighting rig (Sky Dome + Terrestrial HDR PMREM + Texel-Snapped Sun + Hemi + FogExp2)
  const lighting = createLightingRig(renderer, scene, {
    shadowMapSize: options.shadowMapSize ?? quality.shadowMapSize,
    initialMood: WORLD_LAYOUT.defaultMood
  });

  // 2. Sculpted grounded archipelago, vertical seawalls, smooth causeway, viaduct, organic foliage, mountains, water & mist
  const environment = createEnvironment(scene, {
    terrainSegments: options.terrainSegments ?? quality.terrainSegments,
    waterSegments: options.waterSegments ?? quality.waterSegments,
    mistCount: options.mistCount ?? quality.mistCount,
    treeScale: options.treeScale ?? quality.treeScale,
    initialMood: WORLD_LAYOUT.defaultMood
  });

  // Connect water, mist & organic foliage translucency shaders to unified lighting state
  lighting.linkWaterUniforms(environment.waterUniforms);
  lighting.linkMistUniforms(environment.mistUniforms);
  lighting.linkSunUniforms(environment.foliageUniforms);

  // 2b. Tōrō nagashi: paper lanterns set afloat for the film's blue-hour finale
  const lanterns = createFloatingLanterns({ waterY: WATER_Y, getGroundHeight });
  scene.add(lanterns.group);

  // 2c. Living world: soaring lagoon bird flock (Layer 0) & blue-hour fireflies (Layer 1)
  const birds = createLagoonBirds({ count: 16, waterY: WATER_Y });
  scene.add(birds.mesh);
  const fireflies = createBlueHourFireflies({ count: 112, getGroundHeight });
  scene.add(fireflies.points);

  // 3. Half-resolution (0.5x) linear-HDR planar reflection manager for the mirror lagoon
  const waterReflection = createWaterReflection(
    renderer,
    environment.waterMesh,
    environment.waterUniforms,
    {
      width: options.width,
      height: options.height
    }
  );

  // 4. Linear HDR HalfFloat EffectComposer (PlanarReflectionPass -> RenderPass -> UnrealBloomPass -> OutputPass -> PostGradeShader)
  const post = createPostProcessing(renderer, scene, camera, {
    width: options.width,
    height: options.height,
    msaaSamples: options.msaaSamples ?? quality.msaaSamples,
    waterReflection
  });
  lighting.setBloomCallback((strength) => post.setBloomStrength(strength));

  function renderReflection(activeCamera = camera) {
    waterReflection.render(renderer, scene, activeCamera);
  }

  function update(t, dt = 0.016) {
    lighting.update(t, dt);
    environment.update(t, dt);
    const ls = lighting.getSharedLightingState();
    lanterns.update(t, ls.twilightFactor);
    birds.update(t, ls);
    fireflies.update(t, ls.twilightFactor, renderer.getPixelRatio ? renderer.getPixelRatio() : 1.0);
    post.update(t);
  }

  function resize(w, h) {
    if (camera && camera.isPerspectiveCamera && h > 0) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    renderer.setSize(w, h, false);
    post.resize(w, h);
  }

  function dispose() {
    post.dispose();
    waterReflection.dispose();
    environment.dispose();
    lanterns.dispose();
    birds.dispose();
    fireflies.dispose();
    lighting.dispose();
  }

  return {
    layout: WORLD_LAYOUT,
    get envMap() {
      return lighting.envMap;
    },
    sunLight: lighting.sunLight,
    hemiLight: lighting.hemiLight,
    skyUniforms: lighting.skyUniforms,
    waterUniforms: environment.waterUniforms,
    waterReflection,
    composer: post.composer,
    post,
    lighting,
    environment,
    getGroundHeight,
    applyMood: lighting.applyMood,
    getSharedLightingState: lighting.getSharedLightingState,
    renderReflection,
    setFade: post.setFade,
    renderMotionBlurFrame: post.renderMotionBlurFrame,
    update,
    resize,
    dispose
  };
}
