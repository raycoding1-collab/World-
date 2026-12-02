import * as THREE from 'three';
import { COMMON, WIND, ATMOS, SHADOW, CANOPY } from '../render/glsl.js';
import { lightingUniforms } from '../render/uniforms.js';

// Unified procedural surface shader for Yūzakura garden props:
// speckled granite with lichen & moss, mossy basin boulders, worn vermilion lacquer,
// silvered cedar crutches, bamboo, twisted shimenawa rice straw, washi shide & bonbori,
// oxidized bronze finials, and warm lantern fireboxes.
// Adapted for Shared 3D Continuum: separates local space (canopy/lantern lookup) from
// world space (sun, camera, fog) and clamps HDR emissive intensity for tasteful bloom.

export const MAT = {
  GRANITE: 0,
  LACQUER: 1,
  WOOD: 2,
  BAMBOO: 3,
  STRAW: 4,
  PAPER: 5,
  GLOW: 6,
  BLACK: 7,
  BRONZE: 8,
  ROCK: 9,
  FIRE: 10,
  WATER: 11,
  FOLIAGE: 12,
  SUGI: 13,
  CULM: 14
};

const vertexShader = COMMON + WIND + /* glsl */ `
attribute float aMat;
attribute vec2 aUv;
attribute vec4 aSway;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vMat;
varying vec3 vLocal;

vec3 rotAxis(vec3 v, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

void main() {
  vec3 p = position;
  vec3 n = normal;
  if (aSway.w > 0.0) {
    float ph = hash12(aSway.xz * 7.1);
    float g = gustField(aSway.xz, uTime) * (0.4 + uGust) * uWindStrength;
    vec3 axis = normalize(vec3(-uWindDir.y, 0.0, uWindDir.x));
    float a = aSway.w * (0.18 * sin(uTime * (1.4 + ph) + ph * TAU) + 0.35 * g + 0.08 * sin(uTime * 3.7 + ph * 9.0));
    p = aSway.xyz + rotAxis(p - aSway.xyz, axis, a);
    n = rotAxis(n, axis, a);
  }
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vLocal = p;
  vNormal = normalize(mat3(modelMatrix) * n);
  vUv = aUv;
  vMat = aMat;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const fragmentShader = COMMON + ATMOS + SHADOW + CANOPY + /* glsl */ `
uniform float uWaterLevel;
uniform float uGlow;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vMat;
varying vec3 vLocal;

float band(float size, float footprint) {
  return 1.0 - smoothstep(size * 0.6, size * 2.5, footprint);
}

