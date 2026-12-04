import * as THREE from 'three';
import { WORLD_LAYOUT } from '../config.js';

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'bumpMap',
  'alphaMap',
  'lightMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularIntensityMap',
  'specularColorMap',
  'transmissionMap',
  'thicknessMap',
  'displacementMap',
  'gradientMap'
];

const _tmpVec = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();
const _tmpCenter = new THREE.Vector3();

/**
 * Resolve a hero slot record from sharedContext.layout or WORLD_LAYOUT fallback.
 */
export function getHeroSlot(sharedContext, heroId) {
  const layout = sharedContext?.layout || WORLD_LAYOUT;
  const slot = layout?.heroes?.find((h) => h.id === heroId);
  if (!slot) {
    throw new Error(`[adapters] Hero slot "${heroId}" not found in world_layout.json`);
  }
  return slot;
}

/**
 * Safely read unified lighting state from sharedContext with sensible golden-hour fallback.
 */
export function getSafeLightingState(sharedContext) {
  if (sharedContext?.getSharedLightingState) {
    return sharedContext.getSharedLightingState();
  }
  const m = WORLD_LAYOUT.defaultMood;
  const elev = THREE.MathUtils.degToRad(m.sunElevationDeg ?? 17.5);
  const azim = THREE.MathUtils.degToRad(m.sunAzimuthDeg ?? 230.0);
  const cosE = Math.cos(elev);
  return {
    moodName: m.name || 'Continuum Golden Hour',
    sunDir: new THREE.Vector3(cosE * Math.sin(azim), Math.sin(elev), cosE * Math.cos(azim)).normalize(),
    sunColor: new THREE.Color(m.sunColor || '#ffd096'),
    sunIntensity: m.sunIntensity ?? 3.4,
    skyColor: new THREE.Color(m.hemiSkyColor || '#6a8ec2'),
    groundColor: new THREE.Color(m.hemiGroundColor || '#28221e'),
    skyZenith: new THREE.Color(m.skyZenith || '#192b49'),
    skyHorizon: new THREE.Color(m.skyHorizon || '#e4a374'),
    fogColor: new THREE.Color(m.fogColor || '#c9a88e'),
    fogDensity: m.fogDensity ?? 0.0021,
    exposure: m.exposure ?? 1.08,
    twilightFactor: 0.05
  };
}

/**
 * Compute exact Box3 of an Object3D, optionally ignoring meshes marked `userData.excludeFromBounds`.
 */
export function computeGroundedBox(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let hasAny = false;

  root.traverse((obj) => {
    if (!obj.visible) return;
    if (obj.userData?.excludeFromBounds) return;
    if ((obj.isMesh || obj.isInstancedMesh) && obj.geometry) {
      const geo = obj.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (!geo.boundingBox || geo.boundingBox.isEmpty()) return;

      if (obj.isInstancedMesh && obj.count > 0) {
        if (!obj.boundingBox) {
          obj.computeBoundingBox();
        }
        if (obj.boundingBox && !obj.boundingBox.isEmpty()) {
          const instBox = obj.boundingBox.clone().applyMatrix4(obj.matrixWorld);
          box.union(instBox);
          hasAny = true;
        }
      } else {
        const meshBox = geo.boundingBox.clone().applyMatrix4(obj.matrixWorld);
        box.union(meshBox);
        hasAny = true;
      }
    }
  });

  if (!hasAny) {
    box.setFromObject(root);
  }
  return box;
}

/**
 * Normalize scale and ground pivot of `innerGroup`, then place it inside an outer `THREE.Group`
 * positioned at `(slot.position.x, slot.groundY + altitudeOffset, slot.position.z)` with `rotation.y = slot.yaw`.
 *
 * Guarantees `min.y === 0` in the outer group's local space (flush on `slot.groundY`).
 */
