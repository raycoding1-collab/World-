import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { COMMON, ATMOS, SHADOW } from '../render/glsl.js';
import { lightingUniforms } from '../render/uniforms.js';

// Lofted swimming Nishikigoi (kohaku, sanke, showa, ogon, asagi) with
// vertex-shader body wave undulation and translucent rayed fins.
// Adapted for Shared 3D Continuum: properly applies modelMatrix so koi swim
// cleanly inside the stone-rimmed garden koi basin on Blossom Headland.

const STATIONS = [
  [0.0, 0.026, 0.034],
  [0.12, 0.042, 0.06],
  [0.3, 0.085, 0.11],
  [0.5, 0.11, 0.135],
  [0.68, 0.112, 0.13],
  [0.82, 0.09, 0.105],
  [0.92, 0.06, 0.07],
  [0.98, 0.03, 0.035],
  [1.0, 0.0, 0.0]
];

function koiMesh() {
  const pos = [];
  const uv = [];
  const part = [];
  const idx = [];
  const sides = 14;
  const rings = 24;

  const station = (x) => {
    for (let i = 0; i < STATIONS.length - 1; i++) {
      const a = STATIONS[i];
      const b = STATIONS[i + 1];
      if (x <= b[0]) {
        const t = (x - a[0]) / (b[0] - a[0]);
        const s = t * t * (3 - 2 * t);
        return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
      }
    }
    return [0, 0];
  };

  for (let i = 0; i <= rings; i++) {
    const x = i / rings;
    const [w, h] = station(x);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const yy = Math.sin(a) * h * (Math.sin(a) < 0 ? 0.8 : 1);
      pos.push(x, yy, Math.cos(a) * w);
      uv.push(x, j / sides);
      part.push(0);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      idx.push(a, a + sides + 1, a + 1, a + 1, a + sides + 1, a + sides + 2);
    }
  }

  const fin = (verts, kind) => {
    const b = pos.length / 3;
    for (const [x, y, z, u, v] of verts) {
      pos.push(x, y, z);
      uv.push(u, v);
      part.push(kind);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };

  fin(
    [
      [0.02, 0.03, 0, 0, 0],
      [0.02, -0.03, 0, 1, 0],
      [-0.3, 0.16, 0, 1, 1],
      [-0.3, -0.16, 0, 0, 1]
    ],
    1
  );
  fin(
    [
      [0.38, 0.1, 0, 0, 0],
      [0.66, 0.12, 0, 1, 0],
      [0.6, 0.2, 0, 1, 1],
      [0.4, 0.19, 0, 0, 1]
    ],
    2
  );
  for (const sd of [-1, 1]) {
    fin(
      [
        [0.74, -0.06, sd * 0.07, 0, 0],
        [0.8, -0.06, sd * 0.09, 1, 0],
        [0.66, -0.08, sd * 0.24, 1, 1],
        [0.6, -0.09, sd * 0.2, 0, 1]
      ],
      3
    );
  }

  return {
    position: new Float32Array(pos),
    uv: new Float32Array(uv),
    part: new Float32Array(part),
    index: new Uint16Array(idx)
  };
}

const VERT = COMMON + /* glsl */ `
attribute vec2 aUv;
attribute float aPart;
attribute vec4 iPose;  // local x, y, z, heading
attribute vec4 iLook;  // scale, kind, phase, speed
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec2 vUv;
varying float vPart;
varying vec2 vKind;

void main() {
  vec3 p = position;
  float t = uTime;
  float ph = iLook.z;
  float sp = iLook.w;

  float x = p.x;
  float amp = 0.07 * pow(1.0 - clamp(x, 0.0, 1.0), 2.0) + 0.01;
  float wave = sin(x * 5.5 - t * (3.0 + sp * 9.0) + ph);
  p.z += amp * wave;
  if (aPart > 0.5) {
    float trail = aPart < 1.5 ? (0.02 - x) : 0.4;
    p.z += sin(t * (3.0 + sp * 9.0) + ph + trail * 6.0) * 0.04 * aUv.x;
    if (aPart > 2.5) p.y += sin(t * 2.3 + ph + p.z * 20.0) * 0.02 * aUv.y;
  }

  vec3 n = normalize(vec3(0.0, p.y, p.z) + vec3(0.0, 0.0, 0.0001));
  if (aPart > 0.5) n = aPart < 2.5 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);

  float s = iLook.x;
  float c = cos(iPose.w), si = sin(iPose.w);
  vec3 w = vec3(p.x - 0.5, p.y, p.z) * s;
  vec3 lp = vec3(w.x * c - w.z * si, w.y, w.x * si + w.z * c) + iPose.xyz;
  vec3 ln = vec3(n.x * c - n.z * si, n.y, n.x * si + n.z * c);

  vec4 wp = modelMatrix * vec4(lp, 1.0);
  vWorld = wp.xyz;
  vLocal = lp;
  vNormal = normalize(mat3(modelMatrix) * ln);
  vUv = aUv;
  vPart = aPart;
  vKind = iLook.yz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = COMMON + ATMOS + SHADOW + /* glsl */ `
