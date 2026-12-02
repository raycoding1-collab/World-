import * as THREE from 'three';
import { REFLECTION_CONFIG, WATER_Y } from '../config.js';

const _camPos = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _worldPlane = new THREE.Plane();
const _viewPlane = new THREE.Plane();
const _clipPlane = new THREE.Vector4();
const _q = new THREE.Vector4();

/**
 * Configures `reflCamera` as the exact right-handed planar mirror of `mainCamera` across
 * horizontal plane `y = waterY`, writes the exact `reflectViewProj` matrix (projection * view)
 * for direct world-to-reflection-UV projection, and applies Eric Lengyel's exact oblique
 * near-plane clipping matrix to discard everything below `y = waterY - clipBias`.
 *
 * Returns `true` if `mainCamera` is above the water plane and reflection should be rendered.
 */
export function updatePlanarReflectionCamera(
  mainCamera,
  reflCamera,
  outViewProj,
  waterY = WATER_Y,
  clipBias = REFLECTION_CONFIG.clipBias
) {
  mainCamera.updateMatrixWorld(true);
  _camPos.setFromMatrixPosition(mainCamera.matrixWorld);

  // Skip planar reflection if camera dips to or below the water plane
  if (_camPos.y <= waterY + 0.12) {
    return false;
  }

  // Extract main camera world forward and up vectors
  _camForward.set(0, 0, -1).transformDirection(mainCamera.matrixWorld);
  _camUp.set(0, 1, 0).transformDirection(mainCamera.matrixWorld);

  // Mirror camera position across y = waterY
  reflCamera.position.set(_camPos.x, 2.0 * waterY - _camPos.y, _camPos.z);

  // Mirror look-at target across y = waterY
  _lookTarget.set(
    _camPos.x + _camForward.x,
    2.0 * waterY - (_camPos.y + _camForward.y),
    _camPos.z + _camForward.z
  );

  // Keep right-handed camera orientation (preserves standard CCW front-face culling)
  // For standard level up (0, 1, 0), (-Ux, Uy, -Uz) === (0, 1, 0).
  reflCamera.up.set(-_camUp.x, _camUp.y, -_camUp.z).normalize();
  if (reflCamera.up.lengthSq() < 0.01) {
    reflCamera.up.set(0, 1, 0);
  }

  reflCamera.fov = mainCamera.fov;
  reflCamera.aspect = mainCamera.aspect;
  reflCamera.near = mainCamera.near;
  reflCamera.far = mainCamera.far;
  reflCamera.zoom = mainCamera.zoom;
  reflCamera.lookAt(_lookTarget);
  reflCamera.updateMatrixWorld(true);
  reflCamera.updateProjectionMatrix();

  // Store exact view-projection BEFORE oblique clipping (x, y, w rows are invariant, z is standard)
  if (outViewProj) {
    outViewProj.multiplyMatrices(reflCamera.projectionMatrix, reflCamera.matrixWorldInverse);
  }

  // Apply exact Lengyel oblique near-plane clipping for plane y >= waterY - clipBias
  // World plane: n·p + d >= 0 with n = (0, 1, 0), d = -(waterY - clipBias)
  _worldPlane.set(new THREE.Vector3(0, 1, 0), -(waterY - clipBias));
  _viewPlane.copy(_worldPlane).applyMatrix4(reflCamera.matrixWorldInverse);

  _clipPlane.set(
    _viewPlane.normal.x,
    _viewPlane.normal.y,
    _viewPlane.normal.z,
    _viewPlane.constant
  );

  const proj = reflCamera.projectionMatrix;
  const e = proj.elements;

  // Clip-space corner opposite the clipping plane
  _q.x = (Math.sign(_clipPlane.x) + e[8]) / e[0];
  _q.y = (Math.sign(_clipPlane.y) + e[9]) / e[5];
  _q.z = -1.0;
  _q.w = (1.0 + e[10]) / e[14];

  const denom = _clipPlane.dot(_q);
  if (Math.abs(denom) > 1e-6) {
    const scale = 2.0 / denom;
    e[2] = _clipPlane.x * scale;
    e[6] = _clipPlane.y * scale;
    e[10] = _clipPlane.z * scale + 1.0;
    e[14] = _clipPlane.w * scale;
  }

  return true;
}

