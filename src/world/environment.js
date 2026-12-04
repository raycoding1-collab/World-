import * as THREE from 'three';
import { WORLD_LAYOUT, WATER_Y, VIADUCT_SPEC, NO_REFLECT_LAYER } from '../config.js';
import { createLagoonWater } from '../shaders/waterShader.js';
import { createLagoonMist } from '../shaders/mistShader.js';

// ---------------------------------------------------------------------------
// Deterministic Noise & SDF Math (zero Math.random, 100% reproducible)
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3.0 - 2.0 * fx);
  const uz = fz * fz * (3.0 - 2.0 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uz;
}

function fbm2D(x, z, octaves = 4) {
  let sum = 0.0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * (valueNoise2D(x * freq, z * freq) * 2.0 - 1.0);
    const nx = x * 0.8 - z * 0.6;
    const nz = x * 0.6 + z * 0.8;
    x = nx + 13.7;
    z = nz - 9.2;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum;
}

function ridgedNoise2D(x, z, octaves = 4) {
  let sum = 0.0;
  let amp = 0.55;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(valueNoise2D(x * freq, z * freq) * 2.0 - 1.0);
    sum += amp * n * n;
    const nx = x * 0.8 - z * 0.6;
    const nz = x * 0.6 + z * 0.8;
    x = nx - 7.3;
    z = nz + 11.4;
    freq *= 2.1;
    amp *= 0.48;
  }
  return sum;
}

// Smooth gentle mountain ridge fBM (zero harsh triangular sawtooth spikes)
function smoothMountainFbm(x, z, octaves = 5) {
  let sum = 0.0;
  let amp = 0.52;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    const v = valueNoise2D(x * freq, z * freq);
    // Smooth cosine-rounded ridge profile for natural alpine slopes
    const r = 1.0 - Math.sqrt((v * 2.0 - 1.0) * (v * 2.0 - 1.0) + 0.08);
    sum += amp * (v * 0.45 + clamp(r, 0.0, 1.0) * 0.55);
    const nx = x * 0.8 - z * 0.6;
    const nz = x * 0.6 + z * 0.8;
    x = nx + 11.3;
    z = nz - 7.9;
    freq *= 2.02;
    amp *= 0.48;
  }
  return sum;
}

// Transform world (x,z) into hero pad's local space (inverse of Three.js rotation.y = yaw)
function worldToPadLocal(x, z, cx, cz, yaw) {
  const dx = x - cx;
  const dz = z - cz;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    lx: dx * c - dz * s,
    lz: dx * s + dz * c
  };
}

function sdRoundedBox(lx, lz, hx, hz, r = 1.5) {
  const qx = Math.abs(lx) - (hx - r);
  const qz = Math.abs(lz) - (hz - r);
  const outDist = Math.hypot(Math.max(qx, 0.0), Math.max(qz, 0.0));
  const inDist = Math.min(Math.max(qx, qz), 0.0);
  return outDist + inDist - r;
}

function sdEllipseApprox(lx, lz, rx, rz) {
  const nx = lx / rx;
  const nz = lz / rz;
  const len = Math.hypot(nx, nz);
  return (len - 1.0) * Math.min(rx, rz);
}

// Signed distance to the Central Curved Stone Causeway + its 2 end roundels
function sdCauseway(x, z) {
  const cw = WORLD_LAYOUT.causewayGeometry;
  const dx = x - cw.centerX;
  const dz = cw.centerZ - z;
  const r = Math.hypot(dx, dz);
  const theta = Math.atan2(dx, dz);

  let dArc;
  if (theta >= cw.thetaMin && theta <= cw.thetaMax) {
    dArc = Math.abs(r - cw.radius) - cw.halfWidth;
  } else {
    const clampedT = clamp(theta, cw.thetaMin, cw.thetaMax);
    const ex = cw.centerX + cw.radius * Math.sin(clampedT);
    const ez = cw.centerZ - cw.radius * Math.cos(clampedT);
    dArc = Math.hypot(x - ex, z - ez) - cw.halfWidth;
  }

  let dMin = dArc;
  for (const rnd of cw.roundels) {
    const dRnd = Math.hypot(x - rnd.x, z - rnd.z) - rnd.radius;
    if (dRnd < dMin) dMin = dRnd;
  }
  return dMin;
}

// Signed distance to the elevated maglev viaduct tracks (in viaduct local space)
function worldToViaductLocal(x, z) {
  const ox = VIADUCT_SPEC.origin ? VIADUCT_SPEC.origin[0] : 72.0;
  const oz = VIADUCT_SPEC.origin ? VIADUCT_SPEC.origin[2] : -44.0;
  const yaw = VIADUCT_SPEC.yaw ?? -0.48;
  return worldToPadLocal(x, z, ox, oz, yaw);
}

function sdViaductCorridor(x, z, halfWidth = 2.4) {
  const { lx: s, lz: zOff } = worldToViaductLocal(x, z);
  const minS = (VIADUCT_SPEC.minS ?? -135.0) - 10.0;
  const maxS = (VIADUCT_SPEC.maxS ?? 115.0) + 12.0;
  const sCenter = (minS + maxS) * 0.5;
  const sHalf = (maxS - minS) * 0.5;
  const zSouth = VIADUCT_SPEC.southTrackOffsetZ ?? 9.3443;
  const zNorth = VIADUCT_SPEC.northTrackOffsetZ ?? -9.8893;
  const dSouth = sdRoundedBox(s - sCenter, zOff - zSouth, sHalf, halfWidth, 0.4);
  const dNorth = sdRoundedBox(s - sCenter, zOff - zNorth, sHalf, halfWidth, 0.4);
  return Math.min(dSouth, dNorth);
}

// Precompute hero pad descriptors once from WORLD_LAYOUT (100% locked!)
const PAD_DESCRIPTORS = WORLD_LAYOUT.heroes.map((h) => {
  const isArchitecturalDeck = h.id !== 'yuzakura-sakura' && h.padShape !== 'viaduct';
  let skirt = 18.0;
  if (h.id === 'orszaghaz-parliament') skirt = 22.0;
  else if (h.id === 'emerald-valley-station') skirt = 24.0;
  else if (h.id === 'roma-aeterna-colosseum') skirt = 22.0;
  else if (h.id === 'yuzakura-sakura') skirt = 16.0;
  else if (h.id === 'sensoji-temple') skirt = 10.5;
  else if (h.id === 'pelican-cruiser') skirt = 7.5;
  else if (h.padShape === 'viaduct') skirt = 0.0;

  return {
    id: h.id,
    cx: h.position.x,
    cz: h.position.z,
    groundY: h.groundY,
    rx: h.padRadiusX,
    rz: h.padRadiusZ,
    shape: h.padShape,
    yaw: h.yaw,
    skirt,
    isArchitecturalDeck
  };
});

function getPadSignedDistance(pad, x, z) {
  if (pad.shape === 'causeway') {
    return sdCauseway(x, z);
  }
  if (pad.shape === 'viaduct') {
    const { lx: s, lz: zOff } = worldToViaductLocal(x, z);
    const zTrack = VIADUCT_SPEC.trackOffsetZ ?? 9.3443;
    const minS = VIADUCT_SPEC.minS ?? -135.0;
    const maxS = VIADUCT_SPEC.maxS ?? 115.0;
    const sCenter = (minS + maxS) * 0.5;
    const sHalf = (maxS - minS) * 0.5;
    return sdRoundedBox(s - sCenter, zOff - zTrack, sHalf, pad.rz || 1.2, 0.25);
  }
  const { lx, lz } = worldToPadLocal(x, z, pad.cx, pad.cz, pad.yaw);
  if (pad.shape === 'rect') {
    return sdRoundedBox(lx, lz, pad.rx, pad.rz, 1.8);
  }
  return sdEllipseApprox(lx, lz, pad.rx, pad.rz);
}

// Scenic backdrop headlands & rocky lagoon islets (strictly masked outside hero pads)
const SCENIC_HEADLANDS = [
  // NW forested basalt bluff rising behind Országház Parliament
  { x: -86, z: -102, rx: 48, rz: 30, peak: 14.8, yaw: 0.45 },
  // West Maglev Tunnel Basalt Cliff Spur (envelops West portal at (-45, -105) cleanly inside dark volcanic headland!)
  { x: -55, z: -115, rx: 34, rz: 24, peak: 22.5, yaw: -0.48 },
  // North strait rocky skerry (positioned north of open-water viaduct span for clear lagoon mirror)
  { x: 18, z: -110, rx: 18, rz: 14, peak: 6.2, yaw: 0.2 },
  // ENE rolling coastal hills cradling Emerald Valley Station
  { x: 118, z: -78, rx: 46, rz: 36, peak: 18.0, yaw: -0.4 },
  { x: 122, z: 6, rx: 30, rz: 24, peak: 10.5, yaw: 0.1 },
  // East Maglev Tunnel Volcanic Mountain Massif (envelops East portal at (+170, +7) cleanly inside basalt cliff!)
  { x: 178, z: 10, rx: 36, rz: 32, peak: 26.5, yaw: -0.48 },
  // SE pine-clad mountain backdrop framing Sensō-ji Five-Story Pagoda & Hondo Hall
  { x: 104, z: 76, rx: 32, rz: 24, peak: 13.0, yaw: -0.65 },
  // SW mossy headland backdrop behind Yūzakura Sakura
  { x: -94, z: 54, rx: 32, rz: 28, peak: 12.2, yaw: 0.3 },
  { x: -96, z: 4, rx: 22, rz: 18, peak: 7.4, yaw: -0.2 },
  // Southern olive bluff flanks well to the left/right of establishing sightline
  { x: -58, z: 98, rx: 34, rz: 26, peak: 11.0, yaw: 0.2 },
  { x: 54, z: 98, rx: 30, rz: 24, peak: 9.8, yaw: -0.25 }
];

function evaluateSurface(x, z, forTerrainMesh = false) {
  // Base calm lagoon seabed (-4.6m) with gentle natural undulation
  let h = -4.6 + 0.55 * fbm2D(x * 0.025, z * 0.025, 3);

  // Subtle coastal shoaling beyond active basin radius (leaving south establishing vista open water)
  const rCenter = Math.hypot(x, z);
  const southCorridor = smoothstep(32.0, 68.0, Math.abs(x - 6.0)) + (z < 75.0 ? 1.0 : 0.0);
  const outerRim = smoothstep(125.0, 205.0, rCenter) * clamp(southCorridor, 0.0, 1.0);
  h += outerRim * (5.2 + 5.8 * ridgedNoise2D(x * 0.018, z * 0.018, 3));

  // Add scenic geological headlands & skerries
  for (let i = 0; i < SCENIC_HEADLANDS.length; i++) {
    const hl = SCENIC_HEADLANDS[i];
    const { lx, lz } = worldToPadLocal(x, z, hl.x, hl.z, hl.yaw);
    const d = Math.hypot(lx / hl.rx, lz / hl.rz);
    if (d < 1.65) {
      const m = 1.0 - smoothstep(0.15, 1.55, d);
      const crag = 0.72 + 0.38 * ridgedNoise2D(x * 0.045 + i * 3.1, z * 0.045, 3);
      const hillH = -4.6 + (hl.peak + 4.6) * m * crag;
      if (hillH > h) h = hillH;
    }
  }

  // Blend every hero pad with exact flat core + sculpted basalt/earth island skirt
  let padLockHeight = null;
  let padLockDeepSeawall = false;
  let viaductLockHeight = null;
  let maxDeckSuppress = 0.0;

  for (let i = 0; i < PAD_DESCRIPTORS.length; i++) {
    const pad = PAD_DESCRIPTORS[i];
    const d = getPadSignedDistance(pad, x, z);

    // Elevated maglev viaduct never raises terrain mesh beneath the bridge
    if (pad.shape === 'viaduct') {
      if (!forTerrainMesh && d <= 0.25) {
        viaductLockHeight = pad.groundY;
      }
      continue;
    }

    const isVerticalWaterfrontQuay =
      pad.id === 'orszaghaz-parliament' || pad.id === 'emerald-valley-station';

    // Exact flat core inside pad footprint (+0.45m safety collar)
    if (d <= 0.45) {
      padLockHeight = pad.groundY;
      if (pad.isArchitecturalDeck) {
        maxDeckSuppress = Math.max(maxDeckSuppress, 1.0);
      }
      if (isVerticalWaterfrontQuay) {
        padLockDeepSeawall = true;
      }
      continue;
    }

    if (d < pad.skirt) {
      let t = 1.0 - smoothstep(0.45, pad.skirt, d);

      if (pad.shape === 'causeway') {
        const pierShoal = -4.6 + 2.4 * t;
        if (pierShoal > h) h = pierShoal;
      } else if (isVerticalWaterfrontQuay) {
        // Pull the terrain skirt strictly BEHIND the vertical stone seawalls of Parliament Quay
        // and Emerald Valley Station so ZERO speckled shoreline dirt/rock strip pokes out into the
        // mirror lagoon; only the rear landward hillside (lz < -pad.rz) retains a natural earth skirt.
        const { lz } = worldToPadLocal(x, z, pad.cx, pad.cz, pad.yaw);
        const landwardMask = 1.0 - smoothstep(-pad.rz - 2.5, -pad.rz + 3.0, lz);
        if (landwardMask > 0.001) {
          const tLand = t * landwardMask;
          const skirtTopY = forTerrainMesh ? Math.min(pad.groundY - 1.35, 1.45) : pad.groundY;
          const rockDetail = fbm2D(x * 0.085 + i * 5.7, z * 0.085, 3) * 1.15;
          const detailMask = smoothstep(0.45, 4.2, d) * (1.0 - smoothstep(pad.skirt * 0.72, pad.skirt, d));
          const targetH = skirtTopY * tLand + (-4.6) * (1.0 - tLand) + rockDetail * detailMask * landwardMask;
          h = h * (1.0 - tLand) + Math.max(h, targetH) * tLand;
        } else if (d < 10.5 && lz > -pad.rz + 3.0) {
          // Guarantee deep clean mirror lagoon seabed right up to the vertical ashlar seawall face
          const wallDrop = 1.0 - smoothstep(6.2, 10.5, d);
          h = h * (1.0 - wallDrop) + Math.min(h, -3.6) * wallDrop;
        }
      } else {
        // For remaining architectural terraces (Senso-ji, Roma),
        // let terrain skirt drop below the vertical seawall lip so vertical stone retaining walls read cleanly!
        const skirtTopY =
          forTerrainMesh && pad.isArchitecturalDeck
            ? Math.min(pad.groundY - 1.35, 1.45)
            : pad.groundY;
        const rockDetail = fbm2D(x * 0.085 + i * 5.7, z * 0.085, 3) * 1.15;
        const detailMask = smoothstep(0.45, 4.2, d) * (1.0 - smoothstep(pad.skirt * 0.72, pad.skirt, d));
        const targetH = skirtTopY * t + (-4.6) * (1.0 - t) + rockDetail * detailMask;
        h = h * (1.0 - t) + Math.max(h, targetH) * t;
      }
    }
  }

  if (padLockHeight !== null) {
    if (forTerrainMesh && maxDeckSuppress > 0.5) {
      const cwDist = sdCauseway(x, z);
      if (cwDist <= 0.65) {
        return -3.2;
      }
      if (padLockDeepSeawall) {
        // Drop earth mesh cleanly behind vertical seawall footings down to -3.4m
        return -3.4;
      }
      // Under solid stone quays/terraces/acropolis slabs, dip earth mesh cleanly beneath seawall top
      return padLockHeight - 1.1;
    }
    return padLockHeight;
  }

  if (viaductLockHeight !== null) {
    return viaductLockHeight;
  }

  return h;
}

/**
 * Exact deterministic ground elevation query shared with asset-integrator & verifier.
 * Returns exact hero `groundY` across every hero pad & the curved stone causeway.
 */
export function getGroundHeight(x, z) {
  return evaluateSurface(x, z, false);
}

function getTerrainMeshHeight(x, z) {
  return evaluateSurface(x, z, true);
}

// ---------------------------------------------------------------------------
// Procedural Tactile Canvas PBR Textures & Waterline Wetness Injection
// ---------------------------------------------------------------------------