uniform float uWaterLevel;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec2 vUv;
varying float vPart;
varying vec2 vKind;

void main() {
  float kind = vKind.x;
  float seed = vKind.y;
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 n = normalize(vNormal);
  if (dot(n, v) < 0.0) n = -n;
  vec2 uv = vUv;
  float alpha = 1.0;

  vec3 white = vec3(0.84, 0.81, 0.77);
  vec3 red = vec3(0.76, 0.11, 0.03);
  vec3 black = vec3(0.018, 0.018, 0.022);
  vec3 col;

  if (vPart < 0.5) {
    vec2 q = vec2(uv.x * 6.0, uv.y * 3.0) + seed * 17.0;
    float big = vnoise2(q * 0.9) * 0.65 + vnoise2(q * 2.2) * 0.35;
    float spot = vnoise2(q * 3.5 + 9.0);
    float back = smoothstep(0.15, 0.45, uv.y) * (1.0 - smoothstep(0.55, 0.85, uv.y));
    float head = smoothstep(0.82, 0.9, uv.x);
    if (kind < 0.5) {
      col = mix(white, red, smoothstep(0.5, 0.56, big) * back * (1.0 - head * 0.5));
    } else if (kind < 1.5) {
      col = mix(white, red, smoothstep(0.52, 0.58, big) * back);
      col = mix(col, black, smoothstep(0.7, 0.74, spot) * back);
    } else if (kind < 2.5) {
      col = mix(black, red, smoothstep(0.55, 0.6, big) * back);
      col = mix(col, white, smoothstep(0.62, 0.68, spot) * (1.0 - back * 0.5));
    } else if (kind < 3.5) {
      col = vec3(0.82, 0.54, 0.14);
    } else {
      col = mix(vec3(0.64, 0.28, 0.09), vec3(0.24, 0.30, 0.36), smoothstep(0.25, 0.4, uv.y) * (1.0 - smoothstep(0.6, 0.75, uv.y)));
    }
    vec2 sc = vec2(uv.x * 34.0, uv.y * 22.0);
    sc.y += floor(sc.x) * 0.5;
    float scale = smoothstep(0.32, 0.5, length(fract(sc) - 0.5));
    col *= 1.0 - scale * 0.16 * (1.0 - head);
    float eye = 1.0 - smoothstep(0.012, 0.02, length(vec2(uv.x - 0.93, (abs(uv.y - 0.5) - 0.18) * 0.6)));
    col = mix(col, black, eye);
  } else {
    float rays = 0.5 + 0.5 * sin(uv.y * 60.0);
    float edge = vPart < 1.5 ? (uv.x * (1.0 - abs(uv.y * 2.0 - 1.0) * 0.3) - 0.95) : (uv.x - 0.98);
    alpha = saturate(0.5 - edge / max(fwidth(edge), 1e-4)) * 0.85;
    col = mix(white * 0.9, kind > 2.5 && kind < 3.5 ? vec3(0.82, 0.58, 0.22) : (kind > 1.5 && kind < 2.5 ? black : white), 0.5) * (0.85 + 0.15 * rays);
  }
  if (alpha < 0.05) discard;

  vec3 l = uSunDir;
  float caust = 0.72 + 0.55 * pow(vnoise2(vLocal.xz * 6.0 + uTime * 0.4) * vnoise2(vLocal.xz * 7.3 - uTime * 0.33) * 2.0, 2.0);
  vec3 lightCol = uSunColor * saturate(dot(n, normalize(l + vec3(0.0, 0.6, 0.0)))) * 0.60 * caust + ambientLight(n) * 0.70;
  vec3 c = col * lightCol * vec3(0.90, 1.0, 0.94);
  c += uSunColor * pow(saturate(dot(reflect(-l, n), v)), 28.0) * 0.18 * (kind > 2.5 && kind < 3.5 ? 2.5 : 1.0);

  // Subtle shallow-water depth attenuation inside the stone-rimmed koi basin
  float depth = max(0.02, uWaterLevel - vLocal.y);
  float T = exp(-depth * 2.4);
  vec3 scatter = (ambientLight(vec3(0.0, 1.0, 0.0)) * 0.12 + uSunColor * 0.04) * vec3(0.22, 0.52, 0.42);
  c = c * T + scatter * (1.0 - T);
  c = applyFog(c, vWorld);
  gl_FragColor = vec4(c, alpha);
}
`;

export function createKoi({ waterLevel = 0.20, loops = null, count = 9, seed = 3 } = {}) {
  const rng = new RNG(seed);
  const base = koiMesh();
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(base.position, 3));
  geo.setAttribute('aUv', new THREE.BufferAttribute(base.uv, 2));
  geo.setAttribute('aPart', new THREE.BufferAttribute(base.part, 1));
  geo.setIndex(new THREE.BufferAttribute(base.index, 1));

  const pose = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  pose.setUsage(THREE.DynamicDrawUsage);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  geo.setAttribute('iPose', pose);
  geo.setAttribute('iLook', look);
  geo.instanceCount = count;
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-8, -0.2, 4), new THREE.Vector3(4, 0.5, 14));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(-2, waterLevel, 9.5), 8);

  // Swimming loops tucked strictly inside the stone-rimmed koi basin under the bridge
  const activeLoops = loops || [
    { c: [-4.4, 9.2], r: [1.55, 1.15], rot: 0.25 },
    { c: [-2.0, 9.8], r: [1.95, 0.82], rot: -0.06 },
    { c: [0.35, 10.4], r: [1.35, 0.95], rot: -0.22 }
  ];

  const fish = [];
  for (let i = 0; i < count; i++) {
    const L = activeLoops[i % activeLoops.length];
    const kind = [0, 1, 2, 3, 4, 0, 3, 1, 0][i % 9];
    fish.push({
      L,
      a0: rng.range(0, Math.PI * 2),
      dir: rng.chance(0.5) ? 1 : -1,
      speed: rng.range(0.16, 0.28),
      depth: rng.range(0.032, 0.068),
      wob: rng.range(0, Math.PI * 2),
      scale: rng.range(0.44, 0.60)
    });
    look.setXYZW(i, fish[i].scale, kind, rng.range(0, Math.PI * 2), fish[i].speed);
  }

  const uniforms = lightingUniforms({
    uWaterLevel: { value: waterLevel }
  });

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    transparent: true,
    depthWrite: true
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'YuzakuraSwimmingKoi';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.userData.noShadowCast = true;
  mesh.userData.excludeFromBounds = true;

  const at = (L, a, wob) => {
    const rx = L.r[0] * (1 + 0.08 * Math.sin(a * 2 + wob));
    const rz = L.r[1] * (1 + 0.08 * Math.cos(a * 3 + wob));
    const x = Math.cos(a) * rx;
    const z = Math.sin(a) * rz;
    return [
      L.c[0] + x * Math.cos(L.rot) - z * Math.sin(L.rot),
      L.c[1] + x * Math.sin(L.rot) + z * Math.cos(L.rot)
    ];
  };

  // Pure deterministic function of t (bit-identical across arbitrary jumps and motion-blur subframes)
  const update = (_dt, t = 0) => {
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i];
      const circ = Math.max(1.0, (f.L.r[0] + f.L.r[1]) * Math.PI);
      const omega = (f.speed * 0.92 * Math.PI * 2) / circ;
      const surgeIntegral = 0.16 * Math.sin(t * 0.24 + f.wob * 3.0);
      const a = f.a0 + f.dir * (t * omega + surgeIntegral);
      const p = at(f.L, a, f.wob);
      const q = at(f.L, a + f.dir * 0.03, f.wob);
      const heading = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const y = Math.max(0.032, waterLevel - f.depth + Math.sin(t * 0.45 + f.wob) * 0.009);
      pose.setXYZW(i, p[0], y, p[1], heading);
    }
    pose.needsUpdate = true;
  };

  update(0, 0);
  return { mesh, update, material };
}