/**
 * Half-resolution (0.5x) linear-HDR planar reflection manager for the mirror lagoon.
 * - Uses HalfFloatType + NoToneMapping so reflections stay strictly linear scene-referred (zero double tone-mapping).
 * - Reflection camera enables ONLY Layer 0 so NO_REFLECT_LAYER (Layer 1) grass, reeds, mist & fine particles are skipped.
 */
export function createWaterReflection(renderer, waterMesh, waterUniforms, options = {}) {
  const {
    waterY = WATER_Y,
    resolutionScale = REFLECTION_CONFIG.resolutionScale,
    clipBias = REFLECTION_CONFIG.clipBias,
    width = typeof window !== 'undefined' ? window.innerWidth : 1280,
    height = typeof window !== 'undefined' ? window.innerHeight : 720
  } = options;

  const pixelRatio = renderer && renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
  const rtW = Math.max(64, Math.floor(width * pixelRatio * resolutionScale));
  const rtH = Math.max(64, Math.floor(height * pixelRatio * resolutionScale));

  const renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: true,
    stencilBuffer: false
  });
  renderTarget.texture.name = 'LagoonPlanarReflectionHDR';

  const reflectionCamera = new THREE.PerspectiveCamera();
  // Strictly Layer 0 ONLY: sky dome, mountains, terrain/seawalls, viaduct, and hero architecture
  reflectionCamera.layers.set(0);

  const reflectViewProj = new THREE.Matrix4();

  // Bind texture and matrix into water shader immediately
  if (waterUniforms) {
    if (waterUniforms.uReflectionMap) {
      waterUniforms.uReflectionMap.value = renderTarget.texture;
    }
    if (waterUniforms.uReflectViewProj) {
      waterUniforms.uReflectViewProj.value.copy(reflectViewProj);
    }
    if (waterUniforms.uHasReflection) {
      waterUniforms.uHasReflection.value = 0.0;
    }
  }

  function render(activeRenderer, scene, mainCamera) {
    if (!activeRenderer || !scene || !mainCamera) return;

    const valid = updatePlanarReflectionCamera(
      mainCamera,
      reflectionCamera,
      reflectViewProj,
      waterY,
      clipBias
    );

    if (!valid) {
      if (waterUniforms && waterUniforms.uHasReflection) {
        waterUniforms.uHasReflection.value = 0.0;
      }
      return;
    }

    if (waterUniforms && waterUniforms.uReflectViewProj) {
      waterUniforms.uReflectViewProj.value.copy(reflectViewProj);
    }

    const prevRT = activeRenderer.getRenderTarget();
    const prevTM = activeRenderer.toneMapping;
    const prevXr = activeRenderer.xr ? activeRenderer.xr.enabled : false;
    const prevShadowAuto = activeRenderer.shadowMap ? activeRenderer.shadowMap.autoUpdate : true;
    const prevWaterVis = waterMesh ? waterMesh.visible : true;

    if (waterMesh) waterMesh.visible = false;
    if (activeRenderer.xr) activeRenderer.xr.enabled = false;
    if (activeRenderer.shadowMap) activeRenderer.shadowMap.autoUpdate = false;
    activeRenderer.toneMapping = THREE.NoToneMapping;

    activeRenderer.setRenderTarget(renderTarget);
    activeRenderer.clear();
    activeRenderer.render(scene, reflectionCamera);

    // Restore exact previous renderer state immediately
    activeRenderer.toneMapping = prevTM;
    if (activeRenderer.shadowMap) activeRenderer.shadowMap.autoUpdate = prevShadowAuto;
    if (activeRenderer.xr) activeRenderer.xr.enabled = prevXr;
    activeRenderer.setRenderTarget(prevRT);
    if (waterMesh) waterMesh.visible = prevWaterVis;

    if (waterUniforms) {
      if (waterUniforms.uReflectionMap) {
        waterUniforms.uReflectionMap.value = renderTarget.texture;
      }
      if (waterUniforms.uHasReflection) {
        waterUniforms.uHasReflection.value = 1.0;
      }
    }
  }

  function resize(w, h) {
    const pr = renderer && renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
    const nextW = Math.max(64, Math.floor(w * pr * resolutionScale));
    const nextH = Math.max(64, Math.floor(h * pr * resolutionScale));
    if (renderTarget.width !== nextW || renderTarget.height !== nextH) {
      renderTarget.setSize(nextW, nextH);
    }
  }

  function dispose() {
    renderTarget.dispose();
  }

  return {
    renderTarget,
    reflectionCamera,
    reflectViewProj,
    render,
    resize,
    dispose
  };
}