export function normalizeAndPlace(innerGroup, slot, options = {}) {
  const {
    scale = null,
    useTargetScale = true,
    centerXZ = true,
    groundYToZero = true,
    minYOverride = null,
    yOffset = 0,
    altitudeOffset = slot.altitudeOffset ?? 0,
    boundsSource = null,
    pivotOffset = null
  } = options;

  const outerGroup = new THREE.Group();
  outerGroup.name = `Hero_${slot.id}`;

  // Attach innerGroup inside a pivot wrapper so innerGroup's own transforms stay clean
  const pivotGroup = new THREE.Group();
  pivotGroup.name = `Pivot_${slot.id}`;
  pivotGroup.add(innerGroup);
  outerGroup.add(pivotGroup);

  // Measure raw unscaled bounds in pivot space
  pivotGroup.position.set(0, 0, 0);
  pivotGroup.scale.setScalar(1);
  pivotGroup.rotation.set(0, 0, 0);
  outerGroup.position.set(0, 0, 0);
  outerGroup.rotation.set(0, 0, 0);
  outerGroup.scale.setScalar(1);
  outerGroup.updateMatrixWorld(true);

  const rawBox = computeGroundedBox(boundsSource || innerGroup);
  rawBox.getSize(_tmpSize);
  rawBox.getCenter(_tmpCenter);

  let appliedScale = 1.0;
  if (typeof scale === 'number' && Number.isFinite(scale) && scale > 0) {
    appliedScale = scale;
  } else if (useTargetScale && typeof slot.targetScale === 'number' && slot.targetScale > 0) {
    appliedScale = slot.targetScale;
  } else if (slot.targetSize) {
    const dominantRaw = Math.max(_tmpSize.x, _tmpSize.y, _tmpSize.z, 1e-4);
    const dominantTarget = Math.max(
      slot.targetSize.width || 0,
      slot.targetSize.height || 0,
      slot.targetSize.depth || 0,
      1e-4
    );
    appliedScale = dominantTarget / dominantRaw;
  }

  // Shift pivot so horizontal center is (0, 0) and bottom is y = 0 before uniform scaling
  const shiftX = centerXZ ? -_tmpCenter.x : (pivotOffset ? pivotOffset[0] : 0);
  const baseMinY = minYOverride !== null ? minYOverride : rawBox.min.y;
  const shiftY = groundYToZero ? -baseMinY : (pivotOffset ? pivotOffset[1] : 0);
  const shiftZ = centerXZ ? -_tmpCenter.z : (pivotOffset ? pivotOffset[2] : 0);

  innerGroup.position.x += shiftX;
  innerGroup.position.y += shiftY;
  innerGroup.position.z += shiftZ;

  pivotGroup.scale.setScalar(appliedScale);
  pivotGroup.position.y = yOffset;

  // Place outerGroup at exact world slot coordinates
  const groundY = slot.groundY ?? slot.position?.y ?? 0;
  outerGroup.position.set(
    slot.position?.x ?? 0,
    groundY + altitudeOffset,
    slot.position?.z ?? 0
  );
  outerGroup.rotation.y = slot.yaw ?? 0;
  outerGroup.updateMatrixWorld(true);

  const worldBounds = computeGroundedBox(boundsSource || innerGroup);
  const localSize = _tmpSize.clone().multiplyScalar(appliedScale);

  return {
    outerGroup,
    pivotGroup,
    scaleApplied: appliedScale,
    rawBounds: rawBox,
    localSize,
    bounds: worldBounds
  };
}

/**
 * Replace zero-length / non-finite vertex normals under `root` with a usable unit normal.
 *
 * Some procedural meshes (thin double-sided fins, collapsed caps) end up with vertices whose
 * accumulated face normals cancel to (0,0,0). The shader's normalize() turns those into NaN,
 * which shades every triangle touching the vertex as NaN. The main pass hides it behind the
 * FireflyClamp, but the half-res planar water reflection (which sees these down-facing faces
 * from below) does not: one NaN texel bilinear-spreads into a crisp black square on the lagoon.
 * Fallback order: average of the non-degenerate faces using the vertex, else the first such
 * face's normal (faces that cancel out), else +Y. Geometry is otherwise untouched.
 * Returns the number of vertex normals repaired.
 */
