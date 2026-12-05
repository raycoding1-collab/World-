import * as THREE from 'three';
import { MOOD_PRESETS, RENDERER_CONFIG, getMoodPreset } from '../config.js';
import { createSkyDome } from '../shaders/skyShader.js';

function sunAnglesToDir(elevationDeg, azimuthDeg, target = new THREE.Vector3()) {
  const elev = THREE.MathUtils.degToRad(elevationDeg);
  const azim = THREE.MathUtils.degToRad(azimuthDeg);
  const cosE = Math.cos(elev);
  target.set(
    cosE * Math.sin(azim),
    Math.sin(elev),
    cosE * Math.cos(azim)
  ).normalize();
  return target;
}

function normalizeMood(moodOrId) {
  const raw = typeof moodOrId === 'string' ? getMoodPreset(moodOrId) : (moodOrId || MOOD_PRESETS.default);
  const base = MOOD_PRESETS.default;
  return {
    name: raw.name || base.name,
    sunElevationDeg: raw.sunElevationDeg ?? base.sunElevationDeg,
    sunAzimuthDeg: raw.sunAzimuthDeg ?? base.sunAzimuthDeg,
    sunColor: new THREE.Color(raw.sunColor || base.sunColor),
    sunIntensity: raw.sunIntensity ?? base.sunIntensity,
    hemiSkyColor: new THREE.Color(raw.hemiSkyColor || base.hemiSkyColor),
    hemiGroundColor: new THREE.Color(raw.hemiGroundColor || base.hemiGroundColor),
    hemiIntensity: raw.hemiIntensity ?? base.hemiIntensity,
    fogColor: new THREE.Color(raw.fogColor || base.fogColor),
    fogDensity: raw.fogDensity ?? base.fogDensity,
    skyZenith: new THREE.Color(raw.skyZenith || base.skyZenith),
    skyHorizon: new THREE.Color(raw.skyHorizon || base.skyHorizon),
    skyGlowColor: new THREE.Color(raw.skyGlowColor || base.skyGlowColor),
    exposure: raw.exposure ?? base.exposure,
    bloomStrength: raw.bloomStrength ?? base.bloomStrength
  };
}

function lerpAngleDeg(a, b, t) {
  let diff = ((b - a + 540) % 360) - 180;
  return a + diff * t;
}