function createProceduralTexture(size, drawFn, repeatX = 1, repeatY = 1, isColor = true) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeAshlarStoneTextures(baseHex, groutHex, repeatX, repeatY, seedOffset = 0) {
  const colorMap = createProceduralTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = groutHex;
      ctx.fillRect(0, 0, s, s);
      const base = new THREE.Color(baseHex);
      const rows = 8;
      const rowH = s / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 4;
        const offset = (r % 2) * (s / (cols * 2));
        for (let c = -1; c <= cols; c++) {
          const w = s / cols;
          const x = c * w + offset;
          const y = r * rowH;
          const v = (hash2(c + r * 13 + seedOffset, r * 7 + seedOffset) - 0.5) * 0.14;
          const col = base.clone().offsetHSL(0, v * 0.15, v);
          ctx.fillStyle = `#${col.getHexString()}`;
          ctx.fillRect(x + 2, y + 2, w - 4, rowH - 4);

          ctx.fillStyle = 'rgba(255,248,235,0.065)';
          ctx.fillRect(x + 4, y + rowH * 0.3, w - 8, 2);
          ctx.fillStyle = 'rgba(20,16,14,0.08)';
          ctx.fillRect(x + 4, y + rowH * 0.68, w - 8, 2);
        }
      }
      for (let i = 0; i < 2800; i++) {
        const px = hash2(i * 1.13 + seedOffset, 3.7) * s;
        const py = hash2(5.9, i * 1.71 + seedOffset) * s;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.065)' : 'rgba(255,250,240,0.05)';
        ctx.fillRect(px, py, 2, 2);
      }
    },
    repeatX,
    repeatY,
    true
  );

  const bumpMap = createProceduralTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#383838';
      ctx.fillRect(0, 0, s, s);
      const rows = 8;
      const rowH = s / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 4;
        const offset = (r % 2) * (s / (cols * 2));
        for (let c = -1; c <= cols; c++) {
          const w = s / cols;
          const x = c * w + offset;
          const y = r * rowH;
          const shade = Math.floor(170 + hash2(c + r * 11, r + seedOffset) * 55);
          ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
          ctx.fillRect(x + 1.5, y + 1.5, w - 3, rowH - 3);
        }
      }
    },
    repeatX,
    repeatY,
    false
  );

  return { colorMap, bumpMap };
}

// Weathered architectural poured-concrete formwork texture for the Maglev lagoon viaduct & piers
function makeConcreteTextures(repeatX = 12, repeatY = 2) {
  const colorMap = createProceduralTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#9ea19d';
      ctx.fillRect(0, 0, s, s);
      // Subtle board-form panels & tie-rod dimples
      const panelW = s / 4;
      const panelH = s / 4;
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          const v = Math.floor(148 + (hash2(px * 7 + 3, py * 11 + 5) - 0.5) * 18);
          ctx.fillStyle = `rgb(${v},${v + 2},${v})`;
          ctx.fillRect(px * panelW + 1, py * panelH + 1, panelW - 2, panelH - 2);
          ctx.strokeStyle = 'rgba(42,46,48,0.22)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(px * panelW + 0.5, py * panelH + 0.5, panelW - 1, panelH - 1);
          // Formwork tie holes
          ctx.fillStyle = 'rgba(35,38,40,0.35)';
          ctx.beginPath();
          ctx.arc(px * panelW + panelW * 0.25, py * panelH + panelH * 0.5, 2.2, 0, Math.PI * 2);
          ctx.arc(px * panelW + panelW * 0.75, py * panelH + panelH * 0.5, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Subtle weathered rain streaks & aggregate speckle
      for (let i = 0; i < 3600; i++) {
        const x = hash2(i * 1.91, 2.13) * s;
        const y = hash2(7.31, i * 1.47) * s;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(28,32,34,0.08)' : 'rgba(245,246,242,0.06)';
        ctx.fillRect(x, y, 2, i % 9 === 0 ? 10 : 2);
      }
    },
    repeatX,
    repeatY,
    true
  );

  const bumpMap = createProceduralTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#828282';
      ctx.fillRect(0, 0, s, s);
      const panelW = s / 4;
      const panelH = s / 4;
      ctx.strokeStyle = '#484848';
      ctx.lineWidth = 1.5;
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          ctx.strokeRect(px * panelW, py * panelH, panelW, panelH);
        }
      }
      for (let i = 0; i < 2400; i++) {
        const x = hash2(i * 2.31, 4.19) * s;
        const y = hash2(9.11, i * 1.63) * s;
        const g = Math.floor(105 + hash2(i, 6.7) * 55);
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(x, y, 2, 2);
      }
    },
    repeatX,
    repeatY,
    false
  );

  return { colorMap, bumpMap };
}

// High-res seamless procedural rock/moss normalMap + roughnessMap for archipelago terrain
function makeTerrainDetailTextures() {
  if (typeof document === 'undefined') return { normalMap: null, roughnessMap: null };

  const size = 256;
  const heights = new Float32Array(size * size);

  // Seamless tileable multi-octave heightfield using periodic trig + hash harmonics
  for (let y = 0; y < size; y++) {
    const ty = (y / size) * Math.PI * 2.0;
    for (let x = 0; x < size; x++) {
      const tx = (x / size) * Math.PI * 2.0;
      // Seamless 4D torus-mapped value noise approximation
      let h = 0.0;
      h += Math.sin(tx * 3.0 + Math.cos(ty * 2.0) * 1.4) * 0.22;
      h += Math.cos(ty * 4.0 - Math.sin(tx * 3.0) * 1.2) * 0.18;
      h += Math.sin(tx * 7.0 + ty * 6.0 + Math.sin(ty * 5.0)) * 0.12;
      h += Math.cos(tx * 13.0 - ty * 11.0) * 0.07;
      h += (hash2(x, y) - 0.5) * 0.28;
      heights[y * size + x] = h;
    }
  }

  // Build RGB normal map from central differences
  const nCanvas = document.createElement('canvas');
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  // Build grayscale roughness map
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const strength = 2.6;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dX = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dY = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      const len = Math.hypot(dX, dY, 1.0);
      const nx = -dX / len;
      const ny = -dY / len;
      const nz = 1.0 / len;

      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;

      const rough = clamp(0.76 + heights[y * size + x] * 0.28, 0.52, 0.98);
      const rb = Math.round(rough * 255);
      rImg.data[idx] = rb;
      rImg.data[idx + 1] = rb;
      rImg.data[idx + 2] = rb;
      rImg.data[idx + 3] = 255;
    }
  }

  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(36, 36);
  normalMap.anisotropy = 4;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(36, 36);
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/**
 * Injects a physically-grounded wet-stone waterline darkening & gloss band (y = -0.45 .. +0.62m)
 * onto architectural seawalls, quays, basalt masonry, and viaduct lagoon piers.
 */
function applyWaterlineWetness(material, wetTopY = 0.62, wetRoughness = 0.64) {
  // Keep waterline roughness >= 0.62 to avoid harsh bumpy specular speckle along shorelines
  const safeWetRough = Math.max(wetRoughness, 0.62);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWetWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 wetWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wetWp = instanceMatrix * wetWp;
        #endif
        wetWp = modelMatrix * wetWp;
        vWetWorldPos = wetWp.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWetWorldPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float wetNoise = sin(vWetWorldPos.x * 1.4 + vWetWorldPos.z * 1.1) * 0.08 +
                         cos(vWetWorldPos.x * 3.1 - vWetWorldPos.z * 2.7) * 0.04;
        float wetMask = 1.0 - smoothstep(-0.35, ${wetTopY.toFixed(2)} + wetNoise, vWetWorldPos.y);
        // Darkened damp stone & subtle algae-mineral patina along the lagoon splash zone
        vec3 wetTint = mix(vec3(0.70, 0.72, 0.69), vec3(0.56, 0.60, 0.57), smoothstep(0.25, -0.35, vWetWorldPos.y));
        diffuseColor.rgb *= mix(vec3(1.0), wetTint, wetMask);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wetRMask = 1.0 - smoothstep(-0.35, ${(wetTopY + 0.06).toFixed(2)}, vWetWorldPos.y);
        roughnessFactor = max(mix(roughnessFactor, ${safeWetRough.toFixed(2)}, wetRMask * 0.85), 0.62);`
      );
  };
  material.customProgramCacheKey = () => `waterlineWet_${wetTopY}_${safeWetRough.toFixed(2)}`;
  return material;
}

// ---------------------------------------------------------------------------
// Baked Bathymetry Heightmap for Water Shader
// ---------------------------------------------------------------------------

function createBathymetryHeightMap(terrainSize, minY, maxY, resolution = 256) {
  const data = new Uint8Array(resolution * resolution * 4);
  for (let iz = 0; iz < resolution; iz++) {
    const v = iz / (resolution - 1);
    const wz = (v - 0.5) * terrainSize;
    for (let ix = 0; ix < resolution; ix++) {
      const u = ix / (resolution - 1);
      const wx = (u - 0.5) * terrainSize;
      let h = getGroundHeight(wx, wz);
      if (sdCauseway(wx, wz) <= 0.4) {
        h = -2.8;
      } else if (sdViaductCorridor(wx, wz, 1.8) <= 0.25) {
        h = getTerrainMeshHeight(wx, wz);
      }
      const norm = clamp((h - minY) / (maxY - minY), 0.0, 1.0);
      const byteVal = Math.round(norm * 255);
      const idx = (iz * resolution + ix) * 4;
      data[idx] = byteVal;
      data[idx + 1] = byteVal;
      data[idx + 2] = byteVal;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, resolution, resolution, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Sculpted Archipelago Terrain Mesh with Multi-Scale World-Space PBR Detail
// ---------------------------------------------------------------------------

function buildArchipelagoTerrain(terrainSize, segments, detailTextures) {
  const geo = new THREE.PlaneGeometry(terrainSize, terrainSize, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainMeshHeight(x, z);
    pos.setY(i, y);
  }
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  const cSeabed = new THREE.Color('#142428');
  const cWetBasalt = new THREE.Color('#252a2f');
  const cDryBasalt = new THREE.Color('#44484d');
  const cTravertine = new THREE.Color('#96856e');
  const cMoss = new THREE.Color('#3f5637');
  const cWarmGrass = new THREE.Color('#647448');
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm.getY(i);
    const slope = 1.0 - clamp(ny, 0.0, 1.0);
    const nVar = fbm2D(x * 0.06, z * 0.06, 3) * 0.5 + 0.5;

    if (y < -0.6) {
      tmp.copy(cSeabed).lerp(cWetBasalt, smoothstep(-3.8, -0.6, y));
    } else if (y < 0.65) {
      tmp.copy(cWetBasalt).lerp(cDryBasalt, smoothstep(-0.2, 0.65, y));
    } else {
      tmp.copy(cMoss).lerp(cWarmGrass, smoothstep(0.24, 0.80, nVar));
      const romaDist = Math.hypot(x + 4, z - 62);
      const parlDist = Math.hypot(x + 52, z + 56);
      const sensojiDist = Math.hypot(x - 62, z - 44);
      const limestoneInfluence = Math.max(
        1.0 - smoothstep(18, 48, romaDist),
        1.0 - smoothstep(28, 65, parlDist)
      );
      tmp.lerp(cTravertine, limestoneInfluence * (0.26 + 0.34 * slope));

      const sensojiMossInfluence = 1.0 - smoothstep(22, 54, sensojiDist);
      tmp.lerp(cMoss, sensojiMossInfluence * 0.42);

      const rockMask = smoothstep(0.12, 0.36, slope);
      const rockCol = cDryBasalt.clone().lerp(cTravertine, limestoneInfluence * 0.42);
      tmp.lerp(rockCol, rockMask);
    }

    const micro = (hash2(Math.floor(x * 0.5), Math.floor(z * 0.5)) - 0.5) * 0.045;
    colors[i * 3] = clamp(tmp.r + micro, 0, 1);
    colors[i * 3 + 1] = clamp(tmp.g + micro, 0, 1);
    colors[i * 3 + 2] = clamp(tmp.b + micro, 0, 1);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({
    name: 'ArchipelagoTerrainMat',
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.03,
    normalMap: detailTextures.normalMap || null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: detailTextures.roughnessMap || null
  });

  // World-space multi-scale PBR detail: stratified volcanic rock on steep slopes,
  // variegated olive/emerald moss on gentle slopes, crevice AO, & glistening wet-rock waterline!
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrWorldPos;
        varying vec3 vTerrWorldNorm;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vTerrWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrWorldPos;
        varying vec3 vTerrWorldNorm;

        float terrHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.53);
          return fract(p.x * p.y);
        }
        float terrNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(terrHash(i), terrHash(i + vec2(1.0, 0.0)), u.x),
            mix(terrHash(i + vec2(0.0, 1.0)), terrHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float terrFbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * terrNoise(p);
            p = r * p * 2.06 + vec2(4.1, -2.7);
            a *= 0.5;
          }
          return v;
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 wp = vTerrWorldPos;
        vec3 wn = normalize(vTerrWorldNorm);

        // Multi-scale organic breakup (eliminates clay smoothness)
        float macroVar = terrFbm(wp.xz * 0.055);
        float medVar = terrFbm(wp.xz * 0.24 + vec2(12.3, -7.1));
        float microGrain = terrNoise(wp.xz * 1.45);

        // Gentle slopes: rich variegated coastal olive/emerald moss & grass
        float grassMask = smoothstep(0.74, 0.88, wn.y) * smoothstep(0.42, 1.25, wp.y);
        vec3 deepMoss = vec3(0.11, 0.19, 0.09);
        vec3 sunlitOlive = vec3(0.24, 0.30, 0.14);
        vec3 meadowDetail = mix(deepMoss, sunlitOlive, clamp(macroVar * 0.68 + medVar * 0.42, 0.0, 1.0));
        meadowDetail *= (0.86 + 0.28 * microGrain);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, meadowDetail, 0.58), grassMask);

        // Steep slopes (normal.y < 0.80): stratified volcanic basalt rock & crevice AO
        float cliffMask = 1.0 - smoothstep(0.62, 0.84, wn.y);
        float strata = sin(wp.y * 4.2 + macroVar * 3.8 + medVar * 1.6) * 0.5 + 0.5;
        float crevice = smoothstep(0.22, 0.72, medVar) * (0.78 + 0.22 * strata);
        vec3 basaltDark = vec3(0.08, 0.09, 0.10);
        vec3 basaltLight = vec3(0.22, 0.23, 0.24);
        vec3 rockCol = mix(basaltDark, basaltLight, crevice) * (0.84 + 0.30 * microGrain);
        diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, cliffMask * 0.78);

        // Subtle dark volcanic crevice AO where cliffs meet level ground
        float baseCrevice = smoothstep(0.70, 0.92, wn.y) * (1.0 - smoothstep(0.50, 0.80, medVar));
        diffuseColor.rgb *= (1.0 - baseCrevice * 0.14);

        // Soft matte damp-rock waterline band (y = -0.35 .. +0.52m) with ZERO noisy specular speckle
        float wetJitter = (medVar - 0.5) * 0.12;
        float wetBand = 1.0 - smoothstep(-0.35, 0.52 + wetJitter, wp.y);
        vec3 wetStoneTint = mix(vec3(0.60, 0.62, 0.60), vec3(0.46, 0.49, 0.48), smoothstep(0.25, -0.35, wp.y));
        diffuseColor.rgb *= mix(vec3(1.0), wetStoneTint, wetBand);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // Smooth away high-frequency bump noise near the shoreline waterline so slopes never sparkle/speckle
        float shoreSmooth = 1.0 - smoothstep(0.05, 0.95, vTerrWorldPos.y);
        normal = normalize(mix(normal, nonPerturbedNormal, shoreSmooth * 0.72));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wetRoughMask = 1.0 - smoothstep(-0.35, 0.58, vTerrWorldPos.y);
        roughnessFactor = max(mix(roughnessFactor, 0.68, wetRoughMask * 0.85), 0.64);`
      );
  };
  mat.customProgramCacheKey = () => 'archipelagoTerrainPBR_v3';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ArchipelagoTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Bespoke Architectural Grounding Quays, Causeway, Terrace, Viaduct & Acropolis
// ---------------------------------------------------------------------------

