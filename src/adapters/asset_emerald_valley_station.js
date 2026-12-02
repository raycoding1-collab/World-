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
  'LightStrips:LampHead'
]);

const MAX_VIADUCT_X = 114.0;
const MIN_STATION_Z = -56.5;
const MAX_STATION_Z = 58.0;

async function loadStationAssets() {
  const jsonUrl = '/assets/emerald-valley/station.json';
  const binUrl = '/assets/emerald-valley/station.bin';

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

  return {
    meadow: canvasTex(256, meadow),
    noise: canvasTex(256, (ctx, s) => speckle(ctx, s, '#d8d8d8', 0.35, 2200, 3)),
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

function decodeGeometry(buf, rec, options = {}) {
  const { clampX = false, filterX = false, filterZ = false, groundPiers = false } = options;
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
    // Ground the station's hanging sub-track viaduct pier footings flush to y = -0.78 native (groundY = 3.2m world!)
    if (groundPiers && py < 8.0 && Math.abs(Math.abs(pz) - 24.0) < 2.2) {
      py = -0.78;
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

  const g = new THREE.BufferGeometry();

  if (filterX || filterZ) {
    const kept = [];
    for (let i = 0; i < rawIdx.length; i += 3) {
      const a = rawIdx[i];
      const b = rawIdx[i + 1];
      const c = rawIdx[i + 2];
      if (filterX) {
        const ax = Math.abs(p[a * 3]);
        const bx = Math.abs(p[b * 3]);
        const cx = Math.abs(p[c * 3]);
        if (ax > MAX_VIADUCT_X + 2 || bx > MAX_VIADUCT_X + 2 || cx > MAX_VIADUCT_X + 2) {
          continue;
        }
      }
      kept.push(a, b, c);
    }

    // Compact vertex attributes to only referenced vertices so boundingBox is exact
    const remap = new Int32Array(n).fill(-1);
    let newCount = 0;
    const compactIdx = new IdxCtor(kept.length);
    for (let i = 0; i < kept.length; i++) {
      const oldI = kept[i];
      let ni = remap[oldI];
      if (ni === -1) {
        ni = newCount++;
        remap[oldI] = ni;
      }
      compactIdx[i] = ni;
    }

    const cp = new Float32Array(newCount * 3);
    const cn = new Float32Array(newCount * 3);
    const hasCol = rec.col !== undefined;
    const hasUv = rec.uv !== undefined;
    const c8 = hasCol ? new Uint8Array(buf, rec.col, n * 3) : null;
    const uvIn = hasUv ? new Float32Array(buf, rec.uv, n * 2) : null;
    const cc = hasCol ? new Float32Array(newCount * 3) : null;
    const cuv = hasUv ? new Float32Array(newCount * 2) : null;

    for (let oldI = 0; oldI < n; oldI++) {
      const ni = remap[oldI];
      if (ni === -1) continue;
      cp[ni * 3] = p[oldI * 3];
      cp[ni * 3 + 1] = p[oldI * 3 + 1];
      cp[ni * 3 + 2] = p[oldI * 3 + 2];
      cn[ni * 3] = nn[oldI * 3];
      cn[ni * 3 + 1] = nn[oldI * 3 + 1];
      cn[ni * 3 + 2] = nn[oldI * 3 + 2];
      if (hasCol) {
        cc[ni * 3] = SRGB2LIN[c8[oldI * 3]];
        cc[ni * 3 + 1] = SRGB2LIN[c8[oldI * 3 + 1]];
        cc[ni * 3 + 2] = SRGB2LIN[c8[oldI * 3 + 2]];
      }
      if (hasUv) {
        cuv[ni * 2] = uvIn[oldI * 2];
        cuv[ni * 2 + 1] = uvIn[oldI * 2 + 1];
      }
    }

    g.setAttribute('position', new THREE.BufferAttribute(cp, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(cn, 3));
    if (hasCol) g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    if (hasUv) g.setAttribute('uv', new THREE.BufferAttribute(cuv, 2));
    g.setIndex(new THREE.BufferAttribute(compactIdx, 1));
  } else {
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
  }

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

  const MAT = {
    Timber: std({ color: 0xd0a87b, roughness: 0.56, map: tex.wood, envMapIntensity: 1.02 }),
    SteelWhite: std({ color: 0xdadcd7, roughness: 0.34, metalness: 0.14, envMapIntensity: 1.08 }),
    SteelDark: std({ color: 0x2c333a, roughness: 0.42, metalness: 0.65, envMapIntensity: 0.95 }),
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
    ConcreteDark: std({ color: 0x7a838c, roughness: 0.78, map: tex.noise, envMapIntensity: 0.98 }),
    Paving: std({ color: 0xa6a098, roughness: 0.54, map: tex.paving, envMapIntensity: 0.96 }),
    Terrazzo: std({ color: 0xb4b0a9, roughness: 0.30, map: tex.terrazzo, envMapIntensity: 0.98 }),
    Granite: std({ color: 0x262a2e, roughness: 0.28, envMapIntensity: 0.92 }),
    StoneLight: std({ color: 0xd2cdc3, roughness: 0.50, envMapIntensity: 0.96 }),
    Soil: std({ color: 0xffffff, roughness: 0.9, map: tex.meadow, envMapIntensity: 0.9 }),
    Tactile: std({ color: 0xd4ac18, roughness: 0.50, envMapIntensity: 0.92 }),
    Rubber: std({ color: 0x1e2024, roughness: 0.65, envMapIntensity: 0.85 }),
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
    LED: lit({ color: 0xd9d6cf, roughness: 0.3 }, 0xffb86b, 1.65),
    NodeLight: lit({ color: 0xd9d6cf, roughness: 0.3 }, 0xffc882, 1.85),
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
    }
    return aoMats.get(name);
  }

  const innerGroup = new THREE.Group();
  innerGroup.name = 'EmeraldValleyStationInner';

  const stationCore = new THREE.Group();
  stationCore.name = 'EmeraldValleyPavilionCore';
  innerGroup.add(stationCore);

  // Decode all station.bin architectural meshes with viaduct X/Z clipping
  for (const rec of manifest.meshes) {
    if (rec.file !== 'station.bin') continue;
    if (rec.material === 'People') continue;
    if (SKIP_MESHES.has(rec.name)) continue;

    const isDarkViaduct = rec.name === 'Decks:ConcreteDark';
    const isConcreteDeck = rec.name === 'Decks:Concrete';
    const isPaving = rec.name === 'Decks:Paving';

    const g = decodeGeometry(binBuf, rec, {
      clampX: isDarkViaduct,
      filterX: isConcreteDeck,
      filterZ: isPaving,
      groundPiers: isConcreteDeck
    });

    if (!g.index || g.index.count === 0) {
      g.dispose();
      continue;
    }

    const mat = g.attributes.color ? withAO(rec.material) : MAT[rec.material] || MAT.Concrete;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = rec.name;
    mesh.castShadow = !!rec.castShadow && rec.material !== 'Glass' && rec.material !== 'SolarGlass';
    mesh.receiveShadow = true;
    if (rec.material === 'Glass' || rec.material === 'SolarGlass' || rec.material === 'SteelMesh') {
      mesh.userData.noShadowCast = true;
    }
    stationCore.add(mesh);
  }

  // Architectural tapered concrete support piers & structural transfer beams grounding
  // the outer station platform wings and west/east viaduct docking seams flush onto the granite terrace (y = -0.78 native)
  {
    const pierGroup = new THREE.Group();
    pierGroup.name = 'EmeraldStationWingAndDockingPiers';

    // Outer platform wing tapered piers along north & south platform soffit beams (z = +-31.0 native)
    const wingPierH = 9.75; // spans cleanly from y = -0.78 up into soffit at y = 8.97
    const wingShaftGeo = new THREE.CylinderGeometry(1.05, 1.38, wingPierH, 8);
    const wingCapGeo = new THREE.BoxGeometry(3.4, 1.05, 3.6);
    const wingPlinthGeo = new THREE.BoxGeometry(3.1, 0.72, 3.1);

    for (const pz of [-31.0, 31.0]) {
      for (const px of [-92.0, -56.0, -20.0, 20.0, 56.0, 92.0]) {
        const shaft = new THREE.Mesh(wingShaftGeo, MAT.Concrete);
        shaft.position.set(px, -0.78 + wingPierH * 0.5, pz);
        shaft.rotation.y = Math.PI / 8;
        pierGroup.add(shaft);

        const cap = new THREE.Mesh(wingCapGeo, MAT.ConcreteDark);
        cap.position.set(px, 8.85, pz);
        pierGroup.add(cap);

        const plinth = new THREE.Mesh(wingPlinthGeo, MAT.ConcreteDark);
        plinth.position.set(px, -0.42, pz);
        pierGroup.add(plinth);
      }
    }

    // West & east viaduct portal docking piers supporting the station U-channel transition at |X| = 112.0, Z = +-24.0
    const dockPierH = 11.45; // spans from y = -0.78 up to viaduct soffit y = 10.67
    const dockShaftGeo = new THREE.CylinderGeometry(1.18, 1.56, dockPierH, 8);
    const dockCapGeo = new THREE.BoxGeometry(3.8, 1.15, 4.6);
    const dockPlinthGeo = new THREE.BoxGeometry(3.5, 0.78, 3.5);

    for (const pz of [-24.0, 24.0]) {
      for (const px of [-112.0, 112.0]) {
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

    stationCore.add(pierGroup);
  }

  // Ground-level reflecting plaza pool nestled cleanly between the dendriform columns (at y = -0.68 local -> flush on pad!)
  const poolUniforms = {
    uEvTime: { value: 0 },
    uEvSunDir: { value: new THREE.Vector3(-0.6, 0.4, 0.6).normalize() },
    uEvSunColor: { value: new THREE.Color(0xffe6be) },
    uEvSkyColor: { value: new THREE.Color(0x729fc4) }
  };

  const poolMat = new THREE.ShaderMaterial({
    uniforms: poolUniforms,
    transparent: true,
    depthWrite: false,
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
      uniform float uEvTime;
      uniform vec3 uEvSunDir;
      uniform vec3 uEvSunColor;
      uniform vec3 uEvSkyColor;
      varying vec2 vPoolUv;
      varying vec3 vPoolW;
      void main() {
        vec2 p = vPoolUv * vec2(26.0, 8.0);
        float w = sin(p.x + uEvTime * 1.4) * 0.5 + cos(p.y * 1.6 - uEvTime * 1.1) * 0.5;
        vec3 N = normalize(vec3(w * 0.04, 1.0, cos(p.x * 0.8 + uEvTime) * 0.04));
        vec3 V = normalize(cameraPosition - vPoolW);
        float fr = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 base = vec3(0.03, 0.14, 0.13);
        vec3 col = mix(base, uEvSkyColor * 0.65, fr * 0.65);
        vec3 H = normalize(normalize(uEvSunDir) + V);
        float spec = pow(max(dot(N, H), 0.0), 96.0);
        col += uEvSunColor * spec * 1.1;
        gl_FragColor = vec4(col, 0.84);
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

  function update(t, _dt = 0.016, proximity = 0.0) {
    const ls = getSafeLightingState(sharedContext);
    const tw = THREE.MathUtils.clamp(ls.twilightFactor ?? 0.1, 0, 1);

    poolUniforms.uEvTime.value = t;
    poolUniforms.uEvSunDir.value.copy(ls.sunDir);
    poolUniforms.uEvSunColor.value.copy(ls.sunColor);
    poolUniforms.uEvSkyColor.value.copy(ls.skyColor);

    // Warm roof node lights, LED strips, and station signage respond smoothly to twilight + proximity
    const glowLevel = THREE.MathUtils.lerp(0.45, 1.0, tw) * (1.0 + 0.14 * proximity);
    const pulse = 0.96 + 0.04 * Math.sin(t * 1.4);
    for (const [mat, maxS] of glowMats) {
      mat.emissiveIntensity = Math.min(maxS * glowLevel * pulse, 2.05);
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
