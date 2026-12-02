import * as THREE from 'three';
import { COMMON, WIND, ATMOS, SHADOW } from '../render/glsl.js';
import { lightingUniforms } from '../render/uniforms.js';

export const FLOWER_VERTEX = /* glsl */ `
attribute vec4 aPart;
attribute vec3 iPos;
attribute vec4 iQuat;
attribute vec4 iParams; // scale, open, tint, age
attribute vec4 iExtra;  // petal mask, phase, sky visibility, sun transmittance
attribute vec4 iWind;
attribute vec3 iAnchor;
uniform float uFlowerScale;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vType;
varying vec4 vParams;
varying vec2 vLight;
varying float vMask;

vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 rotAxis(vec3 v, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

void main() {
  float type = aPart.x;
  float scale = iParams.x * uFlowerScale;
  float open = iParams.y;
  float phase = iExtra.y;
  vec3 local = vec3(0.0);
  vec3 nrm = vec3(0.0, 1.0, 0.0);
  float shade = 1.0;

  if (type > 4.5) {
    float o = smoothstep(0.0, 1.0, open);
    float reach = mix(0.27, 1.13, o);
    local = vec3(position.x * reach, mix(0.16, 0.035, o), position.y * reach);
    shade = hash11(phase * 53.0);
  } else {
    float o = smoothstep(0.0, 1.0, open);
    local = vec3(position.x * 0.8, 0.04, position.y * 0.8) * mix(0.4, 1.0, o);
  }

  vec3 pLocal = iPos + qrot(iQuat, local * scale);
  vec3 nLocal = qrot(iQuat, nrm);

  // Flutter about the spur, then ride along with the swaying twig.
  float g = gustField(iAnchor.xz, uTime) * (0.5 + uGust) * uWindStrength;
  vec3 axis = normalize(vec3(-uWindDir.y, 0.3, uWindDir.x));
  float fl = (0.12 + 0.18 * g) * sin(uTime * (1.9 + phase * 1.7) + phase * TAU) + 0.08 * g;
  pLocal = iAnchor + rotAxis(pLocal - iAnchor, axis, fl);
  nLocal = rotAxis(nLocal, axis, fl);
  pLocal += treeWind(iAnchor, iWind);

  vec4 wp = modelMatrix * vec4(pLocal, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * nLocal);
  vUv = type > 4.5 ? position.xy * mix(0.27, 1.13, smoothstep(0.0, 1.0, open)) : position.xy;
  vType = type;
  vMask = iExtra.x;
  vParams = vec4(iParams.z, iParams.w, open, shade);
  vLight = iExtra.zw;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const PETAL_SHAPE = /* glsl */ `
float petalSDF(vec2 p) {
  float y = p.y;
  float wv = mix(0.15, 1.0, smoothstep(0.0, 0.52, y));
  vec2 q = vec2(p.x / wv, y - 0.58);
  q /= vec2(0.44, q.y < 0.0 ? 0.6 : 0.44);
  float body = (length(q) - 1.0) * 0.44 * mix(wv, 1.0, 0.5);
  vec2 nq = (p - vec2(0.0, 1.04)) / vec2(0.068, 0.135);
  float notch = (length(nq) - 1.0) * 0.068;
  return max(body, -notch);
}

