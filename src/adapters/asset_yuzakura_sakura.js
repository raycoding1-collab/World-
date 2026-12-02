import * as THREE from 'three';
import { WEEPING_CHERRY } from './sakura/tree/species.js';
import { generateSkeleton } from './sakura/tree/skeleton.js';
import { buildBarkMesh } from './sakura/tree/barkMesh.js';
import { createBarkMaterials, createBarkGeometry } from './sakura/tree/barkMaterial.js';
import { placeBlossoms, flowerCardMesh, packFlowers } from './sakura/tree/blossoms.js';
import { createBlossomMaterials, createBlossomGeometry } from './sakura/tree/blossomMaterial.js';
import { buildCanopyGrid } from './sakura/tree/canopyGrid.js';
import { MeshBuilder, mat4Compose } from './sakura/core/geom.js';
import { RNG } from './sakura/core/rng.js';
import {
  buildTreeSupports,
  buildShimenawa,
  buildKasuga,
  buildYukimi,
  buildBridge,
  buildBonbori
} from './sakura/garden/structures.js';
import { MAT, createPropMaterials, propGeometry } from './sakura/garden/propMaterial.js';
import { createKoi } from './sakura/garden/koi.js';
import { FallingPetals } from './sakura/world/petals.js';
import { shared, lightingUniforms } from './sakura/render/uniforms.js';
import { COMMON, ATMOS } from './sakura/render/glsl.js';
import { gustField, gustEnvelope } from './sakura/world/wind.js';
import {
  getHeroSlot,
  getSafeLightingState,
  normalizeAndPlace,
  createContactShadow,
  disposeObject3D
} from './utils.js';

export const HERO_ID = 'yuzakura-sakura';

// Recessed shallow koi pond water surface sits below the stepped mossy wet-basalt rim
const BASIN_WATER_Y = 0.13;

// Organic irregular three-lobed kidney koi pond tucked cleanly beneath the arched vermilion bridge
// BRIDGE = [-1.85, 7.6, -2.15, 11.95] -> waist centered at (-2.0, 9.78)
const BASIN_LOBES = [
  [-4.45, 9.20, 2.55, 1.92, 0.28],
  [-2.00, 9.78, 2.60, 1.42, -0.05],
  [0.42, 10.38, 2.25, 1.72, -0.24]
];

function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function ellipseSDF(x, z, e) {
  const dx = x - e[0];
  const dz = z - e[1];
  const c = Math.cos(e[4]);
  const s = Math.sin(e[4]);
  const u = (dx * c + dz * s) / e[2];
  const v = (-dx * s + dz * c) / e[3];
  return (Math.hypot(u, v) - 1) * Math.min(e[2], e[3]);
}

function koiBasinSDF(x, z) {
  let d = 1e9;
  for (const e of BASIN_LOBES) {
    d = smin(d, ellipseSDF(x, z, e), 1.18);
  }
  return d + Math.sin(x * 1.45 + z * 0.65) * 0.08 + Math.cos(x * 0.9 - z * 1.3) * 0.05;
}

function moundHeight(x, z) {
  const r2 = x * x + z * z;
  return 0.24 * Math.exp(-r2 / 14.0);
}

/**
 * Sample ordered perimeter points of the organic koi basin at contour SDF = offset.
 */
function sampleBasinContour(offset = 0, segments = 76) {
  const cx = -2.0;
  const cz = 9.78;
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let lo = 0.4;
    let hi = 7.8;
    for (let it = 0; it < 20; it++) {
      const mid = 0.5 * (lo + hi);
      if (koiBasinSDF(cx + dx * mid, cz + dz * mid) < offset) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    const r = 0.5 * (lo + hi);
    pts.push([cx + dx * r, cz + dz * r]);
  }
  return pts;
}

/**
 * Build a multi-ring recessed concave dark volcanic-stone pond bed with vertex-colored depth darkening.
 * Center rests cleanly near y = 0.004 while outer shelf rises organically into the wet-basalt rim.
 */