void main() {
  int m = int(vMat + 0.5);
  vec3 n = normalize(vNormal);
  vec3 v = normalize(cameraPosition - vWorld);
  bool thin = (m == 5 || m == 6);
  if (thin && dot(n, v) < 0.0) n = -n;
  if (!thin && !gl_FrontFacing) n = -n;

  vec3 lp = vLocal;
  vec3 wp = vWorld;
  float foot = length(fwidth(wp));
  vec3 albedo = vec3(0.5);
  float rough = 0.8;
  float spec = 0.5;
  vec3 emit = vec3(0.0);
  float h = 0.0;
  float translucency = 0.0;
  float upward = saturate(n.y);

  if (m == 0 || m == 9) {
    float speck = vnoise3(lp * 90.0) * band(0.004, foot);
    float mica = smoothstep(0.78, 0.9, vnoise3(lp * 140.0 + 3.0)) * band(0.003, foot);
    float big = fbm3(lp * 3.0);
    vec3 granite = mix(vec3(0.22, 0.21, 0.195), vec3(0.32, 0.31, 0.29), speck);
    granite = mix(granite, vec3(0.06, 0.06, 0.06), mica * 0.7);
    vec3 andesite = mix(vec3(0.075, 0.072, 0.068), vec3(0.14, 0.135, 0.125), big) * (0.85 + 0.3 * speck);
    albedo = m == 0 ? granite * (0.75 + 0.35 * big) : andesite;
    h = speck * 0.002 + big * 0.006;

    float streak = smoothstep(0.55, 0.85, vnoise3(vec3(lp.x * 6.0, lp.y * 0.8, lp.z * 6.0)));
    albedo *= 1.0 - streak * 0.32 * (1.0 - upward);
    float lichen = smoothstep(0.62, 0.72, vnoise3(lp * 7.0)) * smoothstep(0.4, 0.6, vnoise3(lp * 23.0));
    albedo = mix(
      albedo,
      mix(vec3(0.3, 0.32, 0.24), vec3(0.42, 0.28, 0.1), step(0.85, hash13(floor(lp * 7.0)))),
      lichen * 0.55
    );
    float mossAmt = smoothstep(0.35, 0.8, upward + (fbm3(lp * 2.5) - 0.5) * 0.85) * (m == 9 ? 1.0 : 0.48);
    mossAmt *= smoothstep(uWaterLevel + 0.02, uWaterLevel + 0.14, lp.y);
    vec3 moss = mix(vec3(0.025, 0.06, 0.015), vec3(0.08, 0.14, 0.03), vnoise3(lp * 30.0));
    albedo = mix(albedo, moss, mossAmt);
    h += mossAmt * vnoise3(lp * 40.0) * 0.004;
    rough = mix(0.85, 0.95, mossAmt);

    float wet = 1.0 - smoothstep(uWaterLevel, uWaterLevel + 0.09, lp.y);
    albedo *= mix(1.0, 0.48, wet);
    rough = mix(rough, 0.22, wet);
    spec = mix(0.3, 0.95, wet);
  } else if (m == 1) {
    // Vermilion lacquer (shu-urushi)
    float wear = smoothstep(0.66, 0.84, vnoise3(lp * 9.0)) * band(0.01, foot);
    float fade = vnoise3(lp * 1.5);
    albedo = mix(vec3(0.50, 0.065, 0.025), vec3(0.62, 0.12, 0.042), fade);
    albedo = mix(albedo, vec3(0.04, 0.025, 0.02), wear * 0.65);
    rough = mix(0.32, 0.58, wear);
    spec = 0.85;
    h = wear * 0.0006;
  } else if (m == 2) {
    // Weathered silvered cedar
    float g = vnoise3(vec3(vUv.x * 60.0, vUv.y * 3.0, 0.0)) * band(0.003, foot);
    float knot = smoothstep(0.82, 0.95, vnoise3(vec3(vUv * 6.0, 1.7)));
    float crack = smoothstep(0.86, 0.97, 1.0 - abs(vnoise3(vec3(vUv.x * 30.0, vUv.y * 1.5, 2.0)) * 2.0 - 1.0)) * band(0.006, foot);
    albedo = mix(vec3(0.12, 0.10, 0.085), vec3(0.22, 0.195, 0.17), g);
    albedo = mix(albedo, vec3(0.06, 0.04, 0.03), knot * 0.6 + crack * 0.7);
    h = g * 0.0015 - crack * 0.002;
    rough = 0.85;
  } else if (m == 3) {
    float id = hash12(floor(vec2(lp.x * 3.0, lp.z * 3.0)));
    float node = fract(vUv.y / 0.28 + id);
    float ring = 1.0 - smoothstep(0.0, 0.035, min(node, 1.0 - node));
    float streak = vnoise3(vec3(vUv.x * 80.0, vUv.y * 2.0, id * 9.0)) * band(0.003, foot);
    albedo = mix(vec3(0.3, 0.22, 0.1), vec3(0.12, 0.17, 0.05), step(0.8, id));
    albedo *= 0.85 + 0.25 * streak;
    albedo = mix(albedo, vec3(0.06, 0.045, 0.025), ring * 0.8);
    h = ring * 0.001;
    rough = 0.4;
    spec = 0.8;
  } else if (m == 4) {
    // Twisted shimenawa rice straw
    float fib = vnoise3(vec3(vUv.x * 120.0, vUv.y * 14.0, 0.0)) * band(0.002, foot);
    float groove = 0.5 + 0.5 * cos(vUv.x * 18.0);
    albedo = mix(vec3(0.32, 0.24, 0.10), vec3(0.52, 0.41, 0.18), fib) * (0.7 + 0.3 * groove);
    h = fib * 0.001 + groove * 0.002;
    rough = 0.78;
  } else if (m == 5) {
    // Washi shide paper streamers
    float fib = vnoise3(lp * 180.0) * band(0.002, foot);
    albedo = vec3(0.82, 0.80, 0.75) * (0.95 + 0.05 * fib);
    translucency = 0.7;
    rough = 0.9;
  } else if (m == 6) {
    // Bonbori illuminated washi shade with sakura crest
    float k = floor(vUv.x + 1e-4);
    vec2 q = vec2(fract(vUv.x + 1e-4), vUv.y);
    vec2 mq = (q - 0.5) * vec2(0.165, 0.35);
    float core = exp(-dot(mq - vec2(0.0, -0.03), mq - vec2(0.0, -0.03)) * 55.0);
    float edge = smoothstep(0.0, 0.08, q.x) * smoothstep(1.0, 0.92, q.x) * smoothstep(0.0, 0.06, q.y) * smoothstep(1.0, 0.94, q.y);
    float fib = fbm3(vec3(q * vec2(28.0, 60.0), k * 7.0)) * band(0.002, foot);
    float glow = (0.45 + 0.75 * core) * mix(0.55, 1.0, edge) * (0.88 + 0.24 * fib);
    vec2 c = mq - vec2(0.0, 0.035);
    float r = length(c);
    float an = atan(c.x, c.y);
    float sec = mod(an + PI / 5.0, TAU / 5.0) - PI / 5.0;
    float petalR = 0.052 * (0.45 + 0.55 * pow(max(cos(sec * 2.5), 0.0), 0.6)) - 0.009 * max(0.0, 1.0 - abs(sec) / 0.13);
    float aa = max(fwidth(r), 1e-4);
    float crest = 1.0 - smoothstep(-aa, aa, r - petalR);
    float heart = 1.0 - smoothstep(-aa, aa, r - 0.015);
    float dye = (1.0 - smoothstep(0.0, 0.3, q.y)) * (0.75 + 0.25 * fbm3(vec3(q * 9.0, k)));
    vec3 tint = vec3(1.0);
    tint = mix(tint, vec3(1.0, 0.42, 0.55), dye * 0.8);
    tint = mix(tint, vec3(0.95, 0.2, 0.36), crest * (1.0 - heart));
    tint = mix(tint, vec3(1.0, 0.85, 0.55), heart);
    vec3 flame = mix(vec3(1.0, 0.52, 0.20), vec3(1.0, 0.76, 0.44), core);
    float flick = 0.94 + 0.06 * sin(uTime * 11.0 + hash12(floor(lp.xz * 2.0)) * 40.0) * sin(uTime * 6.7);
    albedo = vec3(0.8, 0.77, 0.7) * tint;
    translucency = 0.5;
    emit = flame * tint * glow * uGlow * 0.95 * flick;
    rough = 0.9;
    spec = 0.15;
  } else if (m == 7) {
    albedo = vec3(0.025, 0.022, 0.02);
    rough = 0.55;
  } else if (m == 8) {
    // Bronze giboshi finials with verdigris patina
    float pat = smoothstep(0.35, 0.7, vnoise3(lp * 25.0));
    albedo = mix(vec3(0.34, 0.23, 0.09), vec3(0.09, 0.18, 0.13), pat);
    rough = mix(0.34, 0.75, pat);
    spec = 1.15;
  } else if (m == 11) {
    albedo = vec3(0.008, 0.014, 0.016);
    rough = 0.08;
    spec = 2.0;
    emit = ambientLight(reflect(-v, vec3(0.0, 1.0, 0.0))) * 0.25;
  } else if (m == 10) {
    // Stone lantern firebox amber glow (clamped cleanly for bloom)
    float flick = 0.88 + 0.12 * sin(uTime * 10.0 + lp.x * 17.0) * sin(uTime * 5.3 + lp.z * 9.0);
    albedo = vec3(0.12, 0.05, 0.02);
    emit = vec3(1.0, 0.58, 0.22) * uGlow * 1.45 * flick;
  }

  vec3 dpx = dFdx(wp), dpy = dFdy(wp);
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 nb = abs(det) * n - sign(det) * (dh.x * r1 + dh.y * r2);
  n = dot(nb, nb) > 1e-20 ? normalize(nb) : n;

  vec3 l = uSunDir;
  vec2 cl = canopyLight(lp);
  float sh = mix(0.42, 1.0, cl.g);
  float ndl = dot(n, l);
  vec3 sun = uSunColor * sh * (saturate(ndl) + translucency * saturate(-ndl) * 0.55 + translucency * pow(saturate(dot(-v, l)), 4.0) * 0.65);
  float occl = saturate(0.5 + 0.5 * n.y) * 0.3 + 0.7;
  vec3 amb = ambientLight(n) * (0.30 + 0.70 * cl.r) * occl;
  vec3 lamp = localLight(lp + n * 0.03, n, 0.15);
  vec3 col = albedo * (sun + amb + lamp) + emit;
  col += (uSunColor * sh * ggxSpec(n, v, l, rough)) * spec * 0.55;
  col = applyFog(col, wp);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createPropMaterials(waterLevel = 0.18) {
  const uniforms = lightingUniforms({
    uWaterLevel: { value: waterLevel },
    uGlow: { value: 0.9 }
  });
  const color = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide
  });
  return { color, uniforms };
}

export function propGeometry(buffers) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buffers.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(buffers.normal, 3));
  geo.setAttribute('aUv', new THREE.BufferAttribute(buffers.uv, 2));
  geo.setAttribute('aMat', new THREE.BufferAttribute(buffers.mat, 1));
  geo.setAttribute('aSway', new THREE.BufferAttribute(buffers.sway, 4));
  geo.setIndex(new THREE.BufferAttribute(buffers.index, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