vec3 petalAlbedo(vec2 p, float d, float tint, float age, float open, float shade) {
  float y = p.y;
  vec3 white = vec3(0.95, 0.88, 0.90);
  vec3 body = tint < 0.5 ? mix(vec3(0.93, 0.72, 0.78), vec3(0.90, 0.54, 0.67), tint * 2.0)
                         : mix(vec3(0.90, 0.54, 0.67), vec3(0.84, 0.36, 0.53), tint * 2.0 - 1.0);
  vec3 heart = mix(vec3(0.78, 0.24, 0.39), vec3(0.58, 0.08, 0.20), age);
  vec3 col = mix(body, white, smoothstep(0.3, 1.0, y) * (0.58 - tint * 0.40));
  col = mix(heart, col, smoothstep(0.02, 0.26 + age * 0.12, y));
  col = mix(mix(vec3(0.84, 0.32, 0.46), col, 0.3), col, smoothstep(0.15, 0.7, open));
  float a = atan(p.x, y + 0.22) * 30.0;
  float vf = 1.0 - smoothstep(0.4, 1.4, fwidth(a));
  float vein = pow(0.5 + 0.5 * cos(a + sin(y * 7.0) * 0.8), 8.0) * smoothstep(0.04, 0.3, y) * (1.0 - smoothstep(0.65, 1.0, y));
  col *= 1.0 - vein * 0.14 * vf;
  col = mix(col, white, smoothstep(-0.035, 0.0, d) * 0.32);
  col *= 0.94 + 0.12 * shade;
  return col;
}
`;

const fragmentShader = COMMON + WIND + ATMOS + SHADOW + PETAL_SHAPE + /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vType;
varying vec4 vParams;
varying vec2 vLight;
varying float vMask;

float aaAlpha(float d) {
  float w = max(fwidth(d), 1e-5);
  return saturate(0.5 - d / w);
}

void main() {
  vec2 q = vUv;
  float o = smoothstep(0.0, 1.0, vParams.z);
  float cardR = length(q);
  float cardTh = atan(q.y, q.x);
  vec2 p = vec2(0.0, cardR * 2.0);
  float d = 0.0;

  if (vParams.z < 0.3) {
    d = cardR - (0.22 + 0.03 * cos(cardTh * 5.0));
  } else {
    float sector = TAU / 5.0;
    float k = floor(cardTh / sector + 0.5);
    float a = k * sector;
    vec2 dir = vec2(cos(a), sin(a));
    float along = dot(q, dir);
    float across = dot(q, vec2(-dir.y, dir.x));
    float Lp = mix(0.5, 1.0, o);
    p = vec2(across, (along - 0.085) / Lp * 1.05);
    d = petalSDF(p);
    float ki = mod(k + 5.0, 5.0);
    if (mod(floor(vMask / exp2(ki) + 0.001), 2.0) > 0.5) d = max(d, 0.02);
    d = min(d, cardR - 0.12);
  }
  float alpha = aaAlpha(d);
  if (alpha < 0.02) discard;

  vec3 albedo;
  if (vParams.z < 0.3) {
    albedo = mix(vec3(0.78, 0.22, 0.39), vec3(0.93, 0.58, 0.68), smoothstep(0.05, 0.24, cardR) * 0.6 + vParams.z);
  } else {
    albedo = petalAlbedo(p, d, vParams.x, vParams.y, vParams.z, vParams.w);
    float cell = cardTh / TAU * 24.0;
    float lat = (fract(cell) - 0.5) * (TAU / 24.0) * cardR;
    float rr = 0.3 + 0.05 * hash11(floor(cell) + vParams.w * 17.0);
    float dotm = 1.0 - smoothstep(0.035, 0.05, length(vec2(lat, cardR - rr)));
    float ring = smoothstep(0.16, 0.22, cardR) * (1.0 - smoothstep(0.34, 0.4, cardR));
    float blurW = smoothstep(0.015, 0.05, fwidth(cardR));
    vec3 anth = mix(vec3(0.92, 0.66, 0.18), vec3(0.48, 0.18, 0.08), vParams.y);
    albedo = mix(albedo, anth, mix(dotm, ring * 0.3, blurW) * smoothstep(0.5, 0.8, vParams.z));
  }

  vec3 v = normalize(cameraPosition - vWorld);
  vec3 n = normalize(vNormal);
  if (dot(n, v) < 0.0) n = -n;
  vec3 l = uSunDir;
  float ndl = dot(n, l);
  float skyVis = vLight.x, sunT = vLight.y;
  float vis = mix(0.35, 1.0, sunT);

  vec3 albedoT = albedo * albedo * vec3(1.0, 0.82, 0.88);
  float front = max(ndl, 0.0);
  float back = max(-ndl, 0.0);
  float fwd = pow(saturate(dot(-v, l)), 5.0);
  vec3 sun = uSunColor * vis * (albedo * front * 0.78 + albedoT * (back * 0.55 + fwd * 0.65));
  sun += uSunColor * vis * 0.045 * pow(1.0 - saturate(dot(n, v)), 4.0) * front;

  float ao = mix(0.55, 1.0, smoothstep(0.0, 0.45, p.y));
  vec3 amb = ambientLight(n) * albedo * (0.26 + 0.74 * skyVis) * ao;
  amb += uSunColor * albedoT * 0.055 * (0.35 + 0.65 * sunT) * (0.4 + 0.6 * skyVis);
  vec3 col = applyFog(sun + amb, vWorld);
  gl_FragColor = vec4(col, alpha);
}
`;

export function createBlossomMaterials() {
  const uniforms = lightingUniforms({
    uFlowerScale: { value: 1.15 }
  });
  const vertexShader = COMMON + WIND + FLOWER_VERTEX;
  const color = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
    alphaToCoverage: true
  });
  return { color, uniforms };
}

export const INSTANCED = [
  ['iPos', 3],
  ['iQuat', 4],
  ['iParams', 4],
  ['iExtra', 4],
  ['iWind', 4],
  ['iAnchor', 3]
];

export function createBlossomGeometry(base, packed) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(base.position, 3));
  geo.setAttribute('aPart', new THREE.BufferAttribute(base.part, 4));
  geo.setIndex(new THREE.BufferAttribute(base.index, 1));
  for (const [name, size] of INSTANCED) {
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(packed[name], size));
  }
  geo.instanceCount = packed.count;
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-10, 0.5, -10), new THREE.Vector3(10, 12.2, 10));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5.5, 0), 14);
  return geo;
}