function makeBatteredBoxGeometry(topW, topD, botW, botD, topY, botY) {
  const thw = topW * 0.5;
  const thd = topD * 0.5;
  const bhw = botW * 0.5;
  const bhd = botD * 0.5;

  const t0 = new THREE.Vector3(-thw, topY, -thd);
  const t1 = new THREE.Vector3(thw, topY, -thd);
  const t2 = new THREE.Vector3(thw, topY, thd);
  const t3 = new THREE.Vector3(-thw, topY, thd);

  const b0 = new THREE.Vector3(-bhw, botY, -bhd);
  const b1 = new THREE.Vector3(bhw, botY, -bhd);
  const b2 = new THREE.Vector3(bhw, botY, bhd);
  const b3 = new THREE.Vector3(-bhw, botY, bhd);

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nrm = new THREE.Vector3();

  function addQuad(a, b, c, d, uSpan, vSpan) {
    const base = positions.length / 3;
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    nrm.crossVectors(e1, e2).normalize();
    for (let k = 0; k < 4; k++) normals.push(nrm.x, nrm.y, nrm.z);
    uvs.push(0, 0, uSpan, 0, uSpan, vSpan, 0, vSpan);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const wallH = Math.abs(topY - botY);
  addQuad(t3, t2, t1, t0, topW * 0.08, topD * 0.08);
  addQuad(b3, b2, t2, t3, botW * 0.08, wallH * 0.16);
  addQuad(b1, b0, t0, t1, botW * 0.08, wallH * 0.16);
  addQuad(b2, b1, t1, t2, botD * 0.08, wallH * 0.16);
  addQuad(b0, b3, t3, t0, botD * 0.08, wallH * 0.16);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// Properly UV-tiled elliptical ashlar drum seawall (eliminates stretched CylinderGeometry UVs on Roma Acropolis)
function makeEllipticalSeawallDrum(rx, rz, topY, botY, segs = 56, batter = 1.03) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const h = topY - botY;
  // Approximate perimeter for clean ashlar aspect ratio
  const perim = Math.PI * (3 * (rx + rz) - Math.sqrt((3 * rx + rz) * (rx + 3 * rz)));
  const uRepeat = perim * 0.045;
  const vRepeat = h * 0.16;

  // 1. Vertical battered stone retaining wall ring
  const wallStart = 0;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = t * Math.PI * 2.0;
    const ca = Math.cos(a);
    const sa = Math.sin(a);

    const tx = ca * rx;
    const tz = sa * rz;
    const bx = ca * rx * batter;
    const bz = sa * rz * batter;

    // Outward ellipse normal
    const nx = ca / rx;
    const nz = sa / rz;
    const nLen = Math.hypot(nx, nz) || 1.0;

    positions.push(bx, botY, bz);
    normals.push(nx / nLen, 0.06, nz / nLen);
    uvs.push(t * uRepeat, 0);

    positions.push(tx, topY, tz);
    normals.push(nx / nLen, 0.06, nz / nLen);
    uvs.push(t * uRepeat, vRepeat);
  }

  for (let i = 0; i < segs; i++) {
    const i0 = wallStart + i * 2;
    const i1 = i0 + 1;
    const i2 = i0 + 2;
    const i3 = i0 + 3;
    // CCW outward winding
    indices.push(i0, i1, i2, i2, i1, i3);
  }

  // 2. Flat paved top cap (exact y = topY, planar world-scaled UVs)
  const capCenter = positions.length / 3;
  positions.push(0, topY, 0);
  normals.push(0, 1, 0);
  uvs.push(0, 0);

  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2.0;
    const tx = Math.cos(a) * rx;
    const tz = Math.sin(a) * rz;
    positions.push(tx, topY, tz);
    normals.push(0, 1, 0);
    uvs.push(tx * 0.045, tz * 0.045);
  }

  for (let i = 0; i < segs; i++) {
    // CCW looking down from +Y: center -> i+1 -> i (since angle increases from +X toward +Z)
    indices.push(capCenter, capCenter + 1 + i + 1, capCenter + 1 + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// Sculpted multi-lobed craggy volcanic basalt cliff rock mass (wraps Shinkansen tunnel portals organically)
function buildSculptedCliffMass(widthX, heightY, depthZ, seed = 1.0) {
  const geo = new THREE.IcosahedronGeometry(1.0, 3);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Flatten underside softly, sharpen upper volcanic ridges
    const n1 = fbm2D(x * 2.1 + seed * 3.7, z * 2.1 + y * 1.4 - seed, 4);
    const n2 = ridgedNoise2D(x * 3.4 - seed, z * 3.4 + y * 2.2, 3);
    const crag = 0.78 + n1 * 0.24 + n2 * 0.22;

    // Slight stratified step ledges horizontally
    const strata = 1.0 + Math.sin(y * 7.5 + n1 * 2.4) * 0.045;
    x *= widthX * 0.5 * crag * strata;
    z *= depthZ * 0.5 * crag * strata;
    y = y > 0 ? y * heightY * 0.62 * (0.82 + n2 * 0.28) : y * heightY * 0.38;

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Exact trapezoidal U-channel maglev guideway extrusion with crisp chamfered architectural bevels
function makeMaglevGuidewayGeometry(lengthX, inset = 0.0) {
  const yBot = 7.760 + inset;
  const yHaunch = 8.241;
  const yFloor = 8.722 - inset;
  const yTop = 8.962 - inset;
  const zBot = 0.641 - inset;
  const zOut = 1.082 - inset;
  const zIn = 0.922 + inset;
  const ch = 0.032; // crisp architectural edge chamfer

  const shape = new THREE.Shape();
  shape.moveTo(-zBot + ch, yBot);
  shape.lineTo(zBot - ch, yBot);
  shape.lineTo(zBot, yBot + ch);
  shape.lineTo(zOut, yHaunch);
  shape.lineTo(zOut, yTop - ch);
  shape.lineTo(zOut - ch, yTop);
  shape.lineTo(zIn + ch, yTop);
  shape.lineTo(zIn, yTop - ch);
  shape.lineTo(zIn, yFloor);
  shape.lineTo(-zIn, yFloor);
  shape.lineTo(-zIn, yTop - ch);
  shape.lineTo(-zIn - ch, yTop);
  shape.lineTo(-zOut + ch, yTop);
  shape.lineTo(-zOut, yTop - ch);
  shape.lineTo(-zOut, yHaunch);
  shape.lineTo(-zBot, yBot + ch);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: lengthX,
    bevelEnabled: false,
    steps: 1
  });
  geo.translate(0, 0, -lengthX * 0.5);
  geo.rotateY(Math.PI / 2);

  // Normalize extrusion UVs cleanly along girder length so concrete formwork panels tile crisply
  const uvAttr = geo.attributes.uv;
  const posAttr = geo.attributes.position;
  for (let i = 0; i < uvAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    uvAttr.setXY(i, px * 0.06, (py + pz * 0.5) * 0.22);
  }
  uvAttr.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildArchitecturalGrounding(materials) {
  const group = new THREE.Group();
  group.name = 'ArchitecturalGrounding';

  const {
    travertineMat,
    limestoneMat,
    basaltMat,
    cobbleMat,
    graniteMat,
    ishigakiMat,
    hinokiMat,
    mossMat,
    darkMetalMat,
    bollardGlowMat,
    lanternGlowMat,
    viaductConcreteMat,
    viaductSteelMat,
    viaductCoilMat,
    tunnelDarkMat,
    cliffBasaltMat
  } = materials;

  // --- 1. Országház Grand North-West Waterfront Limestone Quay (groundY = 2.2) ---
  {
    const h = WORLD_LAYOUT.heroes.find((it) => it.id === 'orszaghaz-parliament');
    const quay = new THREE.Group();
    quay.name = 'ParliamentLimestoneQuay';
    quay.position.set(h.position.x, 0, h.position.z);
    quay.rotation.y = h.yaw;

    const w = h.padRadiusX * 2.0; // 92m
    const d = h.padRadiusZ * 2.0; // 48m
    const topY = h.groundY; // 2.2
    const slabH = 5.8; // solid vertical seawall plunging from +2.2 down to -3.6

    // Main vertical limestone ashlar seawall & quay deck
    const mainSlab = new THREE.Mesh(new THREE.BoxGeometry(w, slabH, d), limestoneMat);
    mainSlab.position.set(0, topY - slabH * 0.5, 0);
    mainSlab.receiveShadow = true;
    mainSlab.castShadow = true;
    quay.add(mainSlab);

    // Extended solid vertical weathered stone waterfront embankment dropping straight into the lagoon (y = +0.90 .. -3.80)
    const lowerW = w + 4.4;
    const lowerD = d + 5.0;
    const lowerStep = new THREE.Mesh(new THREE.BoxGeometry(lowerW, 4.70, lowerD), basaltMat);
    lowerStep.position.set(0, 0.90 - 2.35, 1.7);
    lowerStep.receiveShadow = true;
    lowerStep.castShadow = true;
    quay.add(lowerStep);

    // Crisp carved stone coping ledge crowning the lower waterfront esplanade edge straight over the water
    const lowerFrontCoping = new THREE.Mesh(new THREE.BoxGeometry(lowerW + 0.35, 0.22, 0.72), travertineMat);
    lowerFrontCoping.position.set(0, 0.90 - 0.11, 1.7 + lowerD * 0.5 - 0.28);
    lowerFrontCoping.receiveShadow = true;
    quay.add(lowerFrontCoping);
    for (const side of [-1, 1]) {
      const lowerSideCoping = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, lowerD + 0.2), travertineMat);
      lowerSideCoping.position.set(side * (lowerW * 0.5 - 0.28), 0.90 - 0.11, 1.7);
      lowerSideCoping.receiveShadow = true;
      quay.add(lowerSideCoping);
    }

    // Carved coping cornice rim crowning all 4 quay edges (flush at topY)
    const frontCoping = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, 0.28, 1.15), travertineMat);
    frontCoping.position.set(0, topY - 0.14, d * 0.5 - 0.25);
    frontCoping.receiveShadow = true;
    quay.add(frontCoping);

    const backCoping = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, 0.28, 1.0), travertineMat);
    backCoping.position.set(0, topY - 0.14, -(d * 0.5 - 0.25));
    backCoping.receiveShadow = true;
    quay.add(backCoping);

    for (const side of [-1, 1]) {
      const sideCoping = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.28, d + 0.5), travertineMat);
      sideCoping.position.set(side * (w * 0.5 - 0.25), topY - 0.14, 0);
      sideCoping.receiveShadow = true;
      quay.add(sideCoping);
    }

    // Vertical limestone buttress pilasters rhythmically articulating the Danube waterfront seawall
    const pilasterGeo = new THREE.BoxGeometry(0.95, 2.2, 0.55);
    for (let px = -40; px <= 40; px += 10) {
      const pil = new THREE.Mesh(pilasterGeo, travertineMat);
      pil.position.set(px, topY - 1.15, d * 0.5 + 0.18);
      pil.castShadow = true;
      pil.receiveShadow = true;
      quay.add(pil);
    }

    // Ceremonial waterfront stairs descending from quay to lower water landing
    for (const sx of [-24, 24]) {
      for (let st = 0; st < 4; st++) {
        const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.32, 0.85), travertineMat);
        stepMesh.position.set(sx, topY - 0.22 - st * 0.34, d * 0.5 + 0.4 + st * 0.72);
        stepMesh.receiveShadow = true;
        stepMesh.castShadow = true;
        quay.add(stepMesh);
      }
    }

    // Quay stone lamps at outer quay corners (outside 82x36.6 building footprint)
    for (const lx of [-43.5, 43.5]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 2.4, 8), darkMetalMat);
      post.position.set(lx, topY + 1.2, d * 0.5 - 1.4);
      post.castShadow = true;
      quay.add(post);

      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), bollardGlowMat);
      lantern.position.set(lx, topY + 2.55, d * 0.5 - 1.4);
      quay.add(lantern);
    }

    group.add(quay);
  }

  // --- 2. Central Curved Stone Causeway Promenade for Pelican Cruiser (groundY = 1.6) ---
  {
    const cw = WORLD_LAYOUT.causewayGeometry;
    const causewayGroup = new THREE.Group();
    causewayGroup.name = 'CentralStoneCauseway';

    const segs = 56;
    const deckY = cw.groundY; // exact 1.600
    const deckThickness = 0.68; // soffit at y = 0.92
    const rInner = cw.radius - cw.halfWidth; // 30.2 (south edge)
    const rOuter = cw.radius + cw.halfWidth; // 37.8 (north lagoon edge)

    // Smooth continuous curved stone-paver deck with VERIFIED CCW outward normals on ALL 4 faces!
    // Top roadway lies at exact y = 1.600 with zero protruding piers or stepped slabs!
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    function pushQuad(a, b, c, d, n, uvScaleU = 1, uvScaleV = 1, u0 = 0, u1 = 1) {
      const base = positions.length / 3;
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
      for (let k = 0; k < 4; k++) normals.push(n.x, n.y, n.z);
      uvs.push(u0 * uvScaleU, 0, u0 * uvScaleU, uvScaleV, u1 * uvScaleU, uvScaleV, u1 * uvScaleU, 0);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }

    const up = new THREE.Vector3(0, 1, 0);
    const down = new THREE.Vector3(0, -1, 0);

    for (let i = 0; i < segs; i++) {
      const t0 = cw.thetaMin + (cw.thetaMax - cw.thetaMin) * (i / segs);
      const t1 = cw.thetaMin + (cw.thetaMax - cw.thetaMin) * ((i + 1) / segs);

      const pIn0Top = new THREE.Vector3(cw.centerX + rInner * Math.sin(t0), deckY, cw.centerZ - rInner * Math.cos(t0));
      const pOut0Top = new THREE.Vector3(cw.centerX + rOuter * Math.sin(t0), deckY, cw.centerZ - rOuter * Math.cos(t0));
      const pOut1Top = new THREE.Vector3(cw.centerX + rOuter * Math.sin(t1), deckY, cw.centerZ - rOuter * Math.cos(t1));
      const pIn1Top = new THREE.Vector3(cw.centerX + rInner * Math.sin(t1), deckY, cw.centerZ - rInner * Math.cos(t1));

      const pIn0Bot = pIn0Top.clone().setY(deckY - deckThickness);
      const pOut0Bot = pOut0Top.clone().setY(deckY - deckThickness);
      const pOut1Bot = pOut1Top.clone().setY(deckY - deckThickness);
      const pIn1Bot = pIn1Top.clone().setY(deckY - deckThickness);

      const u0 = (i / segs) * 16.0;
      const u1 = ((i + 1) / segs) * 16.0;

      // 1. Top paved cobble roadway: CCW facing +Y ((pIn0-pOut0) x (pIn1-pOut0) = (+Z) x (+X,+Z) = +Y!)
      pushQuad(pOut0Top, pIn0Top, pIn1Top, pOut1Top, up, 1.0, 2.2, u0, u1);
      // 2. Underside soffit: CCW facing -Y
      pushQuad(pOut0Bot, pOut1Bot, pIn1Bot, pIn0Bot, down, 1.0, 2.2, u0, u1);

      const midT = (t0 + t1) * 0.5;
      const nOut = new THREE.Vector3(Math.sin(midT), 0, -Math.cos(midT));
      const nIn = nOut.clone().negate();

      // 3. North outer fascia wall: CCW facing nOut (-Z at t=0)
      pushQuad(pOut1Bot, pOut1Top, pOut0Top, pOut0Bot, nOut, 1.0, 0.35, u0, u1);
      // 4. South inner fascia wall: CCW facing nIn (+Z at t=0)
      pushQuad(pIn0Bot, pIn0Top, pIn1Top, pIn1Bot, nIn, 1.0, 0.35, u0, u1);
    }

    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    deckGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    deckGeo.setIndex(indices);

    const deckMesh = new THREE.Mesh(deckGeo, cobbleMat);
    deckMesh.name = 'CausewayDeck';
    deckMesh.receiveShadow = true;
    deckMesh.castShadow = true;
    causewayGroup.add(deckMesh);

    // Carved basalt bridge piers strictly RECESSED below deck soffit (top at y = 0.96 <= 1.50, plunges to -3.6)
    const pierCount = 9;
    const pierTopY = deckY - deckThickness + 0.04; // 0.96m (safely 0.64m BELOW roadway y=1.60!)
    const pierBotY = -3.6;
    const pierH = pierTopY - pierBotY;
    const pierGeo = makeBatteredBoxGeometry(
      1.75,
      cw.halfWidth * 1.92,
      2.35,
      cw.halfWidth * 2.18,
      pierTopY,
      pierBotY
    );
    for (let i = 0; i < pierCount; i++) {
      const th = cw.thetaMin + (cw.thetaMax - cw.thetaMin) * ((i + 0.5) / pierCount);
      const px = cw.centerX + cw.radius * Math.sin(th);
      const pz = cw.centerZ - cw.radius * Math.cos(th);
      const pier = new THREE.Mesh(pierGeo, basaltMat);
      pier.position.set(px, 0, pz);
      pier.rotation.y = -th;
      pier.receiveShadow = true;
      pier.castShadow = true;
      causewayGroup.add(pier);
    }

    // Low carved travertine stone curbs & parapets framing north & south edges cleanly
    const parapetH = 0.44;
    const parapetW = 0.34;
    const paraSegs = 32;
    for (const sideR of [rInner + 0.17, rOuter - 0.17]) {
      const segLen = ((cw.thetaMax - cw.thetaMin) * sideR) / paraSegs + 0.06;
      const paraGeo = new THREE.BoxGeometry(segLen, parapetH, parapetW);
      const capGeo = new THREE.BoxGeometry(segLen + 0.02, 0.08, parapetW + 0.08);
      for (let i = 0; i < paraSegs; i++) {
        const th = cw.thetaMin + (cw.thetaMax - cw.thetaMin) * ((i + 0.5) / paraSegs);
        const px = cw.centerX + sideR * Math.sin(th);
        const pz = cw.centerZ - sideR * Math.cos(th);
        const para = new THREE.Mesh(paraGeo, travertineMat);
        para.position.set(px, deckY + parapetH * 0.5, pz);
        para.rotation.y = -th;
        para.castShadow = true;
        para.receiveShadow = true;
        causewayGroup.add(para);

        const cap = new THREE.Mesh(capGeo, limestoneMat);
        cap.position.set(px, deckY + parapetH + 0.04, pz);
        cap.rotation.y = -th;
        cap.receiveShadow = true;
        causewayGroup.add(cap);
      }
    }

    // Warm glowing brass promenade bollards (emissiveIntensity = 1.55 for soft golden glow)
    const bollardThetas = [-0.92, -0.64, -0.36, 0.36, 0.64, 0.92];
    const bBaseGeo = new THREE.CylinderGeometry(0.13, 0.17, 0.78, 12);
    const bCapGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.07, 12);
    const bGlowGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.22, 12);

    for (const th of bollardThetas) {
      for (const sideR of [rInner + 0.2, rOuter - 0.2]) {
        const bx = cw.centerX + sideR * Math.sin(th);
        const bz = cw.centerZ - sideR * Math.cos(th);

        const post = new THREE.Mesh(bBaseGeo, darkMetalMat);
        post.position.set(bx, deckY + 0.39, bz);
        post.castShadow = true;
        causewayGroup.add(post);

        const glow = new THREE.Mesh(bGlowGeo, bollardGlowMat);
        glow.position.set(bx, deckY + 0.88, bz);
        causewayGroup.add(glow);

        const cap = new THREE.Mesh(bCapGeo, darkMetalMat);
        cap.position.set(bx, deckY + 1.02, bz);
        causewayGroup.add(cap);
      }
    }

    // Two circular stone turnaround roundels at east & west ends (exact top y = 1.600)
    const roundelGeo = makeEllipticalSeawallDrum(6.8, 6.8, deckY, -3.4, 36, 1.04);
    const roundelRimGeo = new THREE.TorusGeometry(6.62, 0.20, 10, 36);
    roundelRimGeo.rotateX(Math.PI / 2);

    for (const rnd of cw.roundels) {
      const cyl = new THREE.Mesh(roundelGeo, cobbleMat);
      cyl.position.set(rnd.x, 0, rnd.z);
      cyl.receiveShadow = true;
      cyl.castShadow = true;
      causewayGroup.add(cyl);

      const basePlinth = new THREE.Mesh(
        makeEllipticalSeawallDrum(7.3, 7.3, 0.55, -3.6, 32, 1.06),
        basaltMat
      );
      basePlinth.position.set(rnd.x, 0, rnd.z);
      basePlinth.receiveShadow = true;
      causewayGroup.add(basePlinth);

      const rim = new THREE.Mesh(roundelRimGeo, travertineMat);
      rim.position.set(rnd.x, deckY + 0.12, rnd.z);
      rim.receiveShadow = true;
      causewayGroup.add(rim);
    }

    group.add(causewayGroup);
  }

  // --- 3. Sensō-ji Traditional Japanese Granite & Moss Temple Sanctuary Terrace (groundY = 2.4) ---
  {
    const h = WORLD_LAYOUT.heroes.find((it) => it.id === 'sensoji-temple');
    const sanctuary = new THREE.Group();
    sanctuary.name = 'SensojiSanctuaryTerrace';
    sanctuary.position.set(h.position.x, 0, h.position.z);
    sanctuary.rotation.y = h.yaw;

    const w = h.padRadiusX * 2.0; // 48m
    const d = h.padRadiusZ * 2.0; // 44m
    const topY = h.groundY; // 2.4

    // Main Mikage-ishi weathered granite sanctuary plaza slab (exact flat top y = 2.400)
    const topSlab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.72, d), graniteMat);
    topSlab.position.set(0, topY - 0.36, 0);
    topSlab.receiveShadow = true;
    topSlab.castShadow = true;
    sanctuary.add(topSlab);

    // Crisp carved granite perimeter coping ledge crowning the battered ishigaki seawall
    for (const side of [-1, 1]) {
      const copingZ = new THREE.Mesh(new THREE.BoxGeometry(w + 0.65, 0.26, 0.65), graniteMat);
      copingZ.position.set(0, topY - 0.13, side * (d * 0.5 - 0.1));
      copingZ.receiveShadow = true;
      sanctuary.add(copingZ);

      const copingX = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.26, d + 0.65), graniteMat);
      copingX.position.set(side * (w * 0.5 - 0.1), topY - 0.13, 0);
      copingX.receiveShadow = true;
      sanctuary.add(copingX);
    }

    // Upper battered Japanese ishigaki stone retaining seawall
    const upperWallGeo = makeBatteredBoxGeometry(w + 0.35, d + 0.35, w + 3.0, d + 3.0, topY - 0.22, 0.45);
    const upperWall = new THREE.Mesh(upperWallGeo, ishigakiMat);
    upperWall.receiveShadow = true;
    upperWall.castShadow = true;
    sanctuary.add(upperWall);

    // Lower wet-stone foundation seawall plunging smoothly to seabed (-3.6m)
    const lowerWallGeo = makeBatteredBoxGeometry(w + 3.4, d + 3.4, w + 6.2, d + 6.2, 0.62, -3.6);
    const lowerWall = new THREE.Mesh(lowerWallGeo, basaltMat);
    lowerWall.receiveShadow = true;
    lowerWall.castShadow = true;
    sanctuary.add(lowerWall);

    // Velvety moss cushions crowning the stone ishigaki shoulder ledges
    const mossStrips = [
      { x: 0, z: d * 0.5 + 1.55, sx: w + 1.2, sz: 1.15 },
      { x: 0, z: -(d * 0.5 + 1.55), sx: w + 1.2, sz: 1.15 },
      { x: w * 0.5 + 1.55, z: 0, sx: 1.15, sz: d + 1.2 }
    ];
    for (const ms of mossStrips) {
      const mStrip = new THREE.Mesh(new THREE.BoxGeometry(ms.sx, 0.24, ms.sz), mossMat);
      mStrip.position.set(ms.x, 0.68, ms.z);
      mStrip.receiveShadow = true;
      sanctuary.add(mStrip);
    }

    // Broad ceremonial granite steps descending the lagoon-facing -X face
    const stairCenterZ = -2.0;
    const stairWidth = 10.8;
    const stepCount = 6;
    for (let st = 0; st < stepCount; st++) {
      const stepY = topY - 0.16 - st * 0.32;
      const stepX = -(w * 0.5 + 0.38 + st * 0.52);
      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.32, stairWidth), graniteMat);
      stepMesh.position.set(stepX, stepY, stairCenterZ);
      stepMesh.receiveShadow = true;
      stepMesh.castShadow = true;
      sanctuary.add(stepMesh);
    }

    // Stepped granite cheek walls & traditional hexagonal tōrō stone lanterns (ZERO ConeGeometry!)
    for (const side of [-1, 1]) {
      const cheekZ = stairCenterZ + side * (stairWidth * 0.5 + 0.55);
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.9, 0.95), ishigakiMat);
      cheek.position.set(-(w * 0.5 + 1.6), 1.35, cheekZ);
      cheek.receiveShadow = true;
      cheek.castShadow = true;
      sanctuary.add(cheek);

      const lx = -(w * 0.5 + 0.42);
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.72, 6), graniteMat);
      ped.position.set(lx, topY + 0.36, cheekZ);
      ped.castShadow = true;
      sanctuary.add(ped);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 0.85, 8), graniteMat);
      post.position.set(lx, topY + 1.12, cheekZ);
      post.castShadow = true;
      sanctuary.add(post);

      const firebox = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.42, 6), lanternGlowMat);
      firebox.position.set(lx, topY + 1.72, cheekZ);
      sanctuary.add(firebox);

      // Carved hexagonal kasa pagoda lantern roof (flared CylinderGeometry + lotus hōju jewel cap)
      const kasaLower = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.58, 0.22, 6), ishigakiMat);
      kasaLower.position.set(lx, topY + 2.02, cheekZ);
      kasaLower.castShadow = true;
      sanctuary.add(kasaLower);

      const kasaUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.24, 0.16, 6), ishigakiMat);
      kasaUpper.position.set(lx, topY + 2.20, cheekZ);
      kasaUpper.castShadow = true;
      sanctuary.add(kasaUpper);
    }

    // Tranquil Hinoki Cedar & Stone Boat Landing at water's edge
    const landingW = 3.2;
    const landingD = 12.6;
    const landingX = -(w * 0.5 + 3.1 + landingW * 0.5);
    const landingY = 0.42;

    const stoneQuayBase = new THREE.Mesh(new THREE.BoxGeometry(landingW + 0.4, 0.32, landingD + 0.4), graniteMat);
    stoneQuayBase.position.set(landingX + 0.35, landingY - 0.24, stairCenterZ);
    stoneQuayBase.receiveShadow = true;
    stoneQuayBase.castShadow = true;
    sanctuary.add(stoneQuayBase);

    const plankCount = 9;
    const plankGeo = new THREE.BoxGeometry(landingW / plankCount - 0.04, 0.12, landingD);
    for (let p = 0; p < plankCount; p++) {
      const px = landingX - landingW * 0.5 + (p + 0.5) * (landingW / plankCount);
      const plank = new THREE.Mesh(plankGeo, hinokiMat);
      plank.position.set(px, landingY, stairCenterZ);
      plank.receiveShadow = true;
      plank.castShadow = true;
      sanctuary.add(plank);
    }

    const pilingGeo = new THREE.CylinderGeometry(0.14, 0.16, 4.4, 8);
    for (const pz of [-5.6, -2.0, 2.0, 5.6]) {
      for (const pxOff of [-landingW * 0.42, landingW * 0.36]) {
        const piling = new THREE.Mesh(pilingGeo, darkMetalMat);
        piling.position.set(landingX + pxOff, landingY - 1.85, stairCenterZ + pz);
        piling.castShadow = true;
        sanctuary.add(piling);
      }
    }

    group.add(sanctuary);
  }

  // --- 4. Emerald Valley Solarpunk Coastal Terrace with Vertical Seawalls (groundY = 3.2) ---
  {
    const h = WORLD_LAYOUT.heroes.find((it) => it.id === 'emerald-valley-station');
    const ridge = new THREE.Group();
    ridge.name = 'EmeraldValleyTerrace';
    ridge.position.set(h.position.x, 0, h.position.z);
    ridge.rotation.y = h.yaw;

    const w = h.padRadiusX * 2.0; // 94m
    const d = h.padRadiusZ * 2.0; // 48m
    const topY = h.groundY; // 3.2
    const slabH = 6.8; // solid vertical seawall from +3.2 down to -3.6

    // Main weathered limestone/ashlar coastal retaining seawall
    const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(w, slabH, d), limestoneMat);
    mainDeck.position.set(0, topY - slabH * 0.5, 0);
    mainDeck.receiveShadow = true;
    mainDeck.castShadow = true;
    ridge.add(mainDeck);

    // Projecting carved stone coping cornice along all 4 seawall rims (flush at topY = 3.200)
    for (const side of [-1, 1]) {
      const cZ = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.32, 1.05), travertineMat);
      cZ.position.set(0, topY - 0.16, side * (d * 0.5 - 0.25));
      cZ.receiveShadow = true;
      ridge.add(cZ);

      const cX = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.32, d + 0.6), travertineMat);
      cX.position.set(side * (w * 0.5 - 0.25), topY - 0.16, 0);
      cX.receiveShadow = true;
      ridge.add(cX);
    }

    // Architectural vertical seawall buttresses articulating the lagoon-facing +Z seawall
    const buttressGeo = new THREE.BoxGeometry(1.15, 2.5, 0.72);
    for (let bx = -42; bx <= 42; bx += 12) {
      const buttress = new THREE.Mesh(buttressGeo, graniteMat);
      buttress.position.set(bx, topY - 1.35, d * 0.5 + 0.22);
      buttress.castShadow = true;
      buttress.receiveShadow = true;
      ridge.add(buttress);
    }

    // Extended lower terraced basalt coastal esplanade & vertical seawall dropping straight to y = -3.8m
    // Extended +2.0m outward on the lagoon-facing front (+Z) and wrapped solidly along both +-X flanks
    const lowerW = w + 5.6;
    const lowerFrontD = 8.4;
    const lowerFrontZ = d * 0.5 + 3.4;
    const lowerTerrace = new THREE.Mesh(new THREE.BoxGeometry(lowerW, 5.2, lowerFrontD), basaltMat);
    lowerTerrace.position.set(0, 1.4 - 2.6, lowerFrontZ);
    lowerTerrace.receiveShadow = true;
    lowerTerrace.castShadow = true;
    ridge.add(lowerTerrace);

    const esplanadeCoping = new THREE.Mesh(new THREE.BoxGeometry(lowerW + 0.35, 0.22, 0.78), travertineMat);
    esplanadeCoping.position.set(0, 1.4 - 0.11, lowerFrontZ + lowerFrontD * 0.5 - 0.32);
    esplanadeCoping.receiveShadow = true;
    ridge.add(esplanadeCoping);

    // Vertical weathered granite/basalt flank embankments wrapping +-X seawalls straight into the lagoon
    const flankD = d + 7.6;
    const flankZ = 3.8;
    for (const side of [-1, 1]) {
      const flankWall = new THREE.Mesh(new THREE.BoxGeometry(3.0, 5.2, flankD), basaltMat);
      flankWall.position.set(side * (w * 0.5 + 1.3), 1.4 - 2.6, flankZ);
      flankWall.receiveShadow = true;
      flankWall.castShadow = true;
      ridge.add(flankWall);

      const flankCoping = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.22, flankD + 0.15), travertineMat);
      flankCoping.position.set(side * (w * 0.5 + 2.5), 1.4 - 0.11, flankZ);
      flankCoping.receiveShadow = true;
      ridge.add(flankCoping);
    }

    group.add(ridge);
  }

  // --- 4b. Elevated Dual-Track Maglev Lagoon Viaduct & Buried Volcanic Cliff Tunnel Portals ---
  {
    const vs = VIADUCT_SPEC;
    const viaduct = new THREE.Group();
    viaduct.name = 'ElevatedMaglevLagoonViaduct';
    viaduct.position.set(vs.origin[0], 0, vs.origin[2]);
    viaduct.rotation.y = vs.yaw;

    const zNorth = vs.northTrackOffsetZ ?? -9.8893;
    const zSouth = vs.southTrackOffsetZ ?? 9.3443;
    const westEdge = vs.stationWestEdgeS ?? -46.12;
    const eastEdge = vs.stationEastEdgeS ?? 45.24;

    // Main open-water lagoon girders ending flush at station edge + seamless +4.2m docking bay overlap sleeve!
    const westMinS = -142.0;
    const westMaxS = westEdge + 0.08;
    const westLen = westMaxS - westMinS;
    const westMidS = (westMinS + westMaxS) * 0.5;

    const eastMinS = eastEdge - 0.08;
    const eastMaxS = 122.0;
    const eastLen = eastMaxS - eastMinS;
    const eastMidS = (eastMinS + eastMaxS) * 0.5;

    // Seamless +4.2m station-bay docking extension sleeve (0.008m inset -> zero gap & zero Z-fighting!)
    const dockOverlapLen = 4.2;
    const westDockMidS = westEdge + dockOverlapLen * 0.5;
    const eastDockMidS = eastEdge - dockOverlapLen * 0.5;

    const westGuidewayGeo = makeMaglevGuidewayGeometry(westLen, 0.0);
    const eastGuidewayGeo = makeMaglevGuidewayGeometry(eastLen, 0.0);
    const dockSleeveGeo = makeMaglevGuidewayGeometry(dockOverlapLen, 0.008);

    const statorW = 0.62;
    const statorH = 0.065;
    const statorY = 8.722 + statorH * 0.5;
    const coilH = 0.14;
    const coilThick = 0.045;
    const coilY = 8.84;

    for (const zTrack of [zNorth, zSouth]) {
      // West open-water lagoon span guideway
      const westDeck = new THREE.Mesh(westGuidewayGeo, viaductConcreteMat);
      westDeck.position.set(westMidS, 0, zTrack);
      westDeck.castShadow = true;
      westDeck.receiveShadow = true;
      viaduct.add(westDeck);

      // Seamless +4.2m docking sleeve bridging flush into Emerald Valley Station platform bay
      const westDock = new THREE.Mesh(dockSleeveGeo, viaductConcreteMat);
      westDock.position.set(westDockMidS, 0, zTrack);
      westDock.castShadow = true;
      westDock.receiveShadow = true;
      viaduct.add(westDock);

      // East coastal cove & mountain approach guideway
      const eastDeck = new THREE.Mesh(eastGuidewayGeo, viaductConcreteMat);
      eastDeck.position.set(eastMidS, 0, zTrack);
      eastDeck.castShadow = true;
      eastDeck.receiveShadow = true;
      viaduct.add(eastDeck);

      const eastDock = new THREE.Mesh(dockSleeveGeo, viaductConcreteMat);
      eastDock.position.set(eastDockMidS, 0, zTrack);
      eastDock.castShadow = true;
      eastDock.receiveShadow = true;
      viaduct.add(eastDock);

      // Center brushed-steel linear-motor stator strip & inner wall superconducting coils on both arms
      for (const [midS, len] of [
        [(westMinS + westEdge + dockOverlapLen) * 0.5, westEdge + dockOverlapLen - westMinS],
        [(eastEdge - dockOverlapLen + eastMaxS) * 0.5, eastMaxS - (eastEdge - dockOverlapLen)]
      ]) {
        const stator = new THREE.Mesh(new THREE.BoxGeometry(len, statorH, statorW), viaductSteelMat);
        stator.position.set(midS, statorY, zTrack);
        stator.receiveShadow = true;
        viaduct.add(stator);

        for (const side of [-1, 1]) {
          const coil = new THREE.Mesh(new THREE.BoxGeometry(len, coilH, coilThick), viaductCoilMat);
          coil.position.set(midS, coilY, zTrack + side * (0.922 - coilThick * 0.5));
          viaduct.add(coil);
        }

        // Crisp dark-steel haunch soffit stringer line
        const soffitTrim = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 1.28), viaductSteelMat);
        soffitTrim.position.set(midS, 7.70, zTrack);
        soffitTrim.castShadow = true;
        viaduct.add(soffitTrim);
      }
    }

    // Sculpted tapered architectural viaduct water/land pier with wet-line cutwater collar
    const soffitY = vs.guidewaySoffitY ?? 7.76;
    const pierFootY = -5.5;

    function addViaductPier(sPos, zTrack, isAbutment = false) {
      const pierGroup = new THREE.Group();
      pierGroup.position.set(sPos, 0, zTrack);

      // Flared hammerhead pier cap receiving the U-channel soffit
      const capGeo = makeBatteredBoxGeometry(1.52, 2.12, 1.08, 1.48, soffitY + 0.02, soffitY - 0.62);
      const cap = new THREE.Mesh(capGeo, viaductConcreteMat);
      cap.castShadow = true;
      cap.receiveShadow = true;
      pierGroup.add(cap);

      // Dark elastomeric steel bearing neck
      const bearing = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 1.58), viaductSteelMat);
      bearing.position.y = soffitY - 0.64;
      pierGroup.add(bearing);

      // Tapered concrete blade shaft plunging cleanly through waterline to seabed (-5.5m)
      const shaftGeo = makeBatteredBoxGeometry(
        isAbutment ? 1.15 : 0.96,
        isAbutment ? 1.56 : 1.38,
        isAbutment ? 1.58 : 1.42,
        isAbutment ? 2.08 : 1.92,
        soffitY - 0.68,
        pierFootY
      );
      const shaft = new THREE.Mesh(shaftGeo, viaductConcreteMat);
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      pierGroup.add(shaft);

      // Darkened wet-line octagonal basalt cutwater caisson collar (y = -1.45 .. +0.65m, low roughness via wet shader)
      const caisson = new THREE.Mesh(new THREE.CylinderGeometry(1.14, 1.34, 2.1, 8), basaltMat);
      caisson.scale.set(0.88, 1.0, 1.14);
      caisson.position.y = -0.40;
      caisson.castShadow = true;
      caisson.receiveShadow = true;
      pierGroup.add(caisson);

      // Crisp bevel collar ring crowning the cutwater caisson right above the splash line
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.16, 0.16, 8), viaductSteelMat);
      collar.scale.set(0.88, 1.0, 1.14);
      collar.position.y = 0.68;
      pierGroup.add(collar);

      viaduct.add(pierGroup);
    }

    // Station-bay docking abutment piers right at the west/east station transitions
    addViaductPier(westEdge - 0.4, zNorth, true);
    addViaductPier(westEdge - 0.4, zSouth, true);
    addViaductPier(eastEdge + 0.4, zNorth, true);
    addViaductPier(eastEdge + 0.4, zSouth, true);

    // North Track open-water lagoon piers
    for (const sp of [-58, -71, -84, -98, -112, -126]) {
      addViaductPier(sp, zNorth);
    }
    // South Track open-water lagoon piers (42m clear-span arch between -84 and -126!)
    for (const sp of [-58, -71, -84, -126]) {
      addViaductPier(sp, zSouth);
    }
    // Eastward coastal cove piers
    for (const sp of [58, 72, 86, 100]) {
      addViaductPier(sp, zNorth);
      addViaductPier(sp, zSouth);
    }

    // Graceful 42m clear-span arched steel-and-concrete signature bridge on South Track (s = -84 to -126)
    {
      const sA = -126.0;
      const sB = -84.0;
      const spanLen = sB - sA;
      const spanMid = (sA + sB) * 0.5;
      const archSegs = 16;
      const archCrownY = soffitY - 0.35;
      const archSpringY = 2.6;

      for (const ribSide of [-0.62, 0.62]) {
        for (let i = 0; i < archSegs; i++) {
          const u0 = (i / archSegs) * 2.0 - 1.0;
          const u1 = ((i + 1) / archSegs) * 2.0 - 1.0;
          const x0 = spanMid + u0 * (spanLen * 0.5);
          const x1 = spanMid + u1 * (spanLen * 0.5);
          const y0 = archCrownY - (archCrownY - archSpringY) * u0 * u0;
          const y1 = archCrownY - (archCrownY - archSpringY) * u1 * u1;

          const segLen = Math.hypot(x1 - x0, y1 - y0) + 0.08;
          const rib = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.42, 0.28), viaductSteelMat);
          rib.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, zSouth + ribSide);
          rib.rotation.z = Math.atan2(y1 - y0, x1 - x0);
          rib.castShadow = true;
          rib.receiveShadow = true;
          viaduct.add(rib);

          if (i > 0 && i < archSegs && i % 2 === 0) {
            const strutH = soffitY - y0;
            if (strutH > 0.45) {
              const strut = new THREE.Mesh(new THREE.BoxGeometry(0.24, strutH, 0.24), viaductSteelMat);
              strut.position.set(x0, y0 + strutH * 0.5, zSouth + ribSide);
              strut.castShadow = true;
              viaduct.add(strut);
            }
          }
        }
      }
    }

    // Compact dark-basalt aerodynamic twin-bore tunnel portal BURIED cleanly inside a sculpted rocky cliff headland!
    // (Zero blocky grey concrete box sticking out behind Parliament's spires or Emerald Valley!)
    function addTwinTunnelPortalInCliff(portalS, faceDir, cliffSeed) {
      const portalGroup = new THREE.Group();
      portalGroup.position.set(portalS, 0, (zNorth + zSouth) * 0.5);

      const zMid = (zNorth + zSouth) * 0.5;
      const boreSpanZ = Math.abs(zSouth - zNorth);

      // Multi-lobed sculpted dark-basalt volcanic rocky cliff enveloping the back, flanks & crown of the portal
      // Carefully leaves the front portal mouths (+faceDir) 100% unobstructed for both gliding maglev tracks!
      const cliffLobes = [
        // Main rocky cliff mass behind the tunnel mouths
        { x: -faceDir * 12.5, y: 7.5, z: 0.0, sx: 22, sy: 21, sz: boreSpanZ + 22, s: cliffSeed },
        // Upper rugged volcanic ridge crowning cleanly over the tunnel hoods (y >= 12.2m)
        { x: -faceDir * 5.2, y: 15.2, z: -2.0, sx: 15, sy: 9.5, sz: boreSpanZ + 15, s: cliffSeed + 2.3 },
        // Flanking rocky headland shoulders plunging into the lagoon
        { x: -faceDir * 3.8, y: 6.2, z: -(boreSpanZ * 0.5 + 7.2), sx: 16, sy: 18, sz: 14, s: cliffSeed + 5.1 },
        { x: -faceDir * 3.8, y: 5.8, z: boreSpanZ * 0.5 + 7.2, sx: 16, sy: 17, sz: 14, s: cliffSeed + 8.4 },
        // Central rock pier spine separating North & South tunnel mouths organically
        { x: -faceDir * 3.2, y: 6.0, z: 0.0, sx: 11, sy: 17, sz: boreSpanZ - 6.8, s: cliffSeed + 11.2 }
      ];

      for (const lb of cliffLobes) {
        const cliffGeo = buildSculptedCliffMass(lb.sx, lb.sy, lb.sz, lb.s);
        const cliffMesh = new THREE.Mesh(cliffGeo, cliffBasaltMat);
        cliffMesh.position.set(lb.x, lb.y, lb.z);
        cliffMesh.castShadow = true;
        cliffMesh.receiveShadow = true;
        portalGroup.add(cliffMesh);
      }

      // Sleek low-profile dark-basalt aerodynamic Shinkansen portal hoods nestled directly into the rock cliff
      for (const zLocal of [zNorth - zMid, zSouth - zMid]) {
        const hoodLen = 4.6;
        const boreW = 3.25;
        const boreH = 3.45;
        const boreCenterY = 9.75;

        // Compact dark-stone portal arch crown
        const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(hoodLen, 0.52, boreW + 1.0), basaltMat);
        hoodTop.position.set(faceDir * (hoodLen * 0.28), boreCenterY + boreH * 0.5 + 0.24, zLocal);
        hoodTop.castShadow = true;
        hoodTop.receiveShadow = true;
        portalGroup.add(hoodTop);

        // Portal cheeks framing each bore
        for (const sSide of [-1, 1]) {
          const cheek = new THREE.Mesh(new THREE.BoxGeometry(hoodLen, boreH + 1.4, 0.55), basaltMat);
          cheek.position.set(faceDir * (hoodLen * 0.28), boreCenterY - 0.15, zLocal + sSide * (boreW * 0.5 + 0.26));
          cheek.castShadow = true;
          cheek.receiveShadow = true;
          portalGroup.add(cheek);
        }

        // Pitch-black recessed tunnel mouth interior (zero Z-fighting, train glides smoothly from darkness!)
        const darkBore = new THREE.Mesh(new THREE.BoxGeometry(10.5, boreH + 0.3, boreW), tunnelDarkMat);
        darkBore.position.set(-faceDir * 5.2, boreCenterY, zLocal);
        portalGroup.add(darkBore);

        // Subtle warm amber safety beacon on bore crown
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.58), bollardGlowMat);
        beacon.position.set(faceDir * (hoodLen * 0.76), boreCenterY + boreH * 0.5 + 0.24, zLocal);
        portalGroup.add(beacon);
      }

      viaduct.add(portalGroup);
    }

    // West Basalt Cliff Portal (s = -132, buried inside rocky volcanic headland behind Parliament)
    addTwinTunnelPortalInCliff(-132.0, 1, 3.1);
    // East Basalt Mountain Portal (s = +110, buried inside volcanic massif east of Emerald Valley)
    addTwinTunnelPortalInCliff(110.0, -1, 14.7);

    group.add(viaduct);
  }

  // --- 5. Roma Aeterna Sunlit Travertine Acropolis Bluff with Vertical Ashlar Seawalls (groundY = 4.2) ---
  {
    const h = WORLD_LAYOUT.heroes.find((it) => it.id === 'roma-aeterna-colosseum');
    const acrop = new THREE.Group();
    acrop.name = 'RomaTravertineAcropolis';
    acrop.position.set(h.position.x, 0, h.position.z);
    acrop.rotation.y = h.yaw;

    const topY = h.groundY; // 4.2

    // Upper paved travertine forum plateau & vertical ashlar retaining wall (exact top y = 4.200)
    const upperDrum = new THREE.Mesh(
      makeEllipticalSeawallDrum(h.padRadiusX, h.padRadiusZ, topY, 1.85, 64, 1.025),
      travertineMat
    );
    upperDrum.receiveShadow = true;
    upperDrum.castShadow = true;
    acrop.add(upperDrum);

    // Projecting carved travertine coping ring crowning the upper forum rim
    const copingRing = new THREE.Mesh(
      makeEllipticalSeawallDrum(h.padRadiusX + 0.35, h.padRadiusZ + 0.35, topY - 0.02, topY - 0.34, 64, 1.0),
      limestoneMat
    );
    copingRing.receiveShadow = true;
    acrop.add(copingRing);

    // Middle vertical limestone retaining wall terrace (2.35 down to -1.2)
    const midDrum = new THREE.Mesh(
      makeEllipticalSeawallDrum(h.padRadiusX + 3.2, h.padRadiusZ + 2.8, 2.35, -1.2, 56, 1.035),
      limestoneMat
    );
    midDrum.receiveShadow = true;
    midDrum.castShadow = true;
    acrop.add(midDrum);

    // Lower weathered basalt foundation seawall plunging cleanly to seabed (-3.6m)
    const botDrum = new THREE.Mesh(
      makeEllipticalSeawallDrum(h.padRadiusX + 6.4, h.padRadiusZ + 5.6, 0.75, -3.6, 48, 1.05),
      basaltMat
    );
    botDrum.receiveShadow = true;
    botDrum.castShadow = true;
    acrop.add(botDrum);

    // Broad Roman ceremonial stepped staircase descending the -Z lagoon-facing slope
    for (let st = 0; st < 8; st++) {
      const stepW = 10.5 + st * 0.65;
      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(stepW, 0.42, 1.1), travertineMat);
      stepMesh.position.set(0, topY - 0.25 - st * 0.42, -(h.padRadiusZ - 0.2) - st * 0.92);
      stepMesh.receiveShadow = true;
      stepMesh.castShadow = true;
      acrop.add(stepMesh);
    }

    group.add(acrop);
  }

  return group;
}

