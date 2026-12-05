import * as THREE from 'three';
import {
  getHeroSlot,
  getSafeLightingState,
  normalizeAndPlace,
  harmonizeMaterials,
  createContactShadow,
  disposeObject3D
} from './utils.js';

export const HERO_ID = 'emerald-valley-station';

const SRGB2LIN = new Float32Array(256).map((_, i) => {
  const c = i / 255;
  const lin = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  // Lift crushed dark baked AO floor so soffits & concrete undersides preserve architectural detail
  return 0.56 + 0.44 * lin;
});

const SKIP_MESHES = new Set([
  'Lawns:Lawn',
  'Plaza:StoneLight',
  'Plaza:PoolWater',
  'Plaza:Granite',
  'Plaza:SteelDark',
  'LightStrips:LampHead',
  // Old ground-level collar rings for central trunks (now seated cleanly on upper transfer beams)
  'DendriformColumns:Concrete'
]);

const MAX_VIADUCT_X = 114.0;
const MIN_STATION_Z = -56.5;
const MAX_STATION_Z = 58.0;

async function loadStationAssets() {
  // BASE_URL is '/' locally and '/World-/' on GitHub Pages (vite.config.js `base`).
  // (import.meta.env only exists under Vite; the Node fallback below reads from disk.)
  const base = import.meta.env?.BASE_URL ?? '/';
  const jsonUrl = `${base}assets/emerald-valley/station.json`;
  const binUrl = `${base}assets/emerald-valley/station.bin`;

  if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) {
    // Node.js headless verification fallback
    const [{ readFile }, { gunzipSync }, pathMod] = await Promise.all([
      import('node:fs/promises'),
      import('node:zlib'),
      import('node:path')
    ]);
    const rootDir = process.cwd();
    const manifest = JSON.parse(
      await readFile(pathMod.join(rootDir, 'public/assets/emerald-valley/station.json'), 'utf8')
    );
    const raw = await readFile(pathMod.join(rootDir, 'public/assets/emerald-valley/station.bin'));
    const uncompressed = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
    const binBuf = uncompressed.buffer.slice(
      uncompressed.byteOffset,
      uncompressed.byteOffset + uncompressed.byteLength
    );
    return { manifest, binBuf };
  }

  const [jsonRes, binRes] = await Promise.all([fetch(jsonUrl), fetch(binUrl)]);
  if (!jsonRes.ok) throw new Error(`Failed to load ${jsonUrl} (HTTP ${jsonRes.status})`);
  if (!binRes.ok) throw new Error(`Failed to load ${binUrl} (HTTP ${binRes.status})`);

  const manifest = await jsonRes.json();
  const rawBuf = await binRes.arrayBuffer();
  const head = new Uint8Array(rawBuf, 0, 2);

  let binBuf = rawBuf;
  if (head[0] === 0x1f && head[1] === 0x8b) {
    const ds = new DecompressionStream('gzip');
    binBuf = await new Response(new Blob([rawBuf]).stream().pipeThrough(ds)).arrayBuffer();
  }

  return { manifest, binBuf };
}