function buildRecessedBasinBedGeometry(segments = 76) {
  const cx = -2.0;
  const cz = 9.78;
  const rimPts = sampleBasinContour(0.08, segments);
  const rings = 7;

  const pos = [];
  const nrm = [];
  const col = [];
  const uv = [];
  const idx = [];

  // Deep dark obsidian-basalt river bed center
  pos.push(cx, 0.004, cz);
  nrm.push(0, 1, 0);
  col.push(0.018, 0.032, 0.036);
  uv.push(0.5, 0.5);

  for (let ri = 1; ri <= rings; ri++) {
    const f = ri / rings;
    // Concave stepped pond profile: deep flat dark center, gently rising dark basalt walls at rim
    const wallRise = Math.pow(f, 3.2) * (BASIN_WATER_Y + 0.025);
    const y = 0.004 + wallRise;
    // Depth darkening: deepest obsidian in middle, dark wet mossy stone near rim
    const cR = THREE.MathUtils.lerp(0.016, 0.052, Math.pow(f, 2.2));
    const cG = THREE.MathUtils.lerp(0.030, 0.068, Math.pow(f, 2.2));
    const cB = THREE.MathUtils.lerp(0.034, 0.062, Math.pow(f, 2.2));

    for (let si = 0; si < segments; si++) {
      const [rx, rz] = rimPts[si];
      const x = THREE.MathUtils.lerp(cx, rx, f);
      const z = THREE.MathUtils.lerp(cz, rz, f);
      const pebbleVar = 0.84 + 0.32 * (0.5 + 0.5 * Math.sin(x * 7.3 + z * 5.9) * Math.cos(x * 4.1 - z * 8.2));
      pos.push(x, y, z);
      const slope = f > 0.7 ? 0.32 * (f - 0.7) : 0.0;
      const dx = cx - rx;
      const dz = cz - rz;
      const dl = Math.hypot(dx, dz) || 1;
      const nl = Math.hypot(dx / dl * slope, 1.0, dz / dl * slope);
      nrm.push((dx / dl * slope) / nl, 1.0 / nl, (dz / dl * slope) / nl);
      col.push(cR * pebbleVar, cG * pebbleVar, cB * pebbleVar);
      uv.push((x - cx) * 0.14 + 0.5, (z - cz) * 0.14 + 0.5);
    }
  }

  for (let si = 0; si < segments; si++) {
    const sn = (si + 1) % segments;
    idx.push(0, 1 + sn, 1 + si);
  }
  for (let ri = 0; ri < rings - 1; ri++) {
    const r0 = 1 + ri * segments;
    const r1 = 1 + (ri + 1) * segments;
    for (let si = 0; si < segments; si++) {
      const sn = (si + 1) % segments;
      idx.push(r0 + si, r0 + sn, r1 + sn, r0 + si, r1 + sn, r1 + si);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build a multi-ring organic polygon surface for the recessed koi pond water at height `y`.
 * Encodes normalized distance-to-shore in `uv.x` (via vertex radial fraction) for depth-tinted edges.
 */
function buildPondWaterGeometry(pts, y) {
  const cx = -2.0;
  const cz = 9.78;
  const n = pts.length;
  const rings = 5;

  const pos = [];
  const nrm = [];
  const uv = [];
  const idx = [];

  pos.push(cx, y, cz);
  nrm.push(0, 1, 0);
  uv.push(0.0, 0.5);

  for (let ri = 1; ri <= rings; ri++) {
    const f = ri / rings;
    for (let i = 0; i < n; i++) {
      const [rx, rz] = pts[i];
      const x = THREE.MathUtils.lerp(cx, rx, f);
      const z = THREE.MathUtils.lerp(cz, rz, f);
      pos.push(x, y, z);
      nrm.push(0, 1, 0);
      uv.push(f, i / n);
    }
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    idx.push(0, 1 + next, 1 + i);
  }
  for (let ri = 0; ri < rings - 1; ri++) {
    const r0 = 1 + ri * n;
    const r1 = 1 + (ri + 1) * n;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      idx.push(r0 + i, r0 + next, r1 + next, r0 + i, r1 + next, r1 + i);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build sculpted volcanic stone coping rim, stepped mossy river rocks, root mound,
 * and granite stepping stones approaching BOTH bridge abutments.
 */
function buildGroundedSanctuaryFeatures(mb) {
  const rng = new RNG(911);

  // 1. Subtle mossy volcanic root mound under the ancient weeping cherry (r = 4.6m, h = 0.24m -> 0.0m)
  const rings = 10;
  const segs = 36;
  const baseIdx = mb.count;
  const centerV = mb.vertex([0, moundHeight(0, 0), 0], [0, 1, 0], [0.5, 0.5], MAT.ROCK);
  for (let ri = 1; ri <= rings; ri++) {
    const f = ri / rings;
    const rad = f * 4.8;
    for (let si = 0; si < segs; si++) {
      const a = (si / segs) * Math.PI * 2;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const y = ri === rings ? 0.0 : moundHeight(x, z) * (1 - f * f * 0.65);
      const slope = 0.14 * (1 - f);
      const nrm = [Math.cos(a) * slope, 1, Math.sin(a) * slope];
      const nl = Math.hypot(nrm[0], nrm[1], nrm[2]);
      mb.vertex([x, Math.max(0, y), z], [nrm[0] / nl, nrm[1] / nl, nrm[2] / nl], [x * 0.25, z * 0.25], MAT.ROCK);
    }
  }
  for (let si = 0; si < segs; si++) {
    const sn = (si + 1) % segs;
    mb.tri(centerV, baseIdx + 1 + sn, baseIdx + 1 + si);
  }
  for (let ri = 0; ri < rings - 1; ri++) {
    const r0 = baseIdx + 1 + ri * segs;
    const r1 = baseIdx + 1 + (ri + 1) * segs;
    for (let si = 0; si < segs; si++) {
      const sn = (si + 1) % segs;
      mb.quad(r0 + si, r0 + sn, r1 + sn, r1 + si);
    }
  }

  // Root-gripping volcanic garden stones around the ancient trunk
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rng.sym(0.28);
    const d = rng.range(2.1, 3.4);
    const sx = Math.cos(a) * d;
    const sz = Math.sin(a) * d;
    const s = rng.range(0.28, 0.48);
    const st = mb.rock({ seed: rng.int(1, 1e6), size: [s * 1.35, s * 0.55, s], detail: 2, mat: MAT.ROCK, faceting: 0.74 });
    mb.transform(st, mat4Compose([sx, moundHeight(sx, sz) + s * 0.11, sz], rng.range(0, 6.28)));
  }

  // 2. Stepped dark mossy wet-basalt stone coping wall ringing the recessed koi basin
  const innerRim = sampleBasinContour(-0.04, 72);
  const midRim = sampleBasinContour(0.24, 72);
  const outerRim = sampleBasinContour(0.68, 72);
  const n = innerRim.length;
  const wallStart = mb.count;

  for (let i = 0; i < n; i++) {
    const [ix, iz] = innerRim[i];
    const [mx, mz] = midRim[i];
    const [ox, oz] = outerRim[i];
    const dx = ox - ix;
    const dz = oz - iz;
    const dl = Math.hypot(dx, dz) || 1;
    const nx = dx / dl;
    const nz = dz / dl;
    // Slight organic height variation along the wet-basalt coping rim (stays low near bridge approaches)
    const dNearBridge = Math.min(Math.hypot(mx + 1.85, mz - 7.6), Math.hypot(mx + 2.15, mz - 11.95));
    const bridgeDip = THREE.MathUtils.smoothstep(dNearBridge, 0.7, 1.8);
    const rimH = BASIN_WATER_Y + 0.08 + (0.04 + 0.04 * Math.sin(i * 0.7 + mx * 1.1)) * bridgeDip;

    mb.vertex([ix, 0.0, iz], [-nx, 0.12, -nz], [i * 0.16, 0], MAT.ROCK);
    mb.vertex([ix, rimH, iz], [-nx * 0.35, 0.94, -nz * 0.35], [i * 0.16, 0.35], MAT.ROCK);
    mb.vertex([mx, rimH * 0.96, mz], [nx * 0.18, 0.98, nz * 0.18], [i * 0.16, 0.65], MAT.ROCK);
    mb.vertex([ox, 0.0, oz], [nx * 0.85, 0.45, nz * 0.85], [i * 0.16, 1.0], MAT.ROCK);
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const a = wallStart + i * 4;
    const b = wallStart + next * 4;
    mb.quad(a + 0, a + 1, b + 1, b + 0); // wet inner basalt wall
    mb.quad(a + 1, a + 2, b + 2, b + 1); // mossy coping ledge
    mb.quad(a + 2, a + 3, b + 3, b + 2); // outer battered stone skirt flush to headland
  }

  // 3. Layered natural stepped mossy volcanic river boulders (gogan-ishi) framing the irregular pond rim
  const rimPts = sampleBasinContour(0.22, 48);
  for (let i = 0; i < rimPts.length; i++) {
    const [rx, rz] = rimPts[i];
    if (Math.hypot(rx + 1.85, rz - 7.6) < 1.28) continue; // near bridge abutment
    if (Math.hypot(rx + 2.15, rz - 11.95) < 1.28) continue; // far bridge abutment
    if (Math.hypot(rx + 4.85, rz - 8.15) < 1.05) continue; // Yukimi lantern perch
    const s = rng.range(0.28, 0.62);
    const st = mb.rock({
      seed: rng.int(1, 1e6),
      size: [s * rng.range(0.95, 1.55), s * rng.range(0.42, 0.78), s * rng.range(0.85, 1.32)],
      detail: 2,
      mat: MAT.ROCK,
      faceting: 0.78
    });
    mb.transform(st, mat4Compose([rx, s * 0.22, rz], rng.range(0, 6.28), [1, 1, 1], rng.sym(0.07), rng.sym(0.07)));

    // Add occasional stepped outer companion rock for organic volcanic shore depth
    if (i % 3 === 0) {
      const s2 = rng.range(0.22, 0.40);
      const ox = rx + (rx + 2.0) * 0.14;
      const oz = rz + (rz - 9.78) * 0.14;
      if (Math.hypot(ox + 1.85, oz - 7.6) > 1.35 && Math.hypot(ox + 2.15, oz - 11.95) > 1.35) {
        const st2 = mb.rock({
          seed: rng.int(1, 1e6),
          size: [s2 * 1.3, s2 * 0.45, s2 * 1.05],
          detail: 2,
          mat: MAT.ROCK,
          faceting: 0.75
        });
        mb.transform(st2, mat4Compose([ox, s2 * 0.16, oz], rng.range(0, 6.28)));
      }
    }
  }

  // 4. Flat mossy granite stepping stones (tobi-ishi) approaching BOTH vermilion bridge abutments
  const stepPath = [
    // Near abutment path: from weeping cherry trunk -> vermilion bridge start (-1.85, 7.6)
    [0.55, 2.25],
    [0.18, 3.75],
    [-0.42, 5.15],
    [-1.12, 6.32],
    [-1.65, 7.12],
    // Far abutment path: leading off vermilion bridge end (-2.15, 11.95) onto mossy headland
    [-2.22, 12.48],
    [-2.58, 13.38],
    [-3.18, 14.18],
    [-3.95, 14.78]
  ];
  for (const [sx, sz] of stepPath) {
    const s = rng.range(0.32, 0.43);
    const st = mb.rock({
      seed: rng.int(1, 1e6),
      size: [s * 1.28, 0.11, s * 1.02],
      detail: 2,
      mat: MAT.GRANITE,
      faceting: 0.48,
      cut: -0.2,
      top: 0.35
    });
    mb.transform(st, mat4Compose([sx, moundHeight(sx, sz) + 0.038, sz], rng.range(0, 6.28)));
  }
}

/**
 * Build lush curved Japanese shoreline reed & water-iris grass tufts nestled around the pond rocks.
 * Placed on Layer 1 so reeds stay crisp in main view without slowing Layer-0 planar water reflections!
 */
function buildShorelineReeds() {
  const rng = new RNG(4047);
  const pos = [];
  const nrm = [];
  const col = [];
  const phaseAttr = [];
  const idx = [];

  const rimPts = sampleBasinContour(0.18, 42);
  let vertOffset = 0;

  for (let i = 0; i < rimPts.length; i++) {
    if (i % 2 !== 0) continue;
    const [rx, rz] = rimPts[i];
    // Keep bridge approaches & Yukimi lantern clear
    if (Math.hypot(rx + 1.85, rz - 7.6) < 1.55) continue;
    if (Math.hypot(rx + 2.15, rz - 11.95) < 1.55) continue;
    if (Math.hypot(rx + 4.85, rz - 8.15) < 1.2) continue;

    const bladesInClump = rng.int(11, 17);
    const clumpPhase = rng.range(0, Math.PI * 2);

    for (let b = 0; b < bladesInClump; b++) {
      const bx = rx + rng.sym(0.32);
      const bz = rz + rng.sym(0.32);
      const height = rng.range(0.38, 0.76);
      const baseW = rng.range(0.016, 0.026);
      const archAngle = rng.range(0, Math.PI * 2);
      const lean = rng.range(0.14, 0.34);
      const dirX = Math.cos(archAngle);
      const dirZ = Math.sin(archAngle);
      const sideX = -dirZ;
      const sideZ = dirX;
      const segs = 4;

      const hueVar = rng.range(0.84, 1.16);
      const baseR = 0.07 * hueVar;
      const baseG = 0.14 * hueVar;
      const baseB = 0.045 * hueVar;
      const tipR = 0.19 * hueVar;
      const tipG = 0.29 * hueVar;
      const tipB = 0.085 * hueVar;

      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const w = baseW * (1.0 - u * 0.92);
        const curveOut = lean * u * u;
        const px = bx + dirX * curveOut;
        const py = 0.04 + height * (u - 0.14 * u * u * u);
        const pz = bz + dirZ * curveOut;

        const r = THREE.MathUtils.lerp(baseR, tipR, u);
        const g = THREE.MathUtils.lerp(baseG, tipG, u);
        const bl = THREE.MathUtils.lerp(baseB, tipB, u);

        pos.push(px - sideX * w, py, pz - sideZ * w);
        pos.push(px + sideX * w, py, pz + sideZ * w);
        nrm.push(dirX * 0.35, 0.92, dirZ * 0.35);
        nrm.push(dirX * 0.35, 0.92, dirZ * 0.35);
        col.push(r, g, bl, r, g, bl);
        phaseAttr.push(u, clumpPhase + b * 0.4, u, clumpPhase + b * 0.4);
      }

      for (let s = 0; s < segs; s++) {
        const a = vertOffset + s * 2;
        idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
      vertOffset += (segs + 1) * 2;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aReed', new THREE.Float32BufferAttribute(phaseAttr, 2));
  geo.setIndex(idx);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const uniforms = lightingUniforms({});
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: COMMON + /* glsl */ `
      attribute vec3 color;
      attribute vec2 aReed;
      varying vec3 vCol;
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec3 p = position;
        float sway = aReed.x * aReed.x * (0.045 * sin(uTime * 1.9 + aReed.y) + 0.022 * cos(uTime * 3.1 + aReed.y * 1.7));
        p.x += sway;
        p.z += sway * 0.65;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vCol = color;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: COMMON + ATMOS + /* glsl */ `
      varying vec3 vCol;
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        float ndl = saturate(dot(n, uSunDir) * 0.7 + 0.3);
        vec3 col = vCol * (uSunColor * ndl * 0.72 + ambientLight(n) * 0.78);
        col = applyFog(col, vWorld);
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'YuzakuraShorelineReeds';
  mesh.layers.set(1); // Layer 1: crisp in main view, omitted from half-res planar water reflections
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.noShadowCast = true;
  mesh.userData.excludeFromBounds = true;
  return { mesh, uniforms };
}

/**
 * Create a deep dark-teal/obsidian translucent reflective koi pond water shader.
 * Renders animated layered ripples, clamped Fresnel dark-sky & pink cherry-blossom reflection,
 * warm golden lantern glints, and depth-darkened edges — NEVER bright white or opaque gray!
 */
function createBasinWaterMaterial() {
  const uniforms = lightingUniforms({
    uPondGlow: { value: 0.9 }
  });
  const vertexShader = COMMON + /* glsl */ `
    varying vec3 vWorld;
    varying vec3 vLocal;
    varying vec2 vPondUv;
    void main() {
      vLocal = position;
      vPondUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `;
  const fragmentShader = COMMON + ATMOS + /* glsl */ `
    uniform float uPondGlow;
    varying vec3 vWorld;
    varying vec3 vLocal;
    varying vec2 vPondUv;

    void main() {
      vec2 p = vLocal.xz;
      // Layered organic pond ripples + delicate concentric koi-swim rings
      float w1 = sin(p.x * 4.4 + uTime * 1.15) * cos(p.y * 3.8 - uTime * 0.88);
      float w2 = sin((p.x * 0.75 - p.y * 0.92) * 7.6 + uTime * 1.68);
      float w3 = cos((p.x * 1.15 + p.y * 0.68) * 11.2 - uTime * 2.15);
      float rRing1 = length(p - vec2(-3.8, 9.35));
      float rRing2 = length(p - vec2(-0.6, 10.15));
      float ring = sin(rRing1 * 16.0 - uTime * 3.4) * exp(-rRing1 * 1.1) * 0.45
                 + sin(rRing2 * 14.0 - uTime * 2.9 + 1.8) * exp(-rRing2 * 1.2) * 0.40;

      vec3 n = normalize(vec3(
        w1 * 0.024 + w2 * 0.014 + w3 * 0.008 + ring * 0.022,
        1.0,
        w1 * 0.020 - w2 * 0.016 + w3 * 0.009 - ring * 0.018
      ));
      vec3 v = normalize(cameraPosition - vWorld);
      vec3 l = uSunDir;

      // Restrained Schlick Fresnel capped <= 0.34 so grazing dusk views read as deep reflective jade, never pale beige!
      float ndv = saturate(dot(n, v));
      float fr = clamp(0.03 + 0.31 * pow(1.0 - ndv, 3.6), 0.03, 0.34);

      // Deep dark-jade/obsidian water body with wet-basalt edge shadowing
      float edgeMask = smoothstep(0.65, 1.0, vPondUv.x);
      vec3 deepWater = mix(vec3(0.005, 0.022, 0.026), vec3(0.002, 0.009, 0.012), edgeMask);

      // Deeply tinted sky + soft sakura-blossom pink mirror tint (darkened for authentic deep koi pond)
      vec3 reflDir = reflect(-v, n);
      vec3 skyRefl = mix(uSkyZenith * 0.24, uSkyHorizon * 0.11, smoothstep(0.0, 0.55, 1.0 - saturate(reflDir.y)));
      // Subtle reflected weeping cherry blossom pink canopy tint over the north-east pond lobes
      float blossomHint = smoothstep(12.2, 7.6, p.y) * smoothstep(-5.8, -0.5, p.x);
      vec3 blossomTint = vec3(0.18, 0.08, 0.12) * blossomHint * (0.45 + 0.55 * n.x);
      vec3 reflCol = clamp(skyRefl + blossomTint, vec3(0.0), vec3(0.14, 0.12, 0.15));

      vec3 col = mix(deepWater, reflCol, fr);

      // Warm golden reflections of the Kasuga, Yukimi, and Bonbori lanterns dancing across ripples
      for (int i = 0; i < 4; i++) {
        vec3 lp = uLightPos[i].xyz;
        vec3 toL = lp - vLocal;
        float dist2 = dot(toL, toL) + 0.35;
        vec3 ld = normalize(toL);
        vec3 lh = normalize(ld + vec3(0.0, 0.55, 0.0));
        float lSpec = pow(saturate(dot(n, lh)), 32.0);
        float att = 1.0 / (1.0 + dist2 * 0.28);
        col += uLightColor[i].rgb * (lSpec * 0.52 + 0.06) * att * uPondGlow;
      }

      // Subtle warm sun glint on ripple crests (clamped so never blows out to white)
      vec3 h = normalize(l + v);
      float spec = pow(saturate(dot(n, h)), 180.0);
      col += uSunColor * min(spec * 0.45, 0.32);

      col = applyFog(col, vWorld);
      // Translucent enough to see bright Nishikigoi swimming inside, dark enough to ground the vermilion bridge
      float alpha = mix(0.68, 0.90, fr) * (1.0 - edgeMask * 0.10);
      gl_FragColor = vec4(col, alpha);
    }
  `;
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false
  });
}

/**
 * Create a soft warm radial lantern light-pool decal resting cleanly on the mossy headland (Layer 1).
 */
function createLanternGroundPool(radius = 2.4, opacity = 0.16) {
  const size = 96;
  let tex;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 2, size * 0.5, size * 0.5, size * 0.5);
    g.addColorStop(0.0, 'rgba(255, 186, 102, 0.92)');
    g.addColorStop(0.45, 'rgba(255, 160, 74, 0.36)');
    g.addColorStop(1.0, 'rgba(255, 140, 60, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
  } else {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r = Math.hypot((x / (size - 1)) * 2 - 1, (y / (size - 1)) * 2 - 1);
        const a = Math.max(0, 1 - r);
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 180;
        data[idx + 2] = 96;
        data[idx + 3] = Math.round(a * a * 220);
      }
    }
    tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.needsUpdate = true;
  }

  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.layers.set(1);
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.noShadowCast = true;
  mesh.userData.noShadowReceive = true;
  mesh.userData.excludeFromBounds = true;
  return { mesh, mat };
}

function clampBufferMinY(positions, minY = 0.0) {
  for (let i = 1; i < positions.length; i += 3) {
    if (positions[i] < minY) positions[i] = minY;
  }
}

export async function init(sharedContext = {}) {
  const slot = getHeroSlot(sharedContext, HERO_ID);
  const initLight = getSafeLightingState(sharedContext);

  const groundAt = (x, z) => moundHeight(x, z);

  // 1. Build ancient weeping cherry (shidare-zakura) skeleton, lenticel bark, and blossoms
  const skel = generateSkeleton(7, { species: WEEPING_CHERRY, groundAt });
  // Dev-only overrides for look/perf experiments: window.__WORLD_TUNE__ = { sakura: {...} }
  const tune = (typeof window !== 'undefined' && window.__WORLD_TUNE__?.sakura) || {};
  const isCinema = sharedContext?.quality === 'cinema4k';
  const barkLod = tune.barkLod ?? (isCinema ? 0.75 : 0.6);
  const barkData = buildBarkMesh(skel, { groundAt, hiRes: false, ancient: true, lod: barkLod });
  clampBufferMinY(barkData.position, 0.0);

  const barkGeo = createBarkGeometry(barkData);
  const barkMats = createBarkMaterials();
  const barkMesh = new THREE.Mesh(barkGeo, barkMats.color);
  barkMesh.name = 'YuzakuraAncientBark';
  barkMesh.castShadow = true;
  barkMesh.receiveShadow = true;

  // Fewer, larger blossoms: at world-viewing distance 180k tiny 4 cm flowers aliased into
  // sparkly "fairy light" dots and cost ~60% of the frame. Larger flowers read as soft clusters.
  const density = tune.density ?? (isCinema ? 0.22 : 0.18);
  const { flowers } = placeBlossoms(skel, { density });

  const sunLocal = initLight.sunDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -(slot.yaw ?? 0));
  const grid = buildCanopyGrid(flowers, [sunLocal.x, Math.max(0.18, sunLocal.y), sunLocal.z], {
    cell: 0.68,
    extinctionBoost: 1.05
  });

  const canopyTex = new THREE.Data3DTexture(grid.data, grid.nx, grid.ny, grid.nz);
  canopyTex.format = THREE.RGFormat;
  canopyTex.type = THREE.UnsignedByteType;
  canopyTex.minFilter = THREE.LinearFilter;
  canopyTex.magFilter = THREE.LinearFilter;
  canopyTex.unpackAlignment = 1;
  canopyTex.needsUpdate = true;

  shared.uCanopy.value = canopyTex;
  shared.uCanopyMin.value.set(grid.min[0], grid.min[1], grid.min[2]);
  shared.uCanopyInvSize.value.set(1 / grid.size[0], 1 / grid.size[1], 1 / grid.size[2]);

  const flowerLight = new Float32Array(flowers.length * 2);
  const sampleOut = [1, 1];
  for (let i = 0; i < flowers.length; i++) {
    grid.sample(flowers[i].pos, sampleOut);
    flowerLight[i * 2] = sampleOut[0];
    flowerLight[i * 2 + 1] = sampleOut[1];
  }

  const packed = packFlowers(flowers, flowerLight);
  const blossomGeo = createBlossomGeometry(flowerCardMesh(), packed);
  const blossomMats = createBlossomMaterials();
  blossomMats.uniforms.uFlowerScale.value = tune.flowerScale ?? (isCinema ? 1.8 : 1.9);
  const blossomMesh = new THREE.Mesh(blossomGeo, blossomMats.color);
  blossomMesh.name = 'YuzakuraBlossomCanopy';
  blossomMesh.frustumCulled = false;

  // 2. Build traditional sanctuary structures: crutches, shimenawa, lanterns, vermilion bridge, wet-basalt koi pond rim
  const mb = new MeshBuilder();
  const lanternLights = [];

  buildTreeSupports(mb, skel, groundAt);
  buildShimenawa(mb, barkData, groundAt, -0.75);

  const kasugaPos = [2.2, groundAt(2.2, 6.2), 6.2];
  lanternLights.push({
    pos: buildKasuga(mb, kasugaPos, 0.45, 1.05),
    groundPos: kasugaPos,
    color: [1.0, 0.62, 0.28],
    power: 1.05,
    range: 8.5,
    pointIntensity: 1.85,
    poolRadius: 2.6
  });

  const yukimiPos = [-4.85, 0.04, 8.15];
  lanternLights.push({
    pos: buildYukimi(mb, yukimiPos, 0.3, 1.05),
    groundPos: yukimiPos,
    color: [1.0, 0.58, 0.25],
    power: 1.0,
    range: 8.0,
    pointIntensity: 1.6,
    poolRadius: 2.3
  });

  for (const [bx, bz] of [
    [1.65, 3.1],
    [-1.15, 5.4]
  ]) {
    const bp = [bx, groundAt(bx, bz), bz];
    lanternLights.push({
      pos: buildBonbori(mb, bp, (bx * 5.2 + bz) % 6.28),
      groundPos: bp,
      color: [1.0, 0.66, 0.34],
      power: 0.85,
      range: 7.2,
      pointIntensity: 1.25,
      poolRadius: 2.0
    });
  }

  // Arched vermilion bridge spanning cleanly across the recessed koi pond waist
  buildBridge(mb, () => 0.03, BASIN_WATER_Y);
  buildGroundedSanctuaryFeatures(mb);

  const propBuffers = mb.toBuffers();
  clampBufferMinY(propBuffers.position, 0.0);
  const propGeo = propGeometry(propBuffers);
  const propMats = createPropMaterials(BASIN_WATER_Y);
  const propMesh = new THREE.Mesh(propGeo, propMats.color);
  propMesh.name = 'YuzakuraGardenStructures';
  propMesh.castShadow = true;
  propMesh.receiveShadow = true;

  // 3. Recessed concave dark volcanic-basalt pond bed + deep dark-teal reflective water surface
  const basinFloorGeo = buildRecessedBasinBedGeometry(76);
  const basinFloorMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.08,
    envMapIntensity: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const basinFloorMesh = new THREE.Mesh(basinFloorGeo, basinFloorMat);
  basinFloorMesh.name = 'YuzakuraKoiBasinFloor';
  basinFloorMesh.receiveShadow = true;
  basinFloorMesh.castShadow = false;

  const basinWaterPts = sampleBasinContour(-0.02, 76);
  const basinWaterGeo = buildPondWaterGeometry(basinWaterPts, BASIN_WATER_Y);
  const basinWaterMat = createBasinWaterMaterial();
  const basinWaterMesh = new THREE.Mesh(basinWaterGeo, basinWaterMat);
  basinWaterMesh.name = 'YuzakuraKoiBasinWater';
  basinWaterMesh.renderOrder = 4;
  basinWaterMesh.userData.noShadowCast = true;
  basinWaterMesh.userData.excludeFromBounds = true;

  // 4. Swimming lofted Nishikigoi strictly inside the dark translucent pond water under the red bridge
  const koi = createKoi({
    waterLevel: BASIN_WATER_Y,
    count: 9,
    seed: 3,
    loops: [
      { c: [-4.4, 9.22], r: [1.48, 1.08], rot: 0.26 },
      { c: [-2.0, 9.78], r: [1.88, 0.80], rot: -0.05 },
      { c: [0.38, 10.36], r: [1.32, 0.94], rot: -0.22 }
    ]
  });

  // 5. Lush curved shoreline reed grass tufts (Layer 1)
  const reeds = buildShorelineReeds();

  // 6. Deterministic drifting falling cherry blossom petals (Layer 1)
  const fallingPetals = new FallingPetals({
    flowers,
    capacity: sharedContext?.quality === 'cinema4k' ? 1800 : 1200,
    seed: 77,
    windDir: [0.82, 0.57],
    gustField,
    groundAt,
    inBasin: (x, z) => koiBasinSDF(x, z) < -0.06,
    waterLevel: BASIN_WATER_Y
  });
  fallingPetals.mesh.layers.set(1);

  // 7. Real warm PointLights + soft ground light pools for Kasuga, Yukimi & Bonbori lanterns
  const pointLightEntries = [];
  const groundPools = [];
  for (let i = 0; i < 8; i++) {
    const lt = lanternLights[i];
    if (lt) {
      shared.uLightPos.value[i].set(lt.pos[0], lt.pos[1], lt.pos[2], lt.range);
      shared.uLightColor.value[i].set(
        lt.color[0] * lt.power,
        lt.color[1] * lt.power,
        lt.color[2] * lt.power,
        1
      );
      const pl = new THREE.PointLight(0xffb866, lt.pointIntensity, lt.range, 2.0);
      pl.position.set(lt.pos[0], lt.pos[1] + 0.34, lt.pos[2]);
      pl.castShadow = false;
      pl.layers.set(0);
      pointLightEntries.push({ light: pl, base: lt.pointIntensity, idx: i });

      const pool = createLanternGroundPool(lt.poolRadius, 0.088);
      pool.mesh.position.set(lt.groundPos[0], lt.groundPos[1] + 0.02, lt.groundPos[2]);
      groundPools.push({ mesh: pool.mesh, mat: pool.mat, baseOpacity: 0.088, idx: i });
    } else {
      shared.uLightPos.value[i].set(0, -100, 0, 0.001);
      shared.uLightColor.value[i].set(0, 0, 0, 0);
    }
  }

  // Assemble sanctuary inner group (Layer 0: tree, blossoms, bridge, lanterns, koi, pond; Layer 1: reeds, petals, ground pools)
  const innerGroup = new THREE.Group();
  innerGroup.name = 'YuzakuraSanctuaryInner';
  innerGroup.add(barkMesh);
  innerGroup.add(blossomMesh);
  innerGroup.add(propMesh);
  innerGroup.add(basinFloorMesh);
  innerGroup.add(koi.mesh);
  innerGroup.add(basinWaterMesh);
  innerGroup.add(reeds.mesh);
  innerGroup.add(fallingPetals.mesh);
  for (const entry of pointLightEntries) innerGroup.add(entry.light);
  for (const pool of groundPools) innerGroup.add(pool.mesh);

  // Measure bounds using solid grounded geometry; keep exact locked world placement & scale
  const { outerGroup, bounds, scaleApplied } = normalizeAndPlace(innerGroup, slot, {
    scale: slot.targetScale ?? 1.0909,
    useTargetScale: true,
    centerXZ: false,
    groundYToZero: true,
    minYOverride: 0.0,
    pivotOffset: [1.0, 0.0, -3.2]
  });

  // Subtle grounded contact-AO strictly beneath the ancient weeping cherry root mound (never overlapping the koi pond!)
  const contactAO = createContactShadow(4.4 * scaleApplied, 4.4 * scaleApplied, 0.24);
  contactAO.position.set(1.0 * scaleApplied, 0.012, -3.2 * scaleApplied);
  outerGroup.add(contactAO);

  function syncLighting(t, proximity) {
    const ls = getSafeLightingState(sharedContext);
    const tw = THREE.MathUtils.clamp(ls.twilightFactor ?? 0.25, 0, 1);

    shared.uTime.value = t;
    shared.uSunDir.value.copy(ls.sunDir).normalize();
    const sunBoost = THREE.MathUtils.clamp((ls.sunIntensity ?? 3.1) * 0.44, 0.65, 1.75);
    shared.uSunColor.value.copy(ls.sunColor).multiplyScalar(sunBoost);
    shared.uSkyZenith.value.copy(ls.skyZenith).multiplyScalar(1.15);
    shared.uSkyHorizon.value.copy(ls.skyHorizon).multiplyScalar(0.95);
    shared.uSkyAway.value.copy(ls.skyColor).multiplyScalar(0.92);
    shared.uGroundBounce.value.copy(ls.groundColor).multiplyScalar(1.35);
    shared.uFogColor.value.copy(ls.fogColor);
    shared.uFogSunColor.value.copy(ls.sunColor);
    shared.uFogParams.value.set(ls.fogDensity ?? 0.0024, 0.015);

    const gust = gustEnvelope(t) * (0.85 + 0.35 * proximity);
    shared.uGust.value = gust;
    shared.uWindStrength.value = 0.85 + 0.25 * proximity;

    // Lantern glow rises gracefully into dusk and responds subtly to camera proximity (pure function of t)
    const lampGlow = THREE.MathUtils.lerp(0.74, 1.24, tw) * (1.0 + 0.14 * proximity);
    propMats.uniforms.uGlow.value = Math.min(lampGlow, 1.32);
    basinWaterMat.uniforms.uPondGlow.value = Math.min(lampGlow * 1.15, 1.45);

    for (let i = 0; i < lanternLights.length && i < 8; i++) {
      const lt = lanternLights[i];
      const flick = 0.94 + 0.06 * Math.sin(t * 7.5 + i * 2.1);
      const gain = lt.power * lampGlow * flick;
      shared.uLightColor.value[i].set(lt.color[0] * gain, lt.color[1] * gain, lt.color[2] * gain, 1);

      if (pointLightEntries[i]) {
        pointLightEntries[i].light.intensity = pointLightEntries[i].base * lampGlow * flick;
      }
      if (groundPools[i]) {
        groundPools[i].mat.opacity = Math.min(0.13, groundPools[i].baseOpacity * lampGlow * flick);
      }
    }

    return gust;
  }

  // 100% deterministic pure function of t (no accumulated state or dt drift!)
  function update(t, _dt = 0.016, proximity = 0.0) {
    const gust = syncLighting(t, proximity);
    koi.update(0, t);
    fallingPetals.update(0, t, gust, false);
  }

  // Initialize uniforms & deterministic positions cleanly at t = 0
  update(0, 0.016, 0);

  function dispose() {
    canopyTex.dispose();
    shared.uCanopy.value = null;
    disposeObject3D(outerGroup, sharedContext?.envMap || sharedContext?.scene?.environment || null);
  }

  return {
    id: slot.id,
    name: slot.name,
    group: outerGroup,
    bounds,
    scaleApplied,
    heroCameraAnchor: slot.heroCameraAnchor,
    moodPreset: slot.moodPreset,
    update,
    dispose
  };
}