export function repairDegenerateNormals(root) {
  const seen = new Set();
  let repaired = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const fn = new THREE.Vector3();
  root.traverse((obj) => {
    const g = obj.isMesh ? obj.geometry : null;
    const nrm = g?.attributes?.normal;
    const pos = g?.attributes?.position;
    if (!nrm || !pos || seen.has(g)) return;
    seen.add(g);
    const bad = [];
    for (let i = 0; i < nrm.count; i++) {
      const x = nrm.getX(i), y = nrm.getY(i), z = nrm.getZ(i);
      const len = Math.hypot(x, y, z);
      if (!(len > 1e-8) || !Number.isFinite(len)) bad.push(i);
    }
    if (!bad.length) return;
    const badSet = new Set(bad);
    const sum = new Map();
    const first = new Map();
    const idx = g.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;
    for (let f = 0; f < triCount; f++) {
      const i0 = idx ? idx.getX(f * 3) : f * 3;
      const i1 = idx ? idx.getX(f * 3 + 1) : f * 3 + 1;
      const i2 = idx ? idx.getX(f * 3 + 2) : f * 3 + 2;
      if (!badSet.has(i0) && !badSet.has(i1) && !badSet.has(i2)) continue;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      fn.subVectors(c, b).cross(a.sub(b));
      if (!(fn.lengthSq() > 1e-20)) continue;
      fn.normalize();
      for (const vi of [i0, i1, i2]) {
        if (!badSet.has(vi)) continue;
        if (!sum.has(vi)) { sum.set(vi, fn.clone()); first.set(vi, fn.clone()); } else sum.get(vi).add(fn);
      }
    }
    for (const vi of bad) {
      let n = sum.get(vi);
      if (!n || !(n.lengthSq() > 1e-12)) n = first.get(vi);
      if (!n) n = new THREE.Vector3(0, 1, 0);
      n.normalize();
      nrm.setXYZ(vi, n.x, n.y, n.z);
      repaired++;
    }
    nrm.needsUpdate = true;
  });
  return repaired;
}

/**
 * Harmonize all materials under `root` for the shared Path A HDR + ACESFilmic lighting rig.
 * - Leaves `mat.envMap = null` so PBR materials inherit live `scene.environment` across PMREM rebakes
 * - Sets castShadow / receiveShadow safely (skipping holograms, additive FX, glass, water)
 * - Clamps excessive emissiveIntensity so HDR bloom (threshold 1.45) stays tasteful
 */