function makeProceduralTextures() {
  function canvasTex(size, draw, srgb = true) {
    if (typeof document === 'undefined') {
      const data = new Uint8Array(size * size * 4).fill(210);
      const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    }
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  let seed = 4219;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  function speckle(ctx, s, base, spread, n, r) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < n; i++) {
      const v = rnd() * spread - spread / 2;
      const k = v > 0 ? 255 : 0;
      ctx.fillStyle = `rgba(${k},${k},${k},${Math.abs(v)})`;
      ctx.beginPath();
      ctx.arc(rnd() * s, rnd() * s, rnd() * r + 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Living-roof meadow: mottled grass greens with tiny wildflower specks, so the roof
  // gardens read as planted even when the light drops (the old dark-olive soil went black).
  function meadow(ctx, s) {
    ctx.fillStyle = '#7d9a45';
    ctx.fillRect(0, 0, s, s);
    const tufts = ['#5f7f34', '#93ad52', '#6c8a3a', '#a4b85e', '#4f6c2c'];
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = tufts[i % tufts.length];
      ctx.globalAlpha = 0.25 + rnd() * 0.35;
      ctx.beginPath();
      ctx.ellipse(rnd() * s, rnd() * s, 1 + rnd() * 5, 1 + rnd() * 3, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    const flowers = ['#f4f1e6', '#f2d24b', '#e9a3c0', '#c9b6ee'];
    ctx.globalAlpha = 0.9;
    for (let i = 0; i < 520; i++) {
      ctx.fillStyle = flowers[i % flowers.length];
      ctx.fillRect(rnd() * s, rnd() * s, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
  }

  // Smooth architectural cast-in-place concrete texture for platform fascia edges (zero zebra stripes)
  function smoothConcrete(ctx, s) {
    ctx.fillStyle = '#ccc8c0';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      const v = rnd() * 0.08 - 0.04;
      const k = v > 0 ? 255 : 0;
      ctx.fillStyle = `rgba(${k},${k},${k},${Math.abs(v)})`;
      ctx.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 6, 2 + rnd() * 4);
    }
    // Subtle architectural formwork seam lines
    ctx.strokeStyle = 'rgba(72,68,62,0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.5);
    ctx.lineTo(s, s * 0.5);
    ctx.stroke();
  }

  // Brushed architectural steel & warm terrazzo staircase treads + recessed amber nosing accents
  function stairTreads(ctx, s) {
    ctx.fillStyle = '#8e949a';
    ctx.fillRect(0, 0, s, s);
    const steps = 8;
    const stepH = s / steps;
    for (let i = 0; i < steps; i++) {
      const y0 = i * stepH;
      // Warm terrazzo tread surface
      ctx.fillStyle = '#a3a7ac';
      ctx.fillRect(0, y0, s, stepH * 0.56);
      // Brushed stainless steel anti-slip nosing strip
      ctx.fillStyle = '#cdd3d8';
      ctx.fillRect(0, y0 + stepH * 0.52, s, stepH * 0.14);
      // Shaded architectural riser face
      ctx.fillStyle = '#6c727a';
      ctx.fillRect(0, y0 + stepH * 0.66, s, stepH * 0.34);
      // Fine terrazzo aggregate fleck
      for (let k = 0; k < 48; k++) {
        const bright = rnd() > 0.5 ? 235 : 95;
        ctx.fillStyle = `rgba(${bright},${bright - 2},${bright - 4},0.22)`;
        ctx.fillRect(rnd() * s, y0 + rnd() * stepH * 0.52, 2, 2);
      }
    }
  }

  // Emissive mask for warm recessed under-nosing LED step strips on the overpass staircases
  function stairStepGlow(ctx, s) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, s, s);
    const steps = 8;
    const stepH = s / steps;
    for (let i = 0; i < steps; i++) {
      const y0 = i * stepH;
      // Thin warm glow strip tucked cleanly under each tread nosing
      ctx.fillStyle = '#ffd59a';
      ctx.fillRect(s * 0.04, y0 + stepH * 0.64, s * 0.92, Math.max(2, stepH * 0.12));
    }
  }

  return {
    meadow: canvasTex(256, meadow),
    noise: canvasTex(256, (ctx, s) => speckle(ctx, s, '#d8d8d8', 0.35, 2200, 3)),
    smoothConcrete: canvasTex(256, smoothConcrete),
    stairTreads: canvasTex(256, stairTreads),
    stairStepGlow: canvasTex(256, stairStepGlow),
    terrazzo: canvasTex(256, (ctx, s) => speckle(ctx, s, '#cfcdc8', 0.55, 1600, 1.6)),
    paving: canvasTex(256, (ctx, s) => {
      for (let y = 0; y < 2; y++) {
        for (let x = -1; x < 2; x++) {
          const v = 200 + rnd() * 38;
          ctx.fillStyle = `rgb(${v},${v - 4},${v - 9})`;
          ctx.fillRect((x * s) / 2 + ((y % 2) * s) / 4, (y * s) / 2, s / 2, s / 2);
        }
      }
      ctx.strokeStyle = 'rgba(40,40,40,0.52)';
      ctx.lineWidth = 2;
      for (let y = 0; y <= 2; y++) {
        ctx.beginPath();
        ctx.moveTo(0, (y * s) / 2);
        ctx.lineTo(s, (y * s) / 2);
        ctx.stroke();
      }
      for (let y = 0; y < 2; y++) {
        for (let x = 0; x <= 2; x++) {
          const xx = (x * s) / 2 + ((y % 2) * s) / 4;
          ctx.beginPath();
          ctx.moveTo(xx, (y * s) / 2);
          ctx.lineTo(xx, ((y + 1) * s) / 2);
          ctx.stroke();
        }
      }
    }),
    wood: canvasTex(256, (ctx, s) => {
      ctx.fillStyle = '#c99a66';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 70; i++) {
        ctx.strokeStyle = `rgba(90,52,20,${rnd() * 0.18})`;
        ctx.lineWidth = rnd() * 3 + 1;
        const y = rnd() * s;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(s / 3, y + 6, (2 * s) / 3, y - 6, s, y);
        ctx.stroke();
      }
    }),
    pv: canvasTex(128, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      ctx.fillStyle = 'rgba(210,235,230,0.22)';
      ctx.fillRect(0, 0, s, s);
      const n = 7;
      const gap = 2;
      const cell = (s - 8) / n;
      ctx.fillStyle = 'rgba(10,22,48,0.92)';
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          ctx.fillRect(4 + x * cell + gap / 2, 4 + y * cell + gap / 2, cell - gap, cell - gap);
        }
      }
    })
  };
}