// ---------------------------------------------------------------------------
// 3 Depth-Layered Smooth High-Resolution fBM Mountain Ranges
// ---------------------------------------------------------------------------

// Musgrave-style ridged multifractal: sharp crest lines where the noise folds, with detail
// suppressed in the valleys (each octave is weighted by the previous one), which reads as
// erosion. Returns roughly 0..1.
function erodedRidged2D(x, z, octaves = 7) {
  let sum = 0.0;
  let amp = 0.5;
  let freq = 1.0;
  let weight = 1.0;
  let norm = 0.0;
  for (let i = 0; i < octaves; i++) {
    let n = 1.0 - Math.abs(valueNoise2D(x * freq, z * freq) * 2.0 - 1.0);
    n = Math.pow(n, 1.6);
    n *= weight;
    weight = clamp(n * 1.75, 0.0, 1.0);
    sum += n * amp;
    norm += amp;
    const nx = x * 0.8 - z * 0.6;
    const nz = x * 0.6 + z * 0.8;
    x = nx + 5.31;
    z = nz - 8.77;
    freq *= 2.03;
    amp *= 0.52;
  }
  return sum / norm;
}

function buildMountainRing() {
  const group = new THREE.Group();
  group.name = 'DistantMountainRing';

  function createRidgedMountainLayer({
    name,
    innerR,
    outerR,
    radialSegs,
    angularSegs,
    heightScale,
    seed,
    noiseScale,
    forestHex,
    rockHex,
    crestHex,
    snowHex = null,
    snowLine = 1.1,
    forestLine = 0.35
  }) {
    const rowStride = angularSegs + 1;
    const vCount = (radialSegs + 1) * rowStride;
    const pos = new Float32Array(vCount * 3);
    const heights = new Float32Array(vCount);

    let vi = 0;
    for (let ir = 0; ir <= radialSegs; ir++) {
      const fr = ir / radialSegs;
      const r = THREE.MathUtils.lerp(innerR, outerR, fr);
      // Asymmetric cross-profile: steeper face toward the lagoon, long back slope.
      const profile = Math.pow(Math.sin(Math.pow(fr, 0.8) * Math.PI), 0.9);
      for (let ia = 0; ia <= angularSegs; ia++) {
        const theta = (ia / angularSegs) * Math.PI * 2.0;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);
        const x = ct * r;
        const z = st * r;
        // Keep the horizon lower behind the southern establishing camera.
        const southDip = 1.0 - 0.38 * Math.pow(Math.max(0, st), 3.0);
        // Domain-warped world-space ridges, so crest lines run in natural, non-radial directions.
        const wx = fbm2D(x * 0.004 + seed, z * 0.004 - seed, 3) * 1.6;
        const wz = fbm2D(x * 0.004 - seed * 1.7, z * 0.004 + seed * 0.6, 3) * 1.6;
        const ridge = erodedRidged2D(x * noiseScale + wx + seed, z * noiseScale + wz - seed, 7);
        // Massif-scale variation: some stretches rise into big peaks, others sag into passes.
        const massif = 0.55 + 0.75 * clamp(fbm2D(ct * 1.3 + seed * 3.1, st * 1.3 - seed, 3) + 0.5, 0, 1);
        const h = profile * heightScale * massif * (0.18 + 1.05 * ridge) * southDip;
        pos[vi * 3] = x;
        pos[vi * 3 + 1] = -6.0 + h;
        pos[vi * 3 + 2] = z;
        heights[vi] = h / heightScale;
        vi++;
      }
    }

    const indices = new Uint32Array(radialSegs * angularSegs * 6);
    let ii = 0;
    for (let ir = 0; ir < radialSegs; ir++) {
      for (let ia = 0; ia < angularSegs; ia++) {
        const a = ir * rowStride + ia;
        const b = a + 1;
        const c = a + rowStride;
        const d = c + 1;
        indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
        indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();

    // Colour by slope and height: forest on gentle low ground, bare rock on steep faces,
    // pale crests, optional snow on the highest far peaks. Haze is left to the scene fog so
    // it follows the time-of-day arc.
    const nrm = geo.attributes.normal.array;
    const cols = new Float32Array(vCount * 3);
    const cForest = new THREE.Color(forestHex);
    const cRock = new THREE.Color(rockHex);
    const cCrest = new THREE.Color(crestHex);
    const cSnow = snowHex ? new THREE.Color(snowHex) : null;
    const c = new THREE.Color();
    for (let i = 0; i < vCount; i++) {
      const x = pos[i * 3], z = pos[i * 3 + 2];
      const ny = nrm[i * 3 + 1];
      const hN = heights[i];
      const speck = valueNoise2D(x * 0.21, z * 0.21) * 0.6 + valueNoise2D(x * 0.9, z * 0.9) * 0.4;
      const steep = smoothstep(0.86, 0.6, ny);
      const forest = (1.0 - smoothstep(forestLine * 0.7, forestLine * 1.25, hN + speck * 0.12)) * (1.0 - steep * 0.85);
      c.copy(cRock).lerp(cCrest, smoothstep(0.45, 0.95, hN));
      c.lerp(cForest, clamp(forest, 0, 1));
      if (cSnow) {
        const snow = smoothstep(snowLine, snowLine + 0.08, hN + speck * 0.06) * smoothstep(0.55, 0.8, ny);
        c.lerp(cSnow, snow);
      }
      const shade = 0.86 + 0.28 * speck;
      cols[i * 3] = c.r * shade;
      cols[i * 3 + 1] = c.g * shade;
      cols[i * 3 + 2] = c.b * shade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    const mat = new THREE.MeshStandardMaterial({
      name,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    return mesh;
  }

  // Layer 1: near forested foothills hugging the basin.
  group.add(
    createRidgedMountainLayer({
      name: 'MountainRange_NearCoastal',
      innerR: 222,
      outerR: 292,
      radialSegs: 40,
      angularSegs: 640,
      heightScale: 40,
      seed: 1.7,
      noiseScale: 0.0072,
      forestHex: '#24382a',
      rockHex: '#4d4a44',
      crestHex: '#6d675d',
      forestLine: 0.55
    })
  );

  // Layer 2: mid volcanic range with exposed rock.
  group.add(
    createRidgedMountainLayer({
      name: 'MountainRange_MidVolcanic',
      innerR: 286,
      outerR: 386,
      radialSegs: 40,
      angularSegs: 560,
      heightScale: 70,
      seed: 6.4,
      noiseScale: 0.0054,
      forestHex: '#2a3a31',
      rockHex: '#4f4c4b',
      crestHex: '#7a756f',
      forestLine: 0.38
    })
  );

  // Layer 3: far alpine horizon, highest peaks lightly snow-capped to catch the sunset.
  group.add(
    createRidgedMountainLayer({
      name: 'MountainRange_FarAlpine',
      innerR: 378,
      outerR: 510,
      radialSegs: 36,
      angularSegs: 480,
      heightScale: 118,
      seed: 13.9,
      noiseScale: 0.0041,
      forestHex: '#33433c',
      rockHex: '#5a5856',
      crestHex: '#8a8580',
      snowHex: '#e9e4df',
      snowLine: 0.78,
      forestLine: 0.25
    })
  );

  return group;
}

// ---------------------------------------------------------------------------
// Organic Procedural Foliage Builders (ZERO ConeGeometry, ZERO SphereGeometry!)
// ---------------------------------------------------------------------------

// Helper: merge multiple non-indexed/indexed BufferGeometries with position, normal, color
function mergeColoredGeometries(geometries) {
  let totalVerts = 0;
  let totalIndices = 0;
  const prepared = geometries.map((raw) => {
    const g = raw.index ? raw : raw;
    const pos = g.attributes.position;
    if (!g.attributes.normal) g.computeVertexNormals();
    const idx = g.index;
    const vCount = pos.count;
    const iCount = idx ? idx.count : vCount;
    totalVerts += vCount;
    totalIndices += iCount;
    return { g, vCount, iCount };
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOff = 0;
  let iOff = 0;

  for (const { g, vCount, iCount } of prepared) {
    const pos = g.attributes.position;
    const nrm = g.attributes.normal;
    const col = g.attributes.color;
    const idx = g.index;

    for (let i = 0; i < vCount; i++) {
      const dst = (vOff + i) * 3;
      positions[dst] = pos.getX(i);
      positions[dst + 1] = pos.getY(i);
      positions[dst + 2] = pos.getZ(i);
      normals[dst] = nrm.getX(i);
      normals[dst + 1] = nrm.getY(i);
      normals[dst + 2] = nrm.getZ(i);
      if (col) {
        colors[dst] = col.getX(i);
        colors[dst + 1] = col.getY(i);
        colors[dst + 2] = col.getZ(i);
      } else {
        colors[dst] = 1;
        colors[dst + 1] = 1;
        colors[dst + 2] = 1;
      }
    }

    if (idx) {
      for (let i = 0; i < iCount; i++) {
        indices[iOff + i] = idx.getX(i) + vOff;
      }
    } else {
      for (let i = 0; i < vCount; i++) {
        indices[iOff + i] = i + vOff;
      }
    }

    vOff += vCount;
    iOff += iCount;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

// Sculpted painterly niwaki / cedar foliage cloud pad: flat-underside dome with upturned scalloped rim,
// warm sunlit upper crown and cool cedar-indigo underside AO (lean Icosahedron detail=1 for SwiftShader speed!)
function createOrganicBoughPad({
  rx,
  ry,
  rz,
  cx,
  cy,
  cz,
  droop = 0.08,
  upturn = 0.14,
  lobeFreq = 5.0,
  seed = 1.0,
  baseBrightness = 1.0
}) {
  const geo = new THREE.IcosahedronGeometry(1.0, 1);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const ang = Math.atan2(z, x);
    const horizR = Math.hypot(x, z);

    // Painterly scalloped cloud-pruned lobes with natural asymmetrical silhouette
    const lobe =
      0.86 +
      0.20 * Math.sin(ang * lobeFreq + seed * 3.1) +
      0.13 * Math.cos(ang * (lobeFreq + 2.0) - seed * 2.3 + y * 1.7);
    const micro = 0.92 + 0.16 * fbm2D(x * 2.4 + seed, z * 2.4 + y * 1.8 - seed, 2);

    const px = x * rx * lobe * micro;
    const pz = z * rz * lobe * micro;
    // Crisp flat-pruned niwaki underside + domed crown + subtle upturned Japanese cedar tip flare
    const flatY = y < 0 ? y * 0.34 : Math.pow(y, 0.82) * 1.08;
    const py = flatY * ry * micro + (upturn - droop) * horizR * horizR;

    pos.setXYZ(i, px + cx, py + cy, pz + cz);

    // Painterly studio diorama shading: cool deep spruce underside -> warm sunlit olive-sage crown
    const upShade = smoothstep(-0.65, 0.78, y);
    const tipShade = smoothstep(0.25, 0.98, horizR);
    const ao = clamp((0.40 + 0.56 * upShade + 0.16 * tipShade) * baseBrightness, 0.32, 1.18);
    cols[i * 3] = clamp(ao * (0.90 + 0.20 * upShade), 0, 1);
    cols[i * 3 + 1] = clamp(ao * (0.98 + 0.08 * upShade), 0, 1);
    cols[i * 3 + 2] = clamp(ao * (0.86 - 0.12 * upShade), 0, 1);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

// Curved, gnarled tapered bark trunk segment with root flare & vertex-color bark darkening
function createCurvedLimbGeo(points, radii, radialSegs = 6) {
  const rings = points.length;
  const positions = [];
  const colors = [];
  const indices = [];

  const tangent = new THREE.Vector3();
  const upRef = new THREE.Vector3(0, 0, 1);
  const sideA = new THREE.Vector3();
  const sideB = new THREE.Vector3();

  for (let r = 0; r < rings; r++) {
    const p = points[r];
    if (r === 0) tangent.subVectors(points[1], points[0]).normalize();
    else if (r === rings - 1) tangent.subVectors(points[r], points[r - 1]).normalize();
    else tangent.subVectors(points[r + 1], points[r - 1]).normalize();

    if (Math.abs(tangent.dot(upRef)) > 0.95) upRef.set(1, 0, 0);
    else upRef.set(0, 0, 1);

    sideA.crossVectors(tangent, upRef).normalize();
    sideB.crossVectors(tangent, sideA).normalize();

    const rad = radii[r];
    const tHeight = r / Math.max(1, rings - 1);
    const barkAO = 0.58 + 0.42 * tHeight;

    for (let s = 0; s <= radialSegs; s++) {
      const a = (s / radialSegs) * Math.PI * 2.0;
      const barkRib = 1.0 + 0.08 * Math.sin(a * 5.0 + r * 1.4);
      const ca = Math.cos(a) * rad * barkRib;
      const sa = Math.sin(a) * rad * barkRib;
      positions.push(
        p.x + sideA.x * ca + sideB.x * sa,
        p.y + sideA.y * ca + sideB.y * sa,
        p.z + sideA.z * ca + sideB.z * sa
      );
      colors.push(barkAO, barkAO * 0.96, barkAO * 0.9);
    }
  }

  const stride = radialSegs + 1;
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const i0 = r * stride + s;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      indices.push(i0, i2, i1, i1, i2, i3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Type A: Stylized Japanese Mountain Cedar (Sugi / Hinoki) — graceful lean, exposed architectural limbs & airy offset cloud sprays
function buildTieredCoastalCypressGeometries() {
  const trunkParts = [
    createCurvedLimbGeo(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.08, 1.4, -0.05),
        new THREE.Vector3(-0.04, 3.0, 0.06),
        new THREE.Vector3(0.06, 4.9, -0.04),
        new THREE.Vector3(0.02, 6.7, 0.02)
      ],
      [0.30, 0.20, 0.145, 0.095, 0.04],
      6
    ),
    createCurvedLimbGeo(
      [
        new THREE.Vector3(0.02, 2.35, 0.02),
        new THREE.Vector3(0.58, 2.55, 0.34),
        new THREE.Vector3(1.12, 2.82, 0.56)
      ],
      [0.085, 0.055, 0.025],
      5
    ),
    createCurvedLimbGeo(
      [
        new THREE.Vector3(-0.02, 3.45, 0.04),
        new THREE.Vector3(-0.56, 3.72, -0.26),
        new THREE.Vector3(-1.02, 4.00, -0.46)
      ],
      [0.075, 0.048, 0.022],
      5
    ),
    createCurvedLimbGeo(
      [
        new THREE.Vector3(0.04, 4.55, -0.03),
        new THREE.Vector3(0.46, 4.82, -0.44),
        new THREE.Vector3(0.84, 5.06, -0.74)
      ],
      [0.065, 0.04, 0.02],
      5
    )
  ];

  // Airy asymmetrical offset cedar bough clouds (distinct breathing space between tiers, zero stacked-cone look!)
  const sprays = [
    { cx: 1.05, cy: 2.95, cz: 0.54, rx: 1.38, ry: 0.44, rz: 1.14, upturn: 0.20, droop: 0.06, lobe: 5, s: 1.4, br: 0.84 },
    { cx: -0.96, cy: 4.10, cz: -0.42, rx: 1.34, ry: 0.44, rz: 1.18, upturn: 0.19, droop: 0.06, lobe: 6, s: 3.8, br: 0.90 },
    { cx: 0.18, cy: 3.65, cz: -0.72, rx: 1.18, ry: 0.42, rz: 1.06, upturn: 0.18, droop: 0.05, lobe: 5, s: 6.2, br: 0.88 },
    { cx: 0.78, cy: 5.14, cz: -0.68, rx: 1.12, ry: 0.42, rz: 1.04, upturn: 0.18, droop: 0.04, lobe: 5, s: 8.7, br: 0.98 },
    { cx: -0.52, cy: 5.62, cz: 0.56, rx: 1.02, ry: 0.40, rz: 0.96, upturn: 0.17, droop: 0.04, lobe: 6, s: 11.3, br: 1.03 },
    { cx: 0.24, cy: 6.38, cz: 0.18, rx: 0.86, ry: 0.42, rz: 0.82, upturn: 0.15, droop: 0.02, lobe: 5, s: 14.5, br: 1.08 },
    { cx: -0.08, cy: 7.08, cz: -0.05, rx: 0.62, ry: 0.46, rz: 0.60, upturn: 0.12, droop: 0.00, lobe: 4, s: 17.9, br: 1.14 }
  ];

  const canopyParts = sprays.map((t) =>
    createOrganicBoughPad({
      rx: t.rx,
      ry: t.ry,
      rz: t.rz,
      cx: t.cx,
      cy: t.cy,
      cz: t.cz,
      droop: t.droop,
      upturn: t.upturn,
      lobeFreq: t.lobe,
      seed: t.s,
      baseBrightness: t.br
    })
  );

  return {
    trunkGeo: mergeColoredGeometries(trunkParts),
    canopyGeo: mergeColoredGeometries(canopyParts)
  };
}

// Type B: Stylized Cloud-Pruned Japanese Coastal Black Pine (Kuromatsu / Niwaki) — sculptural curved limbs + layered flat-bottomed clouds
function buildBroadCanopyCoastalTreeGeometries() {
  const trunkParts = [
    // Expressive windswept S-curve trunk
    createCurvedLimbGeo(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.22, 0.85, -0.10),
        new THREE.Vector3(0.46, 1.85, -0.16),
        new THREE.Vector3(0.24, 2.85, 0.06),
        new THREE.Vector3(0.08, 3.65, 0.12)
      ],
      [0.34, 0.24, 0.19, 0.135, 0.075],
      6
    ),
    // Sweeping horizontal eastern bough
    createCurvedLimbGeo(
      [
        new THREE.Vector3(0.36, 2.10, -0.10),
        new THREE.Vector3(1.18, 2.48, 0.42),
        new THREE.Vector3(2.05, 2.82, 0.78)
      ],
      [0.13, 0.085, 0.04],
      5
    ),
    // Counter-balancing western bough
    createCurvedLimbGeo(
      [
        new THREE.Vector3(0.28, 2.40, 0.02),
        new THREE.Vector3(-0.78, 2.86, -0.44),
        new THREE.Vector3(-1.68, 3.24, -0.82)
      ],
      [0.12, 0.08, 0.038],
      5
    ),
    // Upper crown northward arch
    createCurvedLimbGeo(
      [
        new THREE.Vector3(0.16, 2.95, 0.08),
        new THREE.Vector3(-0.26, 3.62, 0.78),
        new THREE.Vector3(-0.56, 4.18, 1.32)
      ],
      [0.105, 0.068, 0.035],
      5
    ),
    // South-east reaching limb
    createCurvedLimbGeo(
      [
        new THREE.Vector3(0.24, 2.65, -0.05),
        new THREE.Vector3(0.86, 3.12, -0.92),
        new THREE.Vector3(1.42, 3.48, -1.46)
      ],
      [0.10, 0.062, 0.032],
      5
    )
  ];

  // Sculpted flat-bottomed niwaki pine clouds perched cleanly on the spreading boughs
  const clouds = [
    { cx: 2.02, cy: 3.04, cz: 0.78, rx: 1.56, ry: 0.50, rz: 1.32, upturn: 0.16, droop: 0.04, lobe: 5, s: 2.1, br: 0.94 },
    { cx: -1.66, cy: 3.48, cz: -0.82, rx: 1.58, ry: 0.52, rz: 1.38, upturn: 0.15, droop: 0.04, lobe: 6, s: 4.5, br: 0.97 },
    { cx: -0.52, cy: 4.42, cz: 1.30, rx: 1.44, ry: 0.54, rz: 1.30, upturn: 0.14, droop: 0.04, lobe: 5, s: 7.3, br: 1.05 },
    { cx: 1.40, cy: 3.70, cz: -1.44, rx: 1.38, ry: 0.48, rz: 1.24, upturn: 0.15, droop: 0.04, lobe: 5, s: 9.8, br: 0.93 },
    { cx: 0.14, cy: 4.68, cz: -0.06, rx: 1.72, ry: 0.58, rz: 1.54, upturn: 0.12, droop: 0.02, lobe: 6, s: 12.6, br: 1.12 },
    { cx: -0.86, cy: 4.30, cz: 0.28, rx: 1.22, ry: 0.48, rz: 1.14, upturn: 0.13, droop: 0.02, lobe: 5, s: 15.1, br: 1.03 },
    { cx: 0.92, cy: 4.28, cz: -0.22, rx: 1.24, ry: 0.48, rz: 1.12, upturn: 0.13, droop: 0.02, lobe: 5, s: 18.4, br: 1.06 },
    { cx: -0.06, cy: 5.18, cz: -0.14, rx: 1.14, ry: 0.46, rz: 1.04, upturn: 0.10, droop: 0.00, lobe: 4, s: 21.7, br: 1.16 }
  ];

  const canopyParts = clouds.map((c) =>
    createOrganicBoughPad({
      rx: c.rx,
      ry: c.ry,
      rz: c.rz,
      cx: c.cx,
      cy: c.cy,
      cz: c.cz,
      droop: c.droop,
      upturn: c.upturn,
      lobeFreq: c.lobe,
      seed: c.s,
      baseBrightness: c.br
    })
  );

  return {
    trunkGeo: mergeColoredGeometries(trunkParts),
    canopyGeo: mergeColoredGeometries(canopyParts)
  };
}

// Type C: Curved tapered shoreline wetland reed & coastal grass tuft geometry (NO_REFLECT_LAYER = 1)
function buildReedTuftGeometry(bladeCount = 11, minH = 0.72, maxH = 1.48, baseSpread = 0.28, widthScale = 0.065) {
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];

  const segs = 4;
  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2.0 + hash2(b * 3.1, 7.2) * 0.45;
    const ox = Math.cos(angle) * (0.04 + hash2(b, 2.3) * baseSpread);
    const oz = Math.sin(angle) * (0.04 + hash2(b, 5.1) * baseSpread);
    const h = minH + hash2(b * 1.7, 9.4) * (maxH - minH);
    const lean = 0.22 + hash2(b * 2.9, 4.1) * 0.46;
    const w0 = widthScale * (0.75 + hash2(b, 8.8) * 0.5);

    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    // Blade width perpendicular to lean direction
    const sideX = -dirZ;
    const sideZ = dirX;

    const baseVertex = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const f = s / segs;
      const y = f * h;
      const bend = f * f * lean * h;
      const cx = ox + dirX * bend;
      const cz = oz + dirZ * bend;
      const halfW = w0 * (1.0 - f * 0.92);

      // Shade from dark moist root base -> warm sunlit sage/golden tip
      const cr = 0.30 + 0.58 * f;
      const cg = 0.40 + 0.52 * f;
      const cb = 0.22 + 0.30 * f;

      // Approximate outward-up normal
      const nx = dirX * 0.35;
      const ny = 0.92;
      const nz = dirZ * 0.35;

      positions.push(cx - sideX * halfW, y, cz - sideZ * halfW);
      normals.push(nx, ny, nz);
      colors.push(cr, cg, cb);

      positions.push(cx + sideX * halfW, y, cz + sideZ * halfW);
      normals.push(nx, ny, nz);
      colors.push(cr, cg, cb);
    }

    for (let s = 0; s < segs; s++) {
      const i0 = baseVertex + s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i1, i2, i1, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

// Enhance foliage material with soft backlit sun-rim translucency & deterministic wind sway
function applyFoliageTranslucencyAndWind(material, sharedUniforms, swayAmp = 0.08, isReed = false) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uSunDir = sharedUniforms.uSunDir;
    shader.uniforms.uSunColor = sharedUniforms.uSunColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        varying vec3 vFolWorldPos;
        varying float vFolHeight;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFolHeight = position.y;
        float swayMask = ${isReed ? 'smoothstep(0.05, 1.25, position.y)' : 'smoothstep(1.6, 6.2, position.y)'};
        vec3 instOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float phase = instOrigin.x * 0.17 + instOrigin.z * 0.21;
        float gust = sin(uTime * ${isReed ? '1.85' : '0.95'} + phase) * 0.72 +
                     cos(uTime * ${isReed ? '2.75' : '1.45'} + phase * 1.7) * 0.28;
        transformed.x += gust * ${swayAmp.toFixed(3)} * swayMask;
        transformed.z += gust * ${(swayAmp * 0.55).toFixed(3)} * swayMask;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 fWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fWp = instanceMatrix * fWp;
        #endif
        vFolWorldPos = (modelMatrix * fWp).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vFolWorldPos;
        varying float vFolHeight;`
      )
      .replace(
        '#include <dithering_fragment>',
        `// Soft backlit sun-rim foliage translucency
        vec3 folV = normalize(cameraPosition - vFolWorldPos);
        vec3 folL = normalize(uSunDir);
        float backScatter = pow(clamp(dot(-folV, folL), 0.0, 1.0), 3.2);
        float crownMask = ${isReed ? 'smoothstep(0.15, 1.1, vFolHeight)' : 'smoothstep(1.8, 5.5, vFolHeight)'};
        vec3 sssTint = vec3(0.42, 0.56, 0.18) * uSunColor;
        gl_FragColor.rgb += sssTint * (0.14 + 0.34 * backScatter) * crownMask * max(folL.y, 0.15);
        #include <dithering_fragment>`
      );
  };
  material.customProgramCacheKey = () => `foliageWindSSS_${swayAmp}_${isReed ? 'reed' : 'tree'}`;
  return material;
}

// ---------------------------------------------------------------------------
// Sightline-Safe Botanical Accents (Organic Pines, Cypresses, Reeds & Boulders)
// ---------------------------------------------------------------------------

function isClearOfHeroPadsAndCameras(x, z, padMargin = 3.2) {
  for (const pad of PAD_DESCRIPTORS) {
    if (getPadSignedDistance(pad, x, z) < padMargin) return false;
  }

  if (sdViaductCorridor(x, z, 4.8) < padMargin + 2.5) return false;

  const cameras = [
    WORLD_LAYOUT.establishingCamera,
    ...WORLD_LAYOUT.heroes.map((h) => h.heroCameraAnchor),
    ...WORLD_LAYOUT.heroes.map((h) => h.seamCropCamera)
  ];

  for (const cam of cameras) {
    const cx = cam.position[0];
    const cz = cam.position[2];
    if (Math.hypot(x - cx, z - cz) < 10.0) return false;

    const tx = cam.target[0];
    const tz = cam.target[2];
    const vx = tx - cx;
    const vz = tz - cz;
    const lenSq = vx * vx + vz * vz;
    if (lenSq > 0.01) {
      const t = clamp(((x - cx) * vx + (z - cz) * vz) / lenSq, 0.0, 1.0);
      const px = cx + vx * t;
      const pz = cz + vz * t;
      if (Math.hypot(x - px, z - pz) < 7.5) return false;
    }
  }
  return true;
}

function buildBotanicalAndStoneAccents(treeScale, sharedFoliageUniforms) {
  const group = new THREE.Group();
  group.name = 'BotanicalAndBasaltAccents';

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  // 1. Multi-Tiered Organic Coastal Cypresses & Wind-Sculpted Broad-Canopy Pines (ZERO cones/spheres!)
  const treeCandidates = [];
  const maxCandidates = Math.floor(175 * treeScale);
  for (let i = 0; i < maxCandidates * 4 && treeCandidates.length < maxCandidates; i++) {
    const angle = hash2(i * 1.37, 4.19) * Math.PI * 2.0;
    const radius = 46.0 + hash2(7.31, i * 2.11) * 148.0;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const y = getGroundHeight(x, z);
    if (y < 1.25 || y > 17.5) continue;
    if (!isClearOfHeroPadsAndCameras(x, z, 4.6)) continue;

    const slopeX = Math.abs(getGroundHeight(x + 1.5, z) - y);
    const slopeZ = Math.abs(getGroundHeight(x, z + 1.5) - y);
    if (slopeX > 1.25 || slopeZ > 1.25) continue;

    const scale = 0.74 + hash2(i * 3.1, 8.4) * 0.76;
    const isTieredCypress = hash2(i * 5.7, 2.3) > 0.42;
    treeCandidates.push({
      x,
      y,
      z,
      scale,
      isTieredCypress,
      rot: hash2(i, 9.9) * Math.PI * 2,
      hueShift: (hash2(i * 2.7, 5.3) - 0.5) * 0.055,
      valShift: (hash2(i * 4.3, 1.9) - 0.5) * 0.14
    });
  }

  if (treeCandidates.length > 0) {
    const barkMat = new THREE.MeshStandardMaterial({
      name: 'CoastalGnarledBarkMat',
      color: '#524033',
      vertexColors: true,
      roughness: 0.93,
      metalness: 0.0
    });

    const cypressCanopyMat = applyFoliageTranslucencyAndWind(
      new THREE.MeshStandardMaterial({
        name: 'TieredCoastalCypressMat',
        color: '#345235',
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.01
      }),
      sharedFoliageUniforms,
      0.09,
      false
    );

    const broadCanopyMat = applyFoliageTranslucencyAndWind(
      new THREE.MeshStandardMaterial({
        name: 'BroadCanopyCoastalPineMat',
        color: '#3f5f3b',
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.01
      }),
      sharedFoliageUniforms,
      0.11,
      false
    );

    const cypressGeos = buildTieredCoastalCypressGeometries();
    const broadGeos = buildBroadCanopyCoastalTreeGeometries();

    const cypressList = treeCandidates.filter((t) => t.isTieredCypress);
    const broadList = treeCandidates.filter((t) => !t.isTieredCypress);

    if (cypressList.length > 0) {
      const cTrunkMesh = new THREE.InstancedMesh(cypressGeos.trunkGeo, barkMat, cypressList.length);
      cTrunkMesh.name = 'CoastalCypressTrunks';
      cTrunkMesh.castShadow = true;
      cTrunkMesh.receiveShadow = true;

      const cCanopyMesh = new THREE.InstancedMesh(cypressGeos.canopyGeo, cypressCanopyMat, cypressList.length);
      cCanopyMesh.name = 'CoastalCypressCanopies';
      cCanopyMesh.castShadow = true;
      cCanopyMesh.receiveShadow = true;

      cypressList.forEach((tr, idx) => {
        const sx = tr.scale * (0.90 + hash2(idx, 1.3) * 0.22);
        const sy = tr.scale * (0.95 + hash2(idx, 2.7) * 0.28);
        const sz = tr.scale * (0.90 + hash2(idx, 4.1) * 0.22);
        dummy.position.set(tr.x, tr.y - 0.14, tr.z);
        dummy.rotation.set((hash2(idx, 5.5) - 0.5) * 0.06, tr.rot, (hash2(idx, 6.8) - 0.5) * 0.06);
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        cTrunkMesh.setMatrixAt(idx, dummy.matrix);
        cCanopyMesh.setMatrixAt(idx, dummy.matrix);

        tint.setRGB(1, 1, 1).offsetHSL(tr.hueShift, 0.04, tr.valShift);
        cCanopyMesh.setColorAt(idx, tint);
      });
      cTrunkMesh.instanceMatrix.needsUpdate = true;
      cCanopyMesh.instanceMatrix.needsUpdate = true;
      if (cCanopyMesh.instanceColor) cCanopyMesh.instanceColor.needsUpdate = true;
      group.add(cTrunkMesh, cCanopyMesh);
    }

    if (broadList.length > 0) {
      const bTrunkMesh = new THREE.InstancedMesh(broadGeos.trunkGeo, barkMat, broadList.length);
      bTrunkMesh.name = 'BroadCoastalPineTrunks';
      bTrunkMesh.castShadow = true;
      bTrunkMesh.receiveShadow = true;

      const bCanopyMesh = new THREE.InstancedMesh(broadGeos.canopyGeo, broadCanopyMat, broadList.length);
      bCanopyMesh.name = 'BroadCoastalPineCanopies';
      bCanopyMesh.castShadow = true;
      bCanopyMesh.receiveShadow = true;

      broadList.forEach((tr, idx) => {
        const sx = tr.scale * (0.92 + hash2(idx, 7.1) * 0.26);
        const sy = tr.scale * (0.88 + hash2(idx, 8.2) * 0.24);
        const sz = tr.scale * (0.92 + hash2(idx, 9.3) * 0.26);
        dummy.position.set(tr.x, tr.y - 0.14, tr.z);
        dummy.rotation.set((hash2(idx, 10.4) - 0.5) * 0.07, tr.rot, (hash2(idx, 11.5) - 0.5) * 0.07);
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        bTrunkMesh.setMatrixAt(idx, dummy.matrix);
        bCanopyMesh.setMatrixAt(idx, dummy.matrix);

        tint.setRGB(1, 1, 1).offsetHSL(tr.hueShift * 1.1, 0.03, tr.valShift);
        bCanopyMesh.setColorAt(idx, tint);
      });
      bTrunkMesh.instanceMatrix.needsUpdate = true;
      bCanopyMesh.instanceMatrix.needsUpdate = true;
      if (bCanopyMesh.instanceColor) bCanopyMesh.instanceColor.needsUpdate = true;
      group.add(bTrunkMesh, bCanopyMesh);
    }
  }

  // 2. Instanced Shoreline Wetland Reeds & Coastal Grass Tufts (strictly on NO_REFLECT_LAYER = 1!)
  const reedSpots = [];
  const grassSpots = [];

  // Ring graceful wetland reed clusters around Yūzakura Koi Cove natural shoreline
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2.0 + hash2(i, 3.3) * 0.12;
    const rad = 18.2 + hash2(i * 2.1, 4.9) * 5.8;
    const rx = -56.0 + Math.cos(a) * rad;
    const rz = 34.0 + Math.sin(a) * rad;
    const ry = getGroundHeight(rx, rz);
    if (ry > -0.18 && ry < 0.75 && isClearOfHeroPadsAndCameras(rx, rz, 1.3)) {
      reedSpots.push({ x: rx, y: ry - 0.06, z: rz, s: 0.8 + hash2(i, 1.7) * 0.65, rot: hash2(i, 6.2) * Math.PI * 2 });
    }
  }

  // Scatter natural shoreline reeds & hillside grass tufts across outer coves & island shores
  const maxReeds = Math.floor(340 * treeScale);
  const maxGrass = Math.floor(320 * treeScale);
  for (let i = 0; i < 1900 && (reedSpots.length < maxReeds || grassSpots.length < maxGrass); i++) {
    const angle = hash2(i * 3.17, 1.91) * Math.PI * 2.0;
    const radius = 34.0 + hash2(6.43, i * 2.53) * 145.0;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = getGroundHeight(x, z);

    if (y >= -0.16 && y <= 0.72 && reedSpots.length < maxReeds) {
      if (isClearOfHeroPadsAndCameras(x, z, 2.2)) {
        reedSpots.push({
          x,
          y: y - 0.06,
          z,
          s: 0.75 + hash2(i, 4.8) * 0.75,
          rot: hash2(i, 9.1) * Math.PI * 2
        });
      }
    } else if (y > 0.72 && y <= 7.5 && grassSpots.length < maxGrass) {
      if (isClearOfHeroPadsAndCameras(x, z, 2.6)) {
        const slope = Math.abs(getGroundHeight(x + 1.0, z) - y) + Math.abs(getGroundHeight(x, z + 1.0) - y);
        if (slope < 1.1) {
          grassSpots.push({
            x,
            y: y - 0.04,
            z,
            s: 0.75 + hash2(i, 7.4) * 0.7,
            rot: hash2(i, 3.6) * Math.PI * 2
          });
        }
      }
    }
  }

  const reedMat = applyFoliageTranslucencyAndWind(
    new THREE.MeshStandardMaterial({
      name: 'ShorelineWetlandReedMat',
      color: '#5a6e42',
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.DoubleSide
    }),
    sharedFoliageUniforms,
    0.16,
    true
  );

  if (reedSpots.length > 0) {
    const reedGeo = buildReedTuftGeometry(11, 0.82, 1.55, 0.30, 0.058);
    const reedMesh = new THREE.InstancedMesh(reedGeo, reedMat, reedSpots.length);
    reedMesh.name = 'ShorelineWetlandReeds';
    reedMesh.layers.set(NO_REFLECT_LAYER); // Main camera only — skipped in planar water reflection!
    reedMesh.castShadow = false;
    reedMesh.receiveShadow = true;

    reedSpots.forEach((r, idx) => {
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(0, r.rot, 0);
      dummy.scale.set(r.s, r.s * (0.88 + hash2(idx, 2.2) * 0.35), r.s);
      dummy.updateMatrix();
      reedMesh.setMatrixAt(idx, dummy.matrix);
      tint.setRGB(1, 1, 1).offsetHSL((hash2(idx, 5.1) - 0.5) * 0.05, 0.0, (hash2(idx, 8.3) - 0.5) * 0.16);
      reedMesh.setColorAt(idx, tint);
    });
    reedMesh.instanceMatrix.needsUpdate = true;
    if (reedMesh.instanceColor) reedMesh.instanceColor.needsUpdate = true;
    group.add(reedMesh);
  }

  if (grassSpots.length > 0) {
    const grassGeo = buildReedTuftGeometry(10, 0.38, 0.78, 0.36, 0.072);
    const grassMesh = new THREE.InstancedMesh(grassGeo, reedMat, grassSpots.length);
    grassMesh.name = 'CoastalMeadowGrassTufts';
    grassMesh.layers.set(NO_REFLECT_LAYER); // Main camera only — skipped in planar water reflection!
    grassMesh.castShadow = false;
    grassMesh.receiveShadow = true;

    grassSpots.forEach((g, idx) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.rot, 0);
      dummy.scale.set(g.s * 1.15, g.s, g.s * 1.15);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(idx, dummy.matrix);
      tint.setRGB(0.95, 1.0, 0.92).offsetHSL((hash2(idx, 1.9) - 0.5) * 0.04, 0.02, (hash2(idx, 6.4) - 0.5) * 0.14);
      grassMesh.setColorAt(idx, tint);
    });
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    group.add(grassMesh);
  }

  // 3. Instanced Sculpted Volcanic Basalt Shoreline Boulders (with wet-line darkening!)
  const boulderGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const bPos = boulderGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const vx = bPos.getX(i);
    const vy = bPos.getY(i);
    const vz = bPos.getZ(i);
    const n = 0.84 + 0.32 * hash2(vx * 7.1 + vy * 3.3, vz * 5.9);
    bPos.setXYZ(i, vx * n, vy * n * 0.72, vz * n);
  }
  boulderGeo.computeVertexNormals();

  const boulderMat = applyWaterlineWetness(
    new THREE.MeshStandardMaterial({
      name: 'VolcanicBasaltBoulderMat',
      color: '#343a40',
      roughness: 0.84,
      metalness: 0.05
    }),
    0.58,
    0.20
  );

  const boulders = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2.0 + 0.17;
    const rad = 19.2 + hash2(i * 2.3, 6.1) * 4.2;
    const bx = -56.0 + Math.cos(a) * rad;
    const bz = 34.0 + Math.sin(a) * rad;
    const by = getGroundHeight(bx, bz);
    if (by > -1.2 && by < 1.3 && isClearOfHeroPadsAndCameras(bx, bz, 1.4)) {
      boulders.push({
        x: bx,
        y: by - 0.15,
        z: bz,
        sx: 0.9 + hash2(i, 1.2) * 1.4,
        sy: 0.65 + hash2(i, 3.4) * 0.95,
        sz: 0.9 + hash2(i, 5.6) * 1.3,
        rot: hash2(i, 7.8) * Math.PI * 2
      });
    }
  }

  for (let i = 0; i < 240 && boulders.length < 110; i++) {
    const angle = hash2(i * 4.13, 2.71) * Math.PI * 2.0;
    const radius = 38.0 + hash2(8.17, i * 1.93) * 145.0;
    const bx = Math.cos(angle) * radius;
    const bz = Math.sin(angle) * radius;
    const by = getGroundHeight(bx, bz);
    if (by < -0.9 || by > 2.2) continue;
    if (!isClearOfHeroPadsAndCameras(bx, bz, 2.6)) continue;

    boulders.push({
      x: bx,
      y: by - 0.18,
      z: bz,
      sx: 1.0 + hash2(i * 1.1, 4.2) * 2.4,
      sy: 0.7 + hash2(i * 2.3, 6.5) * 1.7,
      sz: 1.0 + hash2(i * 3.7, 8.1) * 2.2,
      rot: hash2(i * 5.1, 1.9) * Math.PI * 2
    });
  }

  if (boulders.length > 0) {
    const bMesh = new THREE.InstancedMesh(boulderGeo, boulderMat, boulders.length);
    bMesh.name = 'CoastalBasaltBoulders';
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;

    boulders.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      bMesh.setMatrixAt(idx, dummy.matrix);
    });
    bMesh.instanceMatrix.needsUpdate = true;
    group.add(bMesh);
  }

  return group;
}