export function harmonizeMaterials(root, sharedContext, opts = {}) {
  const {
    maxEmissive = 2.2,
    envMapIntensity = null,
    castShadow = true,
    receiveShadow = true,
    clampAlbedo = false
  } = opts;

  const visitedMats = new Set();

  root.traverse((obj) => {
    if (!obj.isMesh && !obj.isInstancedMesh) return;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    let hasSolidOccluder = false;
    let isAdditiveOrNoDepth = false;

    for (const mat of mats) {
      if (!mat) continue;

      const isAdditive = mat.blending === THREE.AdditiveBlending;
      const isGhostly = (mat.transparent && (mat.opacity ?? 1) < 0.85) || mat.depthWrite === false;
      if (isAdditive || mat.depthWrite === false) {
        isAdditiveOrNoDepth = true;
      }
      if (!isAdditive && !isGhostly) {
        hasSolidOccluder = true;
      }

      if (visitedMats.has(mat)) continue;
      visitedMats.add(mat);

      // Leave mat.envMap = null so PBR materials automatically inherit live scene.environment across PMREM rebakes
      if (
        mat.isMeshStandardMaterial ||
        mat.isMeshPhysicalMaterial ||
        mat.isMeshPhongMaterial ||
        mat.isMeshLambertMaterial
      ) {
        if (typeof envMapIntensity === 'number' && 'envMapIntensity' in mat) {
          mat.envMapIntensity = envMapIntensity;
        } else if ('envMapIntensity' in mat && mat.envMapIntensity > 1.35) {
          mat.envMapIntensity = 1.2;
        }
      }

      // Clamp emissive intensity to avoid HDR bloom blowouts
      if ('emissiveIntensity' in mat && typeof mat.emissiveIntensity === 'number') {
        if (mat.emissiveIntensity > maxEmissive) {
          mat.emissiveIntensity = maxEmissive;
        }
      }

      // Optional mild albedo clamping to prevent clipped white highlights
      if (clampAlbedo && mat.color && mat.color.isColor && !mat.isShaderMaterial) {
        const maxC = Math.max(mat.color.r, mat.color.g, mat.color.b);
        if (maxC > 0.94) {
          mat.color.multiplyScalar(0.94 / maxC);
        }
      }

      // Respect tone mapping on non-explicitly-unmapped materials
      if ('toneMapped' in mat && mat.toneMapped === false && !mat.userData?.keepUntoneMapped) {
        mat.toneMapped = true;
      }
    }

    if (obj.userData?.noShadowCast) {
      obj.castShadow = false;
    } else if (castShadow) {
      obj.castShadow = hasSolidOccluder && !isAdditiveOrNoDepth;
    }

    if (obj.userData?.noShadowReceive) {
      obj.receiveShadow = false;
    } else if (receiveShadow) {
      obj.receiveShadow = !isAdditiveOrNoDepth;
    }
  });
}

/**
 * Create a subtle radial contact-AO shadow disc sitting just above y=0 (zero Z-fighting).
 */
export function createContactShadow(radiusX, radiusZ = radiusX, opacity = 0.34) {
  const size = 128;
  let tex = null;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.08,
      size * 0.5,
      size * 0.5,
      size * 0.5
    );
    grad.addColorStop(0.0, 'rgba(8, 10, 14, 0.95)');
    grad.addColorStop(0.45, 'rgba(8, 10, 14, 0.62)');
    grad.addColorStop(0.78, 'rgba(8, 10, 14, 0.20)');
    grad.addColorStop(1.0, 'rgba(8, 10, 14, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
  } else {
    // Headless Node fallback DataTexture
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (x / (size - 1)) * 2 - 1;
        const ny = (y / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const a = Math.max(0, 1 - r);
        const idx = (y * size + x) * 4;
        data[idx] = 10;
        data[idx + 1] = 12;
        data[idx + 2] = 16;
        data[idx + 3] = Math.round(a * a * 240);
      }
    }
    tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.needsUpdate = true;
  }

  const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ContactAOShadow';
  mesh.position.y = 0.015;
  mesh.renderOrder = 1;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.noShadowCast = true;
  mesh.userData.noShadowReceive = true;
  mesh.userData.excludeFromBounds = true;
  return mesh;
}

/**
 * Thoroughly dispose all geometries, materials, and owned textures under `root`,
 * while NEVER disposing shared environment maps (`sharedEnvMap`).
 */
export function disposeObject3D(root, sharedEnvMap = null) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        materials.add(mat);
        for (const slot of TEXTURE_SLOTS) {
          const tex = mat[slot];
          if (tex && tex.isTexture && tex !== sharedEnvMap) {
            textures.add(tex);
          }
        }
        if (mat.uniforms) {
          for (const key of Object.keys(mat.uniforms)) {
            const val = mat.uniforms[key]?.value;
            if (val && val.isTexture && val !== sharedEnvMap) {
              textures.add(val);
            }
          }
        }
      }
    }
  });

  for (const tex of textures) tex.dispose();
  for (const mat of materials) mat.dispose();
  for (const geo of geometries) geo.dispose();
}