function buildCompactGeometry(p, nn, rawIdx, keptIndices, rec, buf, n, opts = {}) {
  const {
    omitColors = false,
    boxProjectSideUVs = false,
    staircaseUVs = false
  } = opts;
  const IdxCtor = rec.idxType === 'u32' ? Uint32Array : Uint16Array;
  const remap = new Int32Array(n).fill(-1);
  let newCount = 0;
  const compactIdx = new IdxCtor(keptIndices.length);
  for (let i = 0; i < keptIndices.length; i++) {
    const oldI = keptIndices[i];
    let ni = remap[oldI];
    if (ni === -1) {
      ni = newCount++;
      remap[oldI] = ni;
    }
    compactIdx[i] = ni;
  }

  const cp = new Float32Array(newCount * 3);
  const cn = new Float32Array(newCount * 3);
  const hasCol = !omitColors && rec.col !== undefined;
  const hasUv = boxProjectSideUVs || staircaseUVs || rec.uv !== undefined;
  const c8 = hasCol ? new Uint8Array(buf, rec.col, n * 3) : null;
  const uvIn = !boxProjectSideUVs && !staircaseUVs && rec.uv !== undefined
    ? new Float32Array(buf, rec.uv, n * 2)
    : null;
  const cc = hasCol ? new Float32Array(newCount * 3) : null;
  const cuv = hasUv ? new Float32Array(newCount * 2) : null;

  for (let oldI = 0; oldI < n; oldI++) {
    const ni = remap[oldI];
    if (ni === -1) continue;
    const px = p[oldI * 3];
    const py = p[oldI * 3 + 1];
    const pz = p[oldI * 3 + 2];
    const nx = nn[oldI * 3];
    const ny = nn[oldI * 3 + 1];
    const nz = nn[oldI * 3 + 2];
    cp[ni * 3] = px;
    cp[ni * 3 + 1] = py;
    cp[ni * 3 + 2] = pz;
    cn[ni * 3] = nx;
    cn[ni * 3 + 1] = ny;
    cn[ni * 3 + 2] = nz;
    if (hasCol) {
      cc[ni * 3] = SRGB2LIN[c8[oldI * 3]];
      cc[ni * 3 + 1] = SRGB2LIN[c8[oldI * 3 + 1]];
      cc[ni * 3 + 2] = SRGB2LIN[c8[oldI * 3 + 2]];
    }
    if (boxProjectSideUVs) {
      const horiz = Math.abs(nx) > Math.abs(nz) ? pz : px;
      cuv[ni * 2] = horiz / 12.0;
      cuv[ni * 2 + 1] = py / 12.0;
    } else if (staircaseUVs) {
      cuv[ni * 2] = pz * 0.25;
      cuv[ni * 2 + 1] = (py - 13.9) * 0.52;
    } else if (uvIn) {
      cuv[ni * 2] = uvIn[oldI * 2];
      cuv[ni * 2 + 1] = uvIn[oldI * 2 + 1];
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(cp, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(cn, 3));
  if (hasCol) g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  if (hasUv) g.setAttribute('uv', new THREE.BufferAttribute(cuv, 2));
  g.setIndex(new THREE.BufferAttribute(compactIdx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function decodeGeometry(buf, rec, options = {}) {
  const {
    clampX = false,
    filterX = false,
    filterZ = false,
    stripBelowY = null,
    stripComponentsBelowY = null,
    stripPoleXAbove = null,
    splitVerticalFaces = false,
    omitColors = false,
    staircaseUVs = false
  } = options;
  const n = rec.count;
  const q = new Uint16Array(buf, rec.pos, n * 3);
  const p = new Float32Array(n * 3);
  const [mx, my, mz] = rec.posMin;
  const [sx, sy, sz] = rec.posScale.map((v) => v / 65535);

  for (let j = 0; j < n * 3; j += 3) {
    let px = mx + q[j] * sx;
    let py = my + q[j + 1] * sy;
    let pz = mz + q[j + 2] * sz;
    if (clampX) {
      px = THREE.MathUtils.clamp(px, -MAX_VIADUCT_X, MAX_VIADUCT_X);
    }
    if (filterZ) {
      pz = THREE.MathUtils.clamp(pz, MIN_STATION_Z, MAX_STATION_Z);
    }
    p[j] = px;
    p[j + 1] = py;
    p[j + 2] = pz;
  }

  const nq = new Int8Array(buf, rec.nrm, n * 3);
  const nn = new Float32Array(n * 3);
  for (let j = 0; j < n * 3; j++) nn[j] = nq[j] / 127;

  const IdxCtor = rec.idxType === 'u32' ? Uint32Array : Uint16Array;
  const rawIdx = new IdxCtor(buf, rec.idx, rec.idxCount);

  // Optional connected-component filter (cleanly strips complete lower white dendriform trunks
  // without leaving jagged clipped triangles below their upper collar nodes)
  let dropVert = null;
  if (stripComponentsBelowY !== null) {
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    const find = (a) => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]];
        a = parent[a];
      }
      return a;
    };
    for (let i = 0; i < rawIdx.length; i += 3) {
      const a = find(rawIdx[i]);
      const b = find(rawIdx[i + 1]);
      const c = find(rawIdx[i + 2]);
      if (a !== b) parent[b] = a;
      if (a !== c) parent[c] = a;
    }
    const compMinY = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      const y = p[i * 3 + 1];
      const prev = compMinY.get(r);
      if (prev === undefined || y < prev) compMinY.set(r, y);
    }
    dropVert = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (compMinY.get(find(i)) < stripComponentsBelowY) {
        dropVert[i] = 1;
      }
    }
  }

  const needsFilter =
    filterX ||
    filterZ ||
    stripBelowY !== null ||
    stripComponentsBelowY !== null ||
    stripPoleXAbove !== null ||
    splitVerticalFaces ||
    omitColors ||
    staircaseUVs;

  if (needsFilter) {
    const kept = [];
    const verticalKept = splitVerticalFaces ? [] : null;
    for (let i = 0; i < rawIdx.length; i += 3) {
      const a = rawIdx[i];
      const b = rawIdx[i + 1];
      const c = rawIdx[i + 2];
      if (dropVert && (dropVert[a] || dropVert[b] || dropVert[c])) continue;
      if (filterX) {
        if (
          Math.abs(p[a * 3]) > MAX_VIADUCT_X + 2 ||
          Math.abs(p[b * 3]) > MAX_VIADUCT_X + 2 ||
          Math.abs(p[c * 3]) > MAX_VIADUCT_X + 2
        ) {
          continue;
        }
      }
      if (stripBelowY !== null) {
        const minY = Math.min(p[a * 3 + 1], p[b * 3 + 1], p[c * 3 + 1]);
        if (minY < stripBelowY) continue;
      }
      if (stripPoleXAbove !== null) {
        const minX = Math.min(p[a * 3], p[b * 3], p[c * 3]);
        const minY = Math.min(p[a * 3 + 1], p[b * 3 + 1], p[c * 3 + 1]);
        if (minX > stripPoleXAbove && minY < 13.5) continue;
      }
      if (splitVerticalFaces) {
        const avgNy = Math.abs((nn[a * 3 + 1] + nn[b * 3 + 1] + nn[c * 3 + 1]) / 3);
        if (avgNy < 0.5) {
          verticalKept.push(a, b, c);
          continue;
        }
      }
      kept.push(a, b, c);
    }

    const mainGeo = kept.length
      ? buildCompactGeometry(p, nn, rawIdx, kept, rec, buf, n, { omitColors, staircaseUVs })
      : null;

    if (splitVerticalFaces) {
      const fasciaGeo = verticalKept.length
        ? buildCompactGeometry(p, nn, rawIdx, verticalKept, rec, buf, n, {
            omitColors: true,
            boxProjectSideUVs: true
          })
        : null;
      return { mainGeo, fasciaGeo };
    }
    return mainGeo;
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  if (rec.col !== undefined) {
    const c8 = new Uint8Array(buf, rec.col, n * 3);
    const col = new Float32Array(n * 3);
    for (let j = 0; j < n * 3; j++) col[j] = SRGB2LIN[c8[j]];
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  if (rec.uv !== undefined) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, rec.uv, n * 2).slice(), 2));
  }
  g.setIndex(new THREE.BufferAttribute(rawIdx.slice(), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export async function init(sharedContext = {}) {
  const slot = getHeroSlot(sharedContext, HERO_ID);
  const { manifest, binBuf } = await loadStationAssets();
  const tex = makeProceduralTextures();

  const std = (o) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o });
  const glowMats = [];
  function lit(o, color, baseStrength) {
    const m = std({ ...o, emissive: new THREE.Color(color), emissiveIntensity: baseStrength * 0.45 });
    glowMats.push([m, baseStrength]);
    return m;
  }

  // Dedicated twilight-responsive bounce materials for warm 2,800K blue-hour station canopy glow
  const twilightBounceMats = [];
  function withWarmCanopyBounce(mat, peakEmissive, colorHex = 0xffae52) {
    mat.emissive = new THREE.Color(colorHex);
    mat.emissiveIntensity = 0.0;
    twilightBounceMats.push([mat, peakEmissive]);
    return mat;
  }

  const MAT = {
    Timber: std({ color: 0xd0a87b, roughness: 0.56, map: tex.wood, envMapIntensity: 1.02 }),
    TimberCanopy: withWarmCanopyBounce(
      std({ color: 0xd2a97c, roughness: 0.54, map: tex.wood, envMapIntensity: 1.04 }),
      0.16,
      0xffa84c
    ),
    SteelWhite: std({ color: 0xdadcd7, roughness: 0.34, metalness: 0.14, envMapIntensity: 1.08 }),
    DendriformWhite: withWarmCanopyBounce(
      std({ color: 0xe0e2dd, roughness: 0.32, metalness: 0.12, envMapIntensity: 1.10 }),
      0.24,
      0xffb560
    ),
    SteelDark: std({ color: 0x2c333a, roughness: 0.42, metalness: 0.65, envMapIntensity: 0.95 }),
    // Readable brushed architectural steel & warm terrazzo staircase with recessed amber step accent glow
    Staircase: lit(
      {
        color: 0x9aa0a6,
        map: tex.stairTreads,
        emissiveMap: tex.stairStepGlow,
        roughness: 0.42,
        metalness: 0.24,
        envMapIntensity: 1.05
      },
      0xffbe73,
      0.85
    ),
    Mullion: std({ color: 0x353c44, roughness: 0.36, metalness: 0.72, envMapIntensity: 0.95 }),
    Corten: std({ color: 0x8f4926, roughness: 0.76, metalness: 0.12, envMapIntensity: 0.92 }),
    Glass: std({
      color: 0xd4efe8,
      roughness: 0.06,
      metalness: 0.15,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      envMapIntensity: 1.35
    }),
    SolarGlass: std({
      color: 0xe2f5f0,
      map: tex.pv,
      roughness: 0.18,
      metalness: 0.32,
      transparent: true,
      opacity: 0.60,
      depthWrite: false,
      envMapIntensity: 1.15
    }),
    Concrete: std({ color: 0xb2afa8, roughness: 0.78, map: tex.noise, envMapIntensity: 0.98 }),
    ConcreteFascia: std({
      color: 0xbeb9b1,
      roughness: 0.72,
      metalness: 0.04,
      map: tex.smoothConcrete,
      envMapIntensity: 0.98
    }),
    FasciaTrim: std({ color: 0x45494e, roughness: 0.46, metalness: 0.42, envMapIntensity: 1.0 }),
    ConcreteDark: std({ color: 0x7a838c, roughness: 0.78, map: tex.noise, envMapIntensity: 0.98 }),
    Paving: std({ color: 0xa6a098, roughness: 0.54, map: tex.paving, envMapIntensity: 0.96 }),
    Terrazzo: std({ color: 0xb4b0a9, roughness: 0.30, map: tex.terrazzo, envMapIntensity: 0.98 }),
    Granite: std({ color: 0x262a2e, roughness: 0.34, envMapIntensity: 0.92 }),
    StoneLight: std({ color: 0xd2cdc3, roughness: 0.50, envMapIntensity: 0.96 }),
    Soil: std({ color: 0xffffff, roughness: 0.9, map: tex.meadow, envMapIntensity: 0.9 }),
    Tactile: std({ color: 0xd4ac18, roughness: 0.50, envMapIntensity: 0.92 }),
    Rubber: std({ color: 0x3c434b, roughness: 0.46, metalness: 0.26, envMapIntensity: 1.0 }),
    SteelMesh: std({
      color: 0x8a8d8f,
      roughness: 0.4,
      metalness: 0.75,
      transparent: true,
      opacity: 0.38,
      depthWrite: false
    }),
    TrainBody: new THREE.MeshPhysicalMaterial({
      color: 0xe6ebeb,
      roughness: 0.20,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06
    }),
    TrainStripe: std({ color: 0x0b6b45, roughness: 0.25, metalness: 0.55 }),
    TrainSkirt: std({ color: 0x1b2024, roughness: 0.42, metalness: 0.52 }),
    TrainWindow: lit({ color: 0x070a0e, roughness: 0.06, metalness: 0.22 }, 0xffd09a, 1.35),
    Headlight: lit({ color: 0x121417, roughness: 0.08 }, 0xfff2da, 2.0),
    LED: lit({ color: 0xd9d6cf, roughness: 0.3 }, 0xffb86b, 1.85),
    NodeLight: lit({ color: 0xffe4be, roughness: 0.25 }, 0xffbe6b, 2.0),
    SignGlow: lit({ color: 0xc9cfc8, roughness: 0.35, metalness: 0.5 }, 0x9cffc8, 1.6),
    Display: lit({ color: 0x06160f, roughness: 0.25 }, 0x5affa0, 1.2)
  };

  const aoMats = new Map();
  function withAO(name) {
    const base = MAT[name] || MAT.Concrete;
    if (base.vertexColors) return base;
    if (!aoMats.has(name)) {
      const m = base.clone();
      m.vertexColors = true;
      aoMats.set(name, m);
      const entry = glowMats.find(([g]) => g === base);
      if (entry) glowMats.push([m, entry[1]]);
      const bounceEntry = twilightBounceMats.find(([g]) => g === base);
      if (bounceEntry) twilightBounceMats.push([m, bounceEntry[1]]);
    }
    return aoMats.get(name);
  }

  const innerGroup = new THREE.Group();
  innerGroup.name = 'EmeraldValleyStationInner';

  const stationCore = new THREE.Group();
  stationCore.name = 'EmeraldValleyPavilionCore';
  innerGroup.add(stationCore);

  // Decode all station.bin architectural meshes with surgical under-deck, fascia & staircase cleanup
  for (const rec of manifest.meshes) {
    if (rec.file !== 'station.bin') continue;
    if (rec.material === 'People') continue;
    if (SKIP_MESHES.has(rec.name)) continue;

    const isDarkViaduct = rec.name === 'Decks:ConcreteDark';
    const isConcreteDeck = rec.name === 'Decks:Concrete';
    const isPaving = rec.name === 'Decks:Paving';
    const isDendriform = rec.name === 'DendriformColumns:SteelWhite';
    const isBridgeWhite = rec.name === 'BridgeAndWalks:SteelWhite';
    const isOverpassStair = rec.name === 'BridgeAndWalks:SteelDark';
    const isTimberRoof = rec.name === 'RoofFrame:Timber';

    const decoded = decodeGeometry(binBuf, rec, {
      clampX: isDarkViaduct,
      filterX: isConcreteDeck,
      filterZ: isPaving,
      // Strip ALL hanging short concrete pier stubs (Y < 12.38) cleanly from Decks:Concrete;
      // full-height tapered grounded piers below replace them with zero gaps or mid-air stubs!
      stripBelowY: isConcreteDeck ? 12.38 : null,
      // Strip the 4 lower central dendriform white poles cleanly right up to their collar hubs (Y >= 12.90)
      // so ZERO white poles poke through into the lower plaza or reflecting pool!
      stripComponentsBelowY: isDendriform ? 12.0 : null,
      // Strip the lone stray east white pole (X = 111, Y < 13.5) outside the station end
      stripPoleXAbove: isBridgeWhite ? 109.5 : null,
      // Split Decks:Paving vertical fascia edges onto smooth cast-concrete UVs (eliminates zebra striping!)
      splitVerticalFaces: isPaving,
      omitColors: isOverpassStair,
      staircaseUVs: isOverpassStair
    });

    if (isPaving && decoded && typeof decoded === 'object' && 'mainGeo' in decoded) {
      if (decoded.mainGeo && decoded.mainGeo.index && decoded.mainGeo.index.count > 0) {
        const mat = decoded.mainGeo.attributes.color ? withAO('Paving') : MAT.Paving;
        const deckMesh = new THREE.Mesh(decoded.mainGeo, mat);
        deckMesh.name = rec.name;
        deckMesh.castShadow = !!rec.castShadow;
        deckMesh.receiveShadow = true;
        stationCore.add(deckMesh);
      }
      if (decoded.fasciaGeo && decoded.fasciaGeo.index && decoded.fasciaGeo.index.count > 0) {
        const fasciaMesh = new THREE.Mesh(decoded.fasciaGeo, MAT.ConcreteFascia);
        fasciaMesh.name = 'Decks:PavingFascia';
        fasciaMesh.castShadow = true;
        fasciaMesh.receiveShadow = true;
        stationCore.add(fasciaMesh);
      }
      continue;
    }

    const g = decoded;
    if (!g || !g.index || g.index.count === 0) {
      if (g) g.dispose();
      continue;
    }

    let matKey = rec.material;
    if (isOverpassStair) matKey = 'Staircase';
    else if (isDendriform) matKey = 'DendriformWhite';
    else if (isTimberRoof) matKey = 'TimberCanopy';

    const mat = g.attributes.color && !isOverpassStair ? withAO(matKey) : MAT[matKey] || MAT.Concrete;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = rec.name;
    mesh.castShadow = !!rec.castShadow && rec.material !== 'Glass' && rec.material !== 'SolarGlass';
    mesh.receiveShadow = true;
    if (rec.material === 'Glass' || rec.material === 'SolarGlass' || rec.material === 'SteelMesh') {
      mesh.userData.noShadowCast = true;
    }
    stationCore.add(mesh);
  }

  // Crisp architectural bevel drip-trim framing the platform fascia edges (zero zebra striping, zero acne)
  {
    const trimGroup = new THREE.Group();
    trimGroup.name = 'EmeraldPlatformFasciaTrim';
    trimGroup.userData.excludeFromBounds = true;
    const longEdgeGeo = new THREE.BoxGeometry(208.2, 0.14, 0.22);
    const shortEdgeGeo = new THREE.BoxGeometry(0.22, 0.14, 20.4);
    for (const ty of [13.86, 12.74]) {
      for (const tz of [MAX_STATION_Z + 0.04, MIN_STATION_Z - 0.04]) {
        const bar = new THREE.Mesh(longEdgeGeo, MAT.FasciaTrim);
        bar.position.set(0, ty, tz);
        bar.userData.excludeFromBounds = true;
        trimGroup.add(bar);
      }
      for (const tx of [-104.04, 104.04]) {
        for (const zc of [48.0, -47.25]) {
          const endBar = new THREE.Mesh(shortEdgeGeo, MAT.FasciaTrim);
          endBar.position.set(tx, ty, zc);
          endBar.userData.excludeFromBounds = true;
          trimGroup.add(endBar);
        }
      }
    }
    // Sleek brushed-steel side stringer trim along the 4 overpass staircase flights
    const stringerLen = Math.hypot(10.5, 5.7);
    const stringerPitch = Math.atan2(5.7, 10.5);
    const stringerGeo = new THREE.BoxGeometry(stringerLen, 0.34, 0.16);
    for (const sz of [-34.04, -29.96, 29.96, 34.04]) {
      for (const dir of [-1, 1]) {
        const str = new THREE.Mesh(stringerGeo, MAT.FasciaTrim);
        str.position.set(dir * 11.25, 16.75, sz);
        str.rotation.z = -dir * stringerPitch;
        str.userData.excludeFromBounds = true;
        trimGroup.add(str);
      }
    }
    stationCore.add(trimGroup);
  }

  // Full-height tapered architectural concrete support piers & upper cross-transfer beams:
  // Every outer wing pier spans solidly from plaza y = -0.78 up into the slab soffit (y = 12.40),
  // every viaduct pier spans from y = -0.78 up into the guideway soffit (y = 10.60),
  // and 4 cast-concrete cross-transfer beams + pedestals support the 4 central dendriform hubs cleanly
  // above the open lower plaza & dark-obsidian reflecting pool!
  {
    const pierGroup = new THREE.Group();
    pierGroup.name = 'EmeraldStationWingAndDockingPiers';

    // 1. Outer platform wing tapered piers along north & south platform soffits (z = +-31.0 native)
    const wingPierH = 13.28; // spans solidly from y = -0.78 up to y = 12.50 (embedded flush inside 12.40 soffit!)
    const wingShaftGeo = new THREE.CylinderGeometry(1.05, 1.38, wingPierH, 8);
    const wingCapGeo = new THREE.BoxGeometry(3.4, 0.95, 3.6);
    const wingPlinthGeo = new THREE.BoxGeometry(3.1, 0.72, 3.1);

    for (const pz of [-31.0, 31.0]) {
      for (const px of [-92.0, -56.0, -20.0, 20.0, 56.0, 92.0]) {
        const shaft = new THREE.Mesh(wingShaftGeo, MAT.Concrete);
        shaft.position.set(px, -0.78 + wingPierH * 0.5, pz);
        shaft.rotation.y = Math.PI / 8;
        pierGroup.add(shaft);

        const cap = new THREE.Mesh(wingCapGeo, MAT.ConcreteDark);
        cap.position.set(px, 12.05, pz);
        pierGroup.add(cap);

        const plinth = new THREE.Mesh(wingPlinthGeo, MAT.ConcreteDark);
        plinth.position.set(px, -0.42, pz);
        pierGroup.add(plinth);
      }
    }

    // 2. Full-height viaduct guideway support piers & west/east portal docking piers (z = +-24.0)
    const dockPierH = 11.45; // spans cleanly from y = -0.78 up to viaduct soffit y = 10.67
    const dockShaftGeo = new THREE.CylinderGeometry(1.18, 1.56, dockPierH, 8);
    const dockCapGeo = new THREE.BoxGeometry(3.8, 1.15, 4.6);
    const dockPlinthGeo = new THREE.BoxGeometry(3.5, 0.78, 3.5);

    for (const pz of [-24.0, 24.0]) {
      for (const px of [-112.0, -74.0, -36.0, 0.0, 36.0, 74.0, 112.0]) {
        const shaft = new THREE.Mesh(dockShaftGeo, MAT.Concrete);
        shaft.position.set(px, -0.78 + dockPierH * 0.5, pz);
        shaft.rotation.y = Math.PI / 8;
        pierGroup.add(shaft);

        const cap = new THREE.Mesh(dockCapGeo, MAT.ConcreteDark);
        cap.position.set(px, 10.42, pz);
        pierGroup.add(cap);

        const plinth = new THREE.Mesh(dockPlinthGeo, MAT.ConcreteDark);
        plinth.position.set(px, -0.39, pz);
        pierGroup.add(plinth);
      }
    }

    // 3. Four architectural cast-concrete cross-transfer beams & sculpted collar pedestals supporting
    // the 4 central upper-deck dendriform hubs cleanly above the open plaza & reflecting pool
    const transferBeamGeo = new THREE.BoxGeometry(2.4, 1.15, 48.0);
    const pedestalGeo = new THREE.CylinderGeometry(1.05, 1.38, 1.05, 12);
    const centralHubs = [
      [-81.0, 13.55],
      [-27.0, 10.89],
      [27.0, 2.52],
      [81.0, 4.99]
    ];
    for (const [hx, hz] of centralHubs) {
      const beam = new THREE.Mesh(transferBeamGeo, MAT.Concrete);
      beam.position.set(hx, 12.25, 0);
      pierGroup.add(beam);

      const ped = new THREE.Mesh(pedestalGeo, MAT.ConcreteDark);
      ped.position.set(hx, 13.02, hz);
      pierGroup.add(ped);
    }

    // 4. Grounded architectural concrete plinth beneath the west spiral stair core (-104.0, -12.6)
    const spiralPlinthH = 3.45; // -0.78 .. +2.67
    const spiralPlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 1.05, spiralPlinthH, 10),
      MAT.ConcreteDark
    );
    spiralPlinth.position.set(-104.0, -0.78 + spiralPlinthH * 0.5, -12.6);
    pierGroup.add(spiralPlinth);

    stationCore.add(pierGroup);
  }

  // Deep dark-obsidian / twilight-mirror architectural reflecting pool nestled cleanly in the lower plaza:
  // Subtle capillary ripple normals, dark teal-indigo base albedo (#0b1c22), restrained Fresnel sky
  // reflection synced to shared lighting, and warm 2,800K station-canopy light reflection at blue hour.
  const poolUniforms = {
    uEvTime: { value: 0 },
    uEvSunDir: { value: new THREE.Vector3(-0.6, 0.4, 0.6).normalize() },
    uEvSunColor: { value: new THREE.Color(0xffe6be) },
    uEvSkyZenith: { value: new THREE.Color(0x1f3559) },
    uEvSkyHorizon: { value: new THREE.Color(0xe5ab7d) },
    uEvTwilight: { value: 0.15 }
  };

  const poolMat = new THREE.ShaderMaterial({
    name: 'EmeraldObsidianPoolShader',
    uniforms: poolUniforms,
    transparent: false,
    depthWrite: true,
    vertexShader: /* glsl */`
      varying vec2 vPoolUv;
      varying vec3 vPoolW;
      void main() {
        vPoolUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPoolW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uEvTime;
      uniform vec3 uEvSunDir;
      uniform vec3 uEvSunColor;
      uniform vec3 uEvSkyZenith;
      uniform vec3 uEvSkyHorizon;
      uniform float uEvTwilight;
      varying vec2 vPoolUv;
      varying vec3 vPoolW;
      void main() {
        // Gentle architectural wind-sheltered basin capillary ripples
        vec2 p = vPoolUv * vec2(22.0, 6.5);
        float w1 = sin(p.x * 1.15 + uEvTime * 0.95) * 0.5 + cos(p.y * 1.7 - uEvTime * 0.8) * 0.5;
        float w2 = sin(p.x * 2.4 - p.y * 1.9 + uEvTime * 1.35) * 0.35;
        vec3 N = normalize(vec3((w1 + w2) * 0.022, 1.0, (cos(p.x * 0.9 + uEvTime * 0.75) - w2) * 0.022));
        vec3 V = normalize(cameraPosition - vPoolW);
        float NoV = max(dot(N, V), 0.0);

        // Restrained physical Schlick Fresnel (dark obsidian mirror, never a bright cyan sticker)
        float fresnel = clamp(0.03 + 0.58 * pow(1.0 - NoV, 4.0), 0.03, 0.62);

        // Deep dark-obsidian / twilight teal-indigo water body (#0b1c22 linear equivalent)
        vec3 obsidianBase = mix(vec3(0.005, 0.014, 0.018), vec3(0.002, 0.006, 0.010), uEvTwilight);

        // Restrained reflected sky gradient darkened by architectural canopy occlusion above
        vec3 R = reflect(-V, N);
        float rUp = clamp(R.y, 0.0, 1.0);
        vec3 skyRefl = mix(uEvSkyHorizon, uEvSkyZenith, pow(rUp, 0.65)) * mix(0.28, 0.22, uEvTwilight);

        // Warm 2,800K architectural station-canopy light reflections shimmering down the basin at dusk/blue hour
        float lightRow = 0.5 + 0.5 * cos((vPoolUv.x - 0.5) * 6.28318 * 4.0);
        float centerRibbon = exp(-pow((vPoolUv.y - 0.5) * 3.1, 2.0));
        float rippleMod = 0.78 + 0.22 * sin(p.x * 1.8 + p.y * 2.2 + uEvTime * 1.1);
        vec3 canopyBounce = vec3(1.0, 0.64, 0.28) * (0.12 + 0.42 * pow(lightRow, 2.2)) * centerRibbon * rippleMod;
        float warmMask = smoothstep(0.18, 0.85, uEvTwilight);

        vec3 col = mix(obsidianBase, skyRefl, fresnel) + canopyBounce * (0.04 + 0.24 * warmMask) * (0.35 + 0.65 * fresnel);

        // Subtle rim-edge basin contact darkening
        float edgeX = smoothstep(0.0, 0.04, vPoolUv.x) * smoothstep(0.0, 0.04, 1.0 - vPoolUv.x);
        float edgeY = smoothstep(0.0, 0.08, vPoolUv.y) * smoothstep(0.0, 0.08, 1.0 - vPoolUv.y);
        col *= mix(0.45, 1.0, edgeX * edgeY);

        // Restrained sun glint strictly when sun is above horizon
        vec3 L = normalize(uEvSunDir);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 160.0) * smoothstep(0.02, 0.14, L.y);
        col += uEvSunColor * spec * 0.48;

        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    `
  });

  const poolRim = new THREE.Mesh(new THREE.BoxGeometry(88, 0.55, 16.5), MAT.Granite);
  poolRim.position.set(0, -0.45, 0);
  poolRim.name = 'EmeraldReflectingPoolBasin';
  stationCore.add(poolRim);

  const poolWater = new THREE.Mesh(new THREE.PlaneGeometry(86.4, 15.0), poolMat);
  poolWater.rotation.x = -Math.PI / 2;
  poolWater.position.set(0, -0.14, 0);
  poolWater.name = 'EmeraldReflectingPoolWater';
  poolWater.userData.noShadowCast = true;
  poolWater.userData.excludeFromBounds = true;
  stationCore.add(poolWater);

  // Built-in placeholder trains are intentionally omitted so the dedicated JR Central L0 Series
  // SCMaglev consists (`l0-scmaglev`) glide cleanly along both elevated viaduct tracks with zero overlap.

  // Normalize scale and ground flush on coastal terrace (groundY = 3.2) using stationCore bounds
  const { outerGroup, bounds, scaleApplied, localSize } = normalizeAndPlace(innerGroup, slot, {
    useTargetScale: true,
    centerXZ: true,
    groundYToZero: true,
    boundsSource: stationCore
  });

  // Subtle grounded contact-AO shadow beneath colonnade & terrace
  const contactAO = createContactShadow(localSize.x * 0.48, localSize.z * 0.48, 0.24);
  outerGroup.add(contactAO);

  harmonizeMaterials(outerGroup, sharedContext, {
    maxEmissive: 2.0,
    castShadow: true,
    receiveShadow: true
  });

  // Ensure all station architectural meshes stay on Layer 0 so they reflect cleanly in the mirror lagoon
  outerGroup.traverse((obj) => {
    if (obj.isMesh || obj.isInstancedMesh) {
      obj.layers.set(0);
    }
  });

  // 6 calibrated warm 2,800K architectural PointLights arrayed under the undulating timber diagrid canopy
  // and along the L0 Maglev concourse so the station radiates inviting warm amber light during
  // Act 3 (30-46s) and especially the Blue-Hour Finale (74-90s) across the tree-columns and lagoon!
  const canopyLights = [];
  const canopyLightRig = new THREE.Group();
  canopyLightRig.name = 'EmeraldCanopyWarmLights';
  const toOuter = (nx, ny, nz) => [
    (nx + innerGroup.position.x) * scaleApplied,
    (ny + innerGroup.position.y) * scaleApplied,
    (nz + innerGroup.position.z) * scaleApplied
  ];
  const canopyLightSpecs = [
    // Four main overhead timber diagrid canopy pools spanning full station length
    { pos: toOuter(-72, 23.5, 4), color: 0xffb966, baseIntensity: 26.0, distance: 34.0, decay: 1.6 },
    { pos: toOuter(-24, 24.5, 2), color: 0xffb966, baseIntensity: 28.0, distance: 34.0, decay: 1.6 },
    { pos: toOuter(24, 24.5, 2), color: 0xffb966, baseIntensity: 28.0, distance: 34.0, decay: 1.6 },
    { pos: toOuter(72, 23.5, 4), color: 0xffb966, baseIntensity: 26.0, distance: 34.0, decay: 1.6 },
    // Two platform-level warm concourse lights illuminating the south lagoon facade, tree-columns & L0 train
    { pos: toOuter(-42, 18.8, 30), color: 0xffbe70, baseIntensity: 22.0, distance: 34.0, decay: 1.6 },
    { pos: toOuter(42, 18.8, 30), color: 0xffbe70, baseIntensity: 22.0, distance: 34.0, decay: 1.6 }
  ];
  for (let i = 0; i < canopyLightSpecs.length; i++) {
    const sp = canopyLightSpecs[i];
    const pl = new THREE.PointLight(sp.color, sp.baseIntensity * 0.2, sp.distance, sp.decay);
    pl.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
    pl.castShadow = false;
    pl.layers.set(0);
    canopyLightRig.add(pl);
    canopyLights.push({ light: pl, baseIntensity: sp.baseIntensity, phase: i * 1.07 });
  }
  outerGroup.add(canopyLightRig);

  function update(t, _dt = 0.016, proximity = 0.0) {
    const ls = getSafeLightingState(sharedContext);
    const tw = THREE.MathUtils.clamp(ls.twilightFactor ?? 0.1, 0, 1);
    const twEase = tw * tw * (3.0 - 2.0 * tw);

    poolUniforms.uEvTime.value = t;
    poolUniforms.uEvSunDir.value.copy(ls.sunDir);
    poolUniforms.uEvSunColor.value.copy(ls.sunColor);
    poolUniforms.uEvSkyZenith.value.copy(ls.skyZenith || ls.skyColor);
    poolUniforms.uEvSkyHorizon.value.copy(ls.skyHorizon || ls.skyColor);
    poolUniforms.uEvTwilight.value = twEase;

    // Warm roof node lights, LED strips, staircase step glow, and signage respond smoothly to twilight
    const glowLevel = THREE.MathUtils.lerp(0.42, 1.12, twEase) * (1.0 + 0.14 * proximity);
    const pulse = 0.97 + 0.03 * Math.sin(t * 1.4);
    for (const [mat, maxS] of glowMats) {
      mat.emissiveIntensity = Math.min(maxS * glowLevel * pulse, 2.05);
    }

    // Warm subtle 2,800K emissive bounce on white dendriform tree-columns & timber diagrid ribs at blue hour
    for (const [mat, peak] of twilightBounceMats) {
      mat.emissiveIntensity = peak * twEase * (1.0 + 0.08 * proximity);
    }

    // Calibrated 2,800K warm canopy PointLights swelling smoothly into sunset & blue hour
    const lightGain = THREE.MathUtils.lerp(0.18, 1.18, twEase) * (1.0 + 0.10 * proximity);
    for (let i = 0; i < canopyLights.length; i++) {
      const cl = canopyLights[i];
      const shimmer = 0.98 + 0.02 * Math.sin(t * 1.15 + cl.phase);
      cl.light.intensity = cl.baseIntensity * lightGain * shimmer;
    }
  }

  update(0, 0.016, 0);

  function dispose() {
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