// ---------------------------------------------------------------------------
// Main Environment Builder
// ---------------------------------------------------------------------------

export function createEnvironment(scene, options = {}) {
  const {
    terrainSegments = 220,
    waterSegments = 160,
    mistCount = 34,
    treeScale = 1.0,
    initialMood = WORLD_LAYOUT.defaultMood
  } = options;

  const envGroup = new THREE.Group();
  envGroup.name = 'ContinuumLagoonEnvironment';

  // Shared deterministic uniforms for foliage wind sway & backlit sun-rim translucency
  const sharedFoliageUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.3, 0.7).normalize() },
    uSunColor: { value: new THREE.Color(initialMood.sunColor || '#ffd5a0') }
  };

  // Procedural tactile PBR textures
  const travTex = makeAshlarStoneTextures('#cbb99b', '#7c6e59', 8, 4, 1);
  const limeTex = makeAshlarStoneTextures('#bfb5a3', '#6e685e', 10, 5, 17);
  // Mid-grey basalt ashlar (the old #32373e base times a dark material colour rendered near-black).
  const basTex = makeAshlarStoneTextures('#85827b', '#4a4743', 6, 4, 33);
  const cobTex = makeAshlarStoneTextures('#cbbba0', '#756958', 2, 2, 51);
  const granTex = makeAshlarStoneTextures('#aba498', '#5c5b52', 10, 9, 77);
  const ishiTex = makeAshlarStoneTextures('#73726a', '#31372c', 9, 3, 91);
  const concreteTex = makeConcreteTextures(1, 1);
  const terrainDetailTextures = makeTerrainDetailTextures();

  const materials = {
    travertineMat: applyWaterlineWetness(
      new THREE.MeshStandardMaterial({
        name: 'SunlitTravertineMat',
        color: '#dfd1b8',
        map: travTex.colorMap,
        bumpMap: travTex.bumpMap,
        bumpScale: 0.14,
        roughness: 0.80,
        metalness: 0.03
      }),
      0.58,
      0.24
    ),
    limestoneMat: applyWaterlineWetness(
      new THREE.MeshStandardMaterial({
        name: 'DanubeLimestoneMat',
        color: '#d4ccbe',
        map: limeTex.colorMap,
        bumpMap: limeTex.bumpMap,
        bumpScale: 0.13,
        roughness: 0.78,
        metalness: 0.04
      }),
      0.62,
      0.24
    ),
    basaltMat: applyWaterlineWetness(
      new THREE.MeshStandardMaterial({
        name: 'VolcanicBasaltMasonryMat',
        // Weathered warm grey: still reads darker than the limestone above, but no longer
        // renders as a black void once texture and waterline wetness multiply in.
        color: '#a39d94',
        map: basTex.colorMap,
        bumpMap: basTex.bumpMap,
        bumpScale: 0.18,
        roughness: 0.76,
        metalness: 0.07
      }),
      0.65,
      0.20
    ),
    cliffBasaltMat: applyWaterlineWetness(
      new THREE.MeshStandardMaterial({
        name: 'VolcanicCliffRockMat',
        color: '#5f5c57',
        normalMap: terrainDetailTextures.normalMap,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughnessMap: terrainDetailTextures.roughnessMap,
        roughness: 0.88,
        metalness: 0.04
      }),
      0.65,
      0.20
    ),
    cobbleMat: applyWaterlineWetness(
      new THREE.MeshStandardMaterial({
        name: 'PromenadeCobbleMat',
        color: '#dccfb9',
        map: cobTex.colorMap,
        bumpMap: cobTex.bumpMap,
        bumpScale: 0.09,
        roughness: 0.74,
        metalness: 0.03
      }),
      0.55,
      0.24
    ),
    graniteMat: applyWaterlineWetness(
      new THREE.MeshStandardMaterial({
        name: 'SensojiMikageGraniteMat',
        color: '#b8b2a6',
        map: granTex.colorMap,
        bumpMap: granTex.bumpMap,
        bumpScale: 0.12,
        roughness: 0.82,
        metalness: 0.04
      }),
      0.60,
      0.24
    ),
    ishigakiMat: applyWaterlineWetness(
      new THREE.MeshStandardMaterial({
        name: 'SensojiIshigakiWallMat',
        color: '#807f76',
        map: ishiTex.colorMap,
        bumpMap: ishiTex.bumpMap,
        bumpScale: 0.20,
        roughness: 0.88,
        metalness: 0.05
      }),
      0.62,
      0.22
    ),
    hinokiMat: new THREE.MeshStandardMaterial({
      name: 'HinokiCedarLandingMat',
      color: '#966d48',
      roughness: 0.76,
      metalness: 0.02
    }),
    mossMat: new THREE.MeshStandardMaterial({
      name: 'SanctuaryMossMat',
      color: '#3c5732',
      roughness: 0.94,
      metalness: 0.0
    }),
    darkMetalMat: new THREE.MeshStandardMaterial({
      name: 'QuayBronzeMetalMat',
      color: '#2b2d32',
      roughness: 0.38,
      metalness: 0.82
    }),
    bollardGlowMat: new THREE.MeshStandardMaterial({
      name: 'PromenadeBollardGlowMat',
      color: '#fff1d0',
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 1.55, // Crisp warm pool & soft optical bloom halo without blowout
      roughness: 0.25,
      metalness: 0.0
    }),
    lanternGlowMat: new THREE.MeshStandardMaterial({
      name: 'SensojiStoneLanternGlowMat',
      color: '#fff0cc',
      emissive: new THREE.Color('#ff9e3d'),
      emissiveIntensity: 1.85,
      roughness: 0.3,
      metalness: 0.0
    }),
    viaductConcreteMat: applyWaterlineWetness(
      new THREE.MeshStandardMaterial({
        name: 'MaglevViaductConcreteMat',
        color: '#a3a5a0',
        map: concreteTex.colorMap,
        bumpMap: concreteTex.bumpMap,
        bumpScale: 0.08,
        roughness: 0.78,
        metalness: 0.04
      }),
      0.65,
      0.20
    ),
    viaductSteelMat: new THREE.MeshStandardMaterial({
      name: 'MaglevViaductSteelMat',
      color: '#4e5660',
      roughness: 0.36,
      metalness: 0.76
    }),
    viaductCoilMat: new THREE.MeshStandardMaterial({
      name: 'MaglevSuperconductingCoilMat',
      color: '#2f3b4b',
      roughness: 0.42,
      metalness: 0.62
    }),
    tunnelDarkMat: new THREE.MeshBasicMaterial({
      name: 'MaglevTunnelInteriorMat',
      color: '#040507'
    })
  };

  // 1. Sculpted Continuous Archipelago Terrain with World-Space Multi-Scale PBR Detail
  const terrainSize = WORLD_LAYOUT.terrainSize || 440;
  const terrainMesh = buildArchipelagoTerrain(terrainSize, terrainSegments, terrainDetailTextures);
  envGroup.add(terrainMesh);

  // 2. Bespoke Architectural Quays, Smooth Causeway, Seawalls, Viaduct & Buried Cliff Portals
  const groundingGroup = buildArchitecturalGrounding(materials);
  envGroup.add(groundingGroup);

  // 3. 3 Depth-Layered Smooth High-Res fBM Mountain Ranges
  const mountains = buildMountainRing();
  envGroup.add(mountains);

  // 4. Organic Multi-Tiered Pines/Cypresses, Broad Coastal Trees, Shoreline Reeds (Layer 1) & Boulders
  const accents = buildBotanicalAndStoneAccents(treeScale, sharedFoliageUniforms);
  envGroup.add(accents);

  // 5. Baked Bathymetry Heightmap + Physical Planar-Reflective Mirror Lagoon Water
  const terrainMinY = -6.0;
  const terrainMaxY = 24.0;
  const bathymetryMap = createBathymetryHeightMap(terrainSize, terrainMinY, terrainMaxY, 256);
  const water = createLagoonWater({
    terrainSize,
    waterLevel: WATER_Y,
    terrainMinY,
    terrainMaxY,
    heightMap: bathymetryMap,
    segments: waterSegments,
    initialMood
  });
  envGroup.add(water.mesh);

  // 6. Subtle Low Atmospheric Lagoon Mist Wisps (strictly on NO_REFLECT_LAYER = 1!)
  const mist = createLagoonMist({
    count: mistCount,
    waterLevel: WATER_Y,
    initialMood
  });
  mist.mesh.layers.set(NO_REFLECT_LAYER);
  envGroup.add(mist.mesh);

  scene.add(envGroup);

  // Strictly deterministic time update driven by injected `t`
  function update(t) {
    water.uniforms.uTime.value = t;
    mist.uniforms.uTime.value = t;
    sharedFoliageUniforms.uTime.value = t;
  }

  function dispose() {
    scene.remove(envGroup);
    envGroup.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.map) m.map.dispose();
          if (m.bumpMap) m.bumpMap.dispose();
          if (m.normalMap) m.normalMap.dispose();
          if (m.roughnessMap) m.roughnessMap.dispose();
          m.dispose();
        }
      }
    });
    bathymetryMap.dispose();
  }

  return {
    group: envGroup,
    terrainMesh,
    waterMesh: water.mesh,
    waterUniforms: water.uniforms,
    mistUniforms: mist.uniforms,
    foliageUniforms: sharedFoliageUniforms,
    getGroundHeight,
    update,
    dispose
  };
}