export function createLightingRig(renderer, scene, options = {}) {
  const {
    shadowMapSize = RENDERER_CONFIG.shadowMapSize,
    initialMood = MOOD_PRESETS.default
  } = options;

  const current = normalizeMood(initialMood);
  let target = normalizeMood(initialMood);
  let lerpSpeed = 2.4;

  // 1. Atmospheric Sky Dome (Layer 0: visible in main view & reflected in mirror lagoon)
  const sky = createSkyDome(initialMood);
  scene.add(sky.mesh);

  // Dedicated clean sky scene for procedural HDR PMREM generation (bright upper sky + warm earth bounce)
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const pmremSky = createSkyDome(initialMood);
  pmremSky.mesh.scale.setScalar(0.15);
  const pmremScene = new THREE.Scene();
  pmremScene.add(pmremSky.mesh);

  let pmremRT = null;
  let envMap = null;
  let pmremDirty = true;
  let lastPmremBakeTime = -1e9;
  let lastBakedKey = '';

  function computeTwilightFactor() {
    return THREE.MathUtils.clamp(
      1.0 - (current.sunElevationDeg - 8.0) / 16.0,
      0.0,
      1.0
    );
  }

  function quantizedSkyKey() {
    // Deterministic quantized sky bucket (~0.35° sun step, ~1.5% color step) so
    // any random seek to time `t` yields bit-identical PMREM lighting while avoiding
    // redundant cubemap bakes across 4-subframe motion blur and doctrine scans.
    const q = (v, step) => Math.round(v / step);
    const z = sky.uniforms.uZenithColor.value;
    const h = sky.uniforms.uHorizonColor.value;
    const g = sky.uniforms.uGlowColor.value;
    return [
      q(current.sunElevationDeg, 0.35),
      q(current.sunAzimuthDeg, 0.7),
      q(sky.uniforms.uSunIntensity.value, 0.12),
      q(z.r, 0.018), q(z.g, 0.018), q(z.b, 0.018),
      q(h.r, 0.018), q(h.g, 0.018), q(h.b, 0.018),
      q(g.r, 0.02), q(g.g, 0.02), q(g.b, 0.02),
      q(sky.uniforms.uCloudScale.value, 0.5)
    ].join('|');
  }

  function rebuildEnvMap(force = false) {
    const twilightFactor = computeTwilightFactor();
    // Physically rich terrestrial IBL intensity (0.96 - 1.12 across sunlit & golden-hour moods)
    scene.environmentIntensity = THREE.MathUtils.lerp(1.12, 0.96, twilightFactor);

    const key = quantizedSkyKey();
    if (!force && pmremRT && key === lastBakedKey) {
      pmremDirty = false;
      return;
    }
    lastBakedKey = key;

    pmremSky.uniforms.uSunDir.value.copy(sky.uniforms.uSunDir.value);
    pmremSky.uniforms.uZenithColor.value.copy(sky.uniforms.uZenithColor.value);
    pmremSky.uniforms.uHorizonColor.value.copy(sky.uniforms.uHorizonColor.value);
    pmremSky.uniforms.uGlowColor.value.copy(sky.uniforms.uGlowColor.value);
    pmremSky.uniforms.uFogColor.value.copy(sky.uniforms.uFogColor.value);
    pmremSky.uniforms.uSunIntensity.value = sky.uniforms.uSunIntensity.value;
    pmremSky.uniforms.uCloudOpacity.value = 0.48;
    pmremSky.uniforms.uCloudScale.value = sky.uniforms.uCloudScale.value;

    const nextRT = pmremGenerator.fromScene(pmremScene, 0.035);
    if (pmremRT) pmremRT.dispose();
    pmremRT = nextRT;
    envMap = pmremRT.texture;
    scene.environment = envMap;
    pmremDirty = false;
  }

  // 2. Primary Directional Sun Key Light with texel-snapped PCF shadow frustum
  const MIN_LIGHT_ELEVATION_DEG = 3.5;
  const sunDir = sunAnglesToDir(Math.max(current.sunElevationDeg, MIN_LIGHT_ELEVATION_DEG), current.sunAzimuthDeg);
  const trueSunDir = sunAnglesToDir(current.sunElevationDeg, current.sunAzimuthDeg);
  const sunLight = new THREE.DirectionalLight(current.sunColor, current.sunIntensity);
  sunLight.name = 'ContinuumSunKeyLight';
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  const half = RENDERER_CONFIG.shadowFrustumHalfSize;
  const shadowTexelSize = (2.0 * half) / Math.max(1, shadowMapSize);
  sunLight.shadow.camera.left = -half;
  sunLight.shadow.camera.right = half;
  sunLight.shadow.camera.top = half;
  sunLight.shadow.camera.bottom = -half;
  sunLight.shadow.camera.near = RENDERER_CONFIG.shadowNear;
  sunLight.shadow.camera.far = RENDERER_CONFIG.shadowFar;
  // Resolution-scaled bias + soft PCF radius eliminates stair-step shimmer and grazing acne
  // on brick promenade, stone pavers, Parliament arches, station fascia, and voxel blocks.
  sunLight.shadow.bias = Math.min(RENDERER_CONFIG.shadowBias, -0.00038);
  sunLight.shadow.normalBias = Math.max(RENDERER_CONFIG.shadowNormalBias, shadowTexelSize * 0.58);
  sunLight.shadow.radius = 2.0;

  const baseAnchor = new THREE.Vector3(10, 0, -4);
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _lightRight = new THREE.Vector3();
  const _lightUp = new THREE.Vector3();
  const _snappedAnchor = new THREE.Vector3();

  function snapSunShadowToTexelGrid(dir) {
    // Build orthonormal light-space basis matching DirectionalLight shadow camera
    _lightRight.crossVectors(_worldUp, dir);
    if (_lightRight.lengthSq() < 1e-6) {
      _lightRight.set(1, 0, 0);
    } else {
      _lightRight.normalize();
    }
    _lightUp.crossVectors(dir, _lightRight).normalize();

    const u = baseAnchor.dot(_lightRight);
    const v = baseAnchor.dot(_lightUp);
    const w = baseAnchor.dot(dir);

    // Snap light-space lateral & depth coordinates to exact integer multiples of shadow texel size
    const uSnap = Math.round(u / shadowTexelSize) * shadowTexelSize;
    const vSnap = Math.round(v / shadowTexelSize) * shadowTexelSize;
    const wSnap = Math.round(w / shadowTexelSize) * shadowTexelSize;

    _snappedAnchor
      .set(0, 0, 0)
      .addScaledVector(_lightRight, uSnap)
      .addScaledVector(_lightUp, vSnap)
      .addScaledVector(dir, wSnap);

    sunLight.target.position.copy(_snappedAnchor);
    sunLight.position.copy(_snappedAnchor).addScaledVector(dir, 195);
    sunLight.target.updateMatrixWorld();
    sunLight.updateMatrixWorld();
    sunLight.shadow.camera.updateMatrixWorld();
  }

  scene.add(sunLight);
  scene.add(sunLight.target);

  // 3. Physically Balanced Terrestrial Hemisphere Fill (rich sky + warm earth bounce, zero crushed blacks)
  const hemiLight = new THREE.HemisphereLight(
    current.hemiSkyColor,
    current.hemiGroundColor,
    current.hemiIntensity
  );
  hemiLight.name = 'ContinuumAtmosphereHemi';
  scene.add(hemiLight);

  // 4. Unified Exponential Fog
  const fog = new THREE.FogExp2(current.fogColor.getHex(), current.fogDensity);
  scene.fog = fog;
  scene.background = current.fogColor.clone();

  // Linked subscribers (water uniforms, mist uniforms, foliage translucency uniforms, post bloom)
  const linkedWaterUniforms = [];
  const linkedMistUniforms = [];
  const linkedSunUniforms = [];
  let onBloomChange = null;

  function syncSceneFromCurrent() {
    // The sky, water glints and stars use the true sun position (it may sink below the
    // horizon at blue hour). The key light and shadows use a direction clamped a little above
    // the horizon, so a set sun never lights the world from underneath.
    sunAnglesToDir(current.sunElevationDeg, current.sunAzimuthDeg, trueSunDir);
    sunAnglesToDir(Math.max(current.sunElevationDeg, MIN_LIGHT_ELEVATION_DEG), current.sunAzimuthDeg, sunDir);

    snapSunShadowToTexelGrid(sunDir);
    sunLight.color.copy(current.sunColor);
    sunLight.intensity = current.sunIntensity;

    hemiLight.color.copy(current.hemiSkyColor);
    hemiLight.groundColor.copy(current.hemiGroundColor);
    hemiLight.intensity = current.hemiIntensity;

    fog.color.copy(current.fogColor);
    fog.density = current.fogDensity;
    if (scene.background && scene.background.isColor) {
      scene.background.copy(current.fogColor);
    }

    renderer.toneMappingExposure = current.exposure;

    // Sky uniforms
    sky.uniforms.uSunDir.value.copy(trueSunDir);
    sky.uniforms.uZenithColor.value.copy(current.skyZenith);
    sky.uniforms.uHorizonColor.value.copy(current.skyHorizon);
    sky.uniforms.uGlowColor.value.copy(current.skyGlowColor);
    sky.uniforms.uFogColor.value.copy(current.fogColor);
    sky.uniforms.uSunIntensity.value = current.sunIntensity;

    const twilightFactor = computeTwilightFactor();

    // Physically rich terrestrial IBL intensity (0.96 - 1.12)
    scene.environmentIntensity = THREE.MathUtils.lerp(1.12, 0.96, twilightFactor);

    for (const wu of linkedWaterUniforms) {
      wu.uSunDir.value.copy(trueSunDir);
      wu.uSunColor.value.copy(current.sunColor);
      wu.uSunIntensity.value = current.sunIntensity;
      wu.uZenithColor.value.copy(current.skyZenith);
      wu.uHorizonColor.value.copy(current.skyHorizon);
      wu.uGlowColor.value.copy(current.skyGlowColor);
      wu.uFogColor.value.copy(current.fogColor);
      wu.uFogDensity.value = current.fogDensity;
      wu.uTwilightFactor.value = twilightFactor;
    }

    for (const mu of linkedMistUniforms) {
      mu.uMistColor.value.copy(current.fogColor);
      mu.uSunGlow.value.copy(current.skyGlowColor);
      mu.uOpacity.value = THREE.MathUtils.lerp(0.10, 0.085, twilightFactor);
    }

    for (const su of linkedSunUniforms) {
      if (su.uSunDir) su.uSunDir.value.copy(sunDir);
      if (su.uSunColor) su.uSunColor.value.copy(current.sunColor);
    }

    if (onBloomChange) {
      onBloomChange(current.bloomStrength);
    }
  }

  function applyMood(moodOrId, opts = {}) {
    const { immediate = false, speed = 2.4 } = opts;
    target = normalizeMood(moodOrId);
    lerpSpeed = speed;

    if (immediate) {
      Object.assign(current, {
        name: target.name,
        sunElevationDeg: target.sunElevationDeg,
        sunAzimuthDeg: target.sunAzimuthDeg,
        sunIntensity: target.sunIntensity,
        hemiIntensity: target.hemiIntensity,
        fogDensity: target.fogDensity,
        exposure: target.exposure,
        bloomStrength: target.bloomStrength
      });
      current.sunColor.copy(target.sunColor);
      current.hemiSkyColor.copy(target.hemiSkyColor);
      current.hemiGroundColor.copy(target.hemiGroundColor);
      current.fogColor.copy(target.fogColor);
      current.skyZenith.copy(target.skyZenith);
      current.skyHorizon.copy(target.skyHorizon);
      current.skyGlowColor.copy(target.skyGlowColor);
      syncSceneFromCurrent();
      rebuildEnvMap();
    } else {
      pmremDirty = true;
    }
  }

  function update(t, dt = 0.016) {
    // Strictly deterministic sky clock driven directly by injected `t`
    sky.uniforms.uTime.value = t;
    const step = 1.0 - Math.exp(-Math.max(dt, 0.001) * lerpSpeed);

    const delta =
      Math.abs(current.sunElevationDeg - target.sunElevationDeg) +
      Math.abs(((target.sunAzimuthDeg - current.sunAzimuthDeg + 540) % 360) - 180) * 0.25 +
      Math.abs(current.sunIntensity - target.sunIntensity) +
      Math.abs(current.hemiIntensity - target.hemiIntensity) +
      Math.abs(current.fogDensity - target.fogDensity) * 100 +
      Math.abs(current.exposure - target.exposure) +
      Math.abs(current.skyZenith.r - target.skyZenith.r) +
      Math.abs(current.skyHorizon.r - target.skyHorizon.r);

    if (delta > 0.002) {
      current.name = target.name;
      current.sunElevationDeg = THREE.MathUtils.lerp(current.sunElevationDeg, target.sunElevationDeg, step);
      current.sunAzimuthDeg = lerpAngleDeg(current.sunAzimuthDeg, target.sunAzimuthDeg, step);
      current.sunColor.lerp(target.sunColor, step);
      current.sunIntensity = THREE.MathUtils.lerp(current.sunIntensity, target.sunIntensity, step);
      current.hemiSkyColor.lerp(target.hemiSkyColor, step);
      current.hemiGroundColor.lerp(target.hemiGroundColor, step);
      current.hemiIntensity = THREE.MathUtils.lerp(current.hemiIntensity, target.hemiIntensity, step);
      current.fogColor.lerp(target.fogColor, step);
      current.fogDensity = THREE.MathUtils.lerp(current.fogDensity, target.fogDensity, step);
      current.skyZenith.lerp(target.skyZenith, step);
      current.skyHorizon.lerp(target.skyHorizon, step);
      current.skyGlowColor.lerp(target.skyGlowColor, step);
      current.exposure = THREE.MathUtils.lerp(current.exposure, target.exposure, step);
      current.bloomStrength = THREE.MathUtils.lerp(current.bloomStrength, target.bloomStrength, step);

      syncSceneFromCurrent();
      pmremDirty = true;
    }

    // Deterministic PMREM rebake throttle based on `t` (no performance.now, handles scrubs backwards too!)
    if (pmremDirty && Math.abs(t - lastPmremBakeTime) >= 0.40) {
      rebuildEnvMap();
      lastPmremBakeTime = t;
    }
  }

  function linkWaterUniforms(uniforms) {
    if (uniforms) linkedWaterUniforms.push(uniforms);
    syncSceneFromCurrent();
  }

  function linkMistUniforms(uniforms) {
    if (uniforms) linkedMistUniforms.push(uniforms);
    syncSceneFromCurrent();
  }

  function linkSunUniforms(uniforms) {
    if (uniforms) linkedSunUniforms.push(uniforms);
    syncSceneFromCurrent();
  }

  function setBloomCallback(fn) {
    onBloomChange = fn;
    if (onBloomChange) onBloomChange(current.bloomStrength);
  }

  function getSharedLightingState() {
    const twilightFactor = computeTwilightFactor();
    return {
      moodName: current.name,
      sunDir: sunDir.clone(),
      sunColor: current.sunColor.clone(),
      sunIntensity: current.sunIntensity,
      skyColor: current.hemiSkyColor.clone(),
      groundColor: current.hemiGroundColor.clone(),
      skyZenith: current.skyZenith.clone(),
      skyHorizon: current.skyHorizon.clone(),
      fogColor: current.fogColor.clone(),
      fogDensity: current.fogDensity,
      exposure: current.exposure,
      twilightFactor
    };
  }

  // Initial sync & HDR PMREM bake
  syncSceneFromCurrent();
  rebuildEnvMap();

  return {
    skyMesh: sky.mesh,
    skyUniforms: sky.uniforms,
    sunLight,
    hemiLight,
    fog,
    get envMap() {
      return envMap;
    },
    applyMood,
    update,
    linkWaterUniforms,
    linkMistUniforms,
    linkSunUniforms,
    setBloomCallback,
    getSharedLightingState,
    dispose() {
      if (pmremRT) pmremRT.dispose();
      pmremGenerator.dispose();
      sky.mesh.geometry.dispose();
      sky.material.dispose();
      pmremSky.mesh.geometry.dispose();
      pmremSky.material.dispose();
      scene.remove(sky.mesh, sunLight, sunLight.target, hemiLight);
    }
  };
}
