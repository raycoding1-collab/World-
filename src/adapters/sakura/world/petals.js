import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { COMMON, WIND, ATMOS, SHADOW, CANOPY } from '../render/glsl.js';
import { lightingUniforms } from '../render/uniforms.js';
import { PETAL_SHAPE } from '../tree/blossomMaterial.js';

// Drifting cherry blossom petals shed from real crown flower positions,
// carried on the unified wind & gust field, fluttering softly to rest on the
// headland stone/moss and koi basin surface.
// Adapted for Shared 3D Continuum: applies modelMatrix cleanly and accepts local groundAt / basinTest.

function petalGrid(across, along) {
  const pos = [];
  const index = [];
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < across; i++) {
      pos.push((i / (across - 1)) * 2 - 1, j / (along - 1), 0);
    }
  }
  for (let j = 0; j < along - 1; j++) {
    for (let i = 0; i < across - 1; i++) {
      const a = j * across + i;
      index.push(a, a + 1, a + across + 1, a, a + across + 1, a + across);
    }
  }
  return { position: new Float32Array(pos), index: new Uint16Array(index) };
}

const VERT = COMMON + WIND + ATMOS + CANOPY + /* glsl */ `
attribute vec3 iPos;
attribute vec4 iQuat;
attribute vec4 iParams; // scale, curl, tint, age
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vParams;
varying vec2 vCanopy;

vec3 qrot(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

void main() {
  float u = position.x, v = position.y;
  float s = iParams.x;
  float curl = abs(iParams.y);
  vec3 local = vec3(u * 0.5, curl * (u * u * 0.22 + (v - 0.45) * (v - 0.45) * 0.5), v - 0.5);
  vec3 n = normalize(vec3(-u * curl * 0.44, 1.0, -(v - 0.45) * curl * 1.0));

  vec3 base = iPos;
  if (iParams.y < 0.0) {
    float ph = hash12(iPos.xz * 3.7) * TAU;
    base.xz += vec2(sin(uTime * 0.08 + ph), cos(uTime * 0.07 + ph * 1.3)) * 0.14;
    base.y += sin(uTime * 1.4 + ph + dot(base.xz, uWindDir) * 2.0) * 0.003;
  }

  vec3 lp = base + qrot(iQuat, local * s);
  vec3 ln = qrot(iQuat, n);
  vec4 wp = modelMatrix * vec4(lp, 1.0);

  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * ln);
  vUv = vec2(u, v);
  vParams = iParams.yzw;
  vCanopy = canopyLight(iPos + vec3(0.0, 0.1, 0.0));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = COMMON + ATMOS + SHADOW + PETAL_SHAPE + /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vParams;
varying vec2 vCanopy;
uniform float uGroundLift;

void main() {
  vec2 p = vec2(vUv.x * 0.5, vUv.y * 1.05);
  float d = petalSDF(p);
  float alpha = saturate(0.5 - d / max(fwidth(d), 1e-5));
  if (alpha < 0.02) discard;

  float tint = vParams.y, age = vParams.z;
  vec3 albedo = petalAlbedo(p, d, tint, age * 0.5, 1.0, 0.6);
  albedo = mix(albedo, albedo * vec3(0.92, 0.82, 0.72), smoothstep(0.6, 1.0, age) * uGroundLift);

  vec3 v = normalize(cameraPosition - vWorld);
  vec3 n = normalize(vNormal);
  if (dot(n, v) < 0.0) n = -n;

  vec3 l = uSunDir;
  float ndl = dot(n, l);
  vec3 albedoT = albedo * albedo * vec3(1.0, 0.82, 0.88);
  float fwd = pow(saturate(dot(-v, l)), 5.0);
  vec3 sun = uSunColor * (albedo * max(ndl, 0.0) * 0.85 + albedoT * (max(-ndl, 0.0) * 0.6 + fwd * 0.8));
  sun += uSunColor * 0.05 * pow(1.0 - saturate(dot(n, v)), 4.0);
  vec3 amb = ambientLight(n) * albedo * (0.3 + 0.7 * vCanopy.x) * mix(1.0, 0.75, uGroundLift);
  vec3 col = applyFog(sun + amb, vWorld);
  gl_FragColor = vec4(col, alpha);
}
`;

function quatFromYawTilt(out, i, yaw, tiltX, tiltZ, flip) {
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2);
  const cx = Math.cos(tiltX / 2), sx = Math.sin(tiltX / 2);
  const cz = Math.cos(tiltZ / 2), sz = Math.sin(tiltZ / 2);
  let x = cy * sx, y = sy * cx, z = -sy * sx, w = cy * cx;
  let x2 = x * cz + y * sz, y2 = y * cz - x * sz, z2 = z * cz + w * sz, w2 = w * cz - z * sz;
  if (flip) {
    const fx = w2, fy = z2, fz = -y2, fw = -x2;
    x2 = fx; y2 = fy; z2 = fz; w2 = fw;
  }
  out[i] = x2;
  out[i + 1] = y2;
  out[i + 2] = z2;
  out[i + 3] = w2;
}

function buildPetalGeometry(base, count, dynamic) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(base.position, 3));
  geo.setIndex(new THREE.BufferAttribute(base.index, 1));
  const mk = (size) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
    if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
    return a;
  };
  geo.setAttribute('iPos', mk(3));
  geo.setAttribute('iQuat', mk(4));
  geo.setAttribute('iParams', mk(4));
  geo.instanceCount = count;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, 2), 20);
  return geo;
}

const AIR = 0;
const LANDED = 1;
const FADING = 2;

export class FallingPetals {
  constructor({
    flowers,
    capacity = 1400,
    seed = 77,
    windDir = [0.82, 0.57],
    gustField,
    groundAt = () => 0,
    inBasin = () => false,
    waterLevel = 0.13
  }) {
    this.rng = new RNG(seed);
    this.capacity = capacity;
    this.windDir = windDir;
    this.gustField = gustField;
    this.groundAt = groundAt;
    this.inBasin = inBasin;
    this.waterLevel = waterLevel;

    const openFlowers = flowers.filter((f) => f.open > 0.7);
    this.sources = openFlowers.length > 0 ? openFlowers : flowers;
    this.geometry = buildPetalGeometry(petalGrid(3, 3), capacity, true);
    this.P = this.geometry.getAttribute('iPos').array;
    this.Q = this.geometry.getAttribute('iQuat').array;
    this.S = this.geometry.getAttribute('iParams').array;

    // Pre-bake deterministic per-petal parameters so update(t) is 100% pure & bit-identical at any t!
    this.srcPos = new Float32Array(capacity * 3);
    this.drift = new Float32Array(capacity * 3); // driftVx, fallSpeed, driftVz
    this.cycle = new Float32Array(capacity * 4); // phase0, fallDur, restDur, fadeDur
    this.flutter = new Float32Array(capacity * 4); // freqX, freqZ, amp, phase
    this.spin = new Float32Array(capacity * 4); // axis xyz + angular speed
    this.q0 = new Float32Array(capacity * 4);
    this.qRest = new Float32Array(capacity * 4);
    this.meta = new Float32Array(capacity * 4); // scale, curl, tint, restY

    const r = this.rng;
    const wdX = windDir[0];
    const wdZ = windDir[1];
    const sideX = -wdZ;
    const sideZ = wdX;

    for (let i = 0; i < capacity; i++) {
      const f = this.sources[Math.floor(r.next() * this.sources.length)];
      const sx0 = f.pos[0] + r.sym(0.14);
      const sy0 = Math.max(1.2, f.pos[1] + r.sym(0.12));
      const sz0 = f.pos[2] + r.sym(0.14);
      this.srcPos[i * 3] = sx0;
      this.srcPos[i * 3 + 1] = sy0;
      this.srcPos[i * 3 + 2] = sz0;

      const fallSpeed = r.range(0.46, 0.88);
      const windGain = r.range(0.28, 0.78);
      const crossDrift = r.sym(0.22);
      const dvx = wdX * windGain + sideX * crossDrift;
      const dvz = wdZ * windGain + sideZ * crossDrift;
      this.drift[i * 3] = dvx;
      this.drift[i * 3 + 1] = fallSpeed;
      this.drift[i * 3 + 2] = dvz;

      const restY = r.range(0.012, 0.032);
      const approxDur = Math.max(2.6, Math.min(12.5, (sy0 - restY) / fallSpeed));
      const restDur = r.range(3.2, 7.5);
      const fadeDur = 1.2;
      const totalCycle = approxDur + restDur + fadeDur;
      this.cycle[i * 4] = r.range(0, totalCycle);
      this.cycle[i * 4 + 1] = approxDur;
      this.cycle[i * 4 + 2] = restDur;
      this.cycle[i * 4 + 3] = fadeDur;

      this.flutter[i * 4] = r.range(1.1, 2.5);
      this.flutter[i * 4 + 1] = r.range(0.9, 2.2);
      this.flutter[i * 4 + 2] = r.range(0.16, 0.44);
      this.flutter[i * 4 + 3] = r.range(0, Math.PI * 2);

      const ax = r.gauss(), ay = r.gauss(), az = r.gauss();
      const al = Math.hypot(ax, ay, az) || 1;
      this.spin[i * 4] = ax / al;
      this.spin[i * 4 + 1] = ay / al;
      this.spin[i * 4 + 2] = az / al;
      this.spin[i * 4 + 3] = r.range(0.8, 3.0) * (r.chance(0.5) ? 1 : -1);

      quatFromYawTilt(this.q0, i * 4, r.range(0, Math.PI * 2), r.sym(1.4), r.sym(1.4), r.chance(0.5));
      quatFromYawTilt(this.qRest, i * 4, r.range(0, Math.PI * 2), r.sym(0.16), r.sym(0.16), r.chance(0.5));

      this.meta[i * 4] = r.range(0.026, 0.042); // base scale
      this.meta[i * 4 + 1] = r.range(0.42, 1.08); // curl
      this.meta[i * 4 + 2] = r.next(); // tint
      this.meta[i * 4 + 3] = restY;
    }

    const uniforms = lightingUniforms({ uGroundLift: { value: 0.0 } });
    this.material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      alphaToCoverage: true
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'YuzakuraFallingPetals';
    this.mesh.frustumCulled = false;
    this.mesh.userData.noShadowCast = true;
    this.mesh.userData.excludeFromBounds = true;
    // Layer 1: crisp in main camera view without slowing Layer-0 half-res planar reflections
    this.mesh.layers.set(1);

    // Populate initial deterministic state at t = 0
    this.update(0, 0, 0.3, false);
  }

  // 100% deterministic pure function of `time` (ignores dt so arbitrary jumps & subframes are bit-identical)
  update(_dt, time = 0, _gust = 0.3, warm = false) {
    const { P, Q, S, srcPos, drift, cycle, flutter, spin, q0, qRest, meta } = this;
    const tSafe = Number.isFinite(time) ? time : 0;

    for (let i = 0; i < this.capacity; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      const phase0 = cycle[i4];
      const fallDur = cycle[i4 + 1];
      const restDur = cycle[i4 + 2];
      const fadeDur = cycle[i4 + 3];
      const total = fallDur + restDur + fadeDur;

      let age = (tSafe + phase0) % total;
      if (age < 0) age += total;

      const x0 = srcPos[i3];
      const y0 = srcPos[i3 + 1];
      const z0 = srcPos[i3 + 2];
      const dvx = drift[i3];
      const fallSpeed = drift[i3 + 1];
      const dvz = drift[i3 + 2];

      const fX = flutter[i4];
      const fZ = flutter[i4 + 1];
      const amp = flutter[i4 + 2];
      const fPh = flutter[i4 + 3];

      const baseScale = meta[i4];
      const baseCurl = meta[i4 + 1];
      const tint = meta[i4 + 2];
      const restY = meta[i4 + 3];

      // Evaluate landing XZ at end of fall
      const landX = x0 + dvx * fallDur + Math.sin(fallDur * fX + fPh) * amp * 0.45;
      const landZ = z0 + dvz * fallDur + Math.cos(fallDur * fZ + fPh * 1.3) * amp * 0.45;
      const onWater = this.inBasin(landX, landZ);
      const landY = onWater ? this.waterLevel + 0.008 : this.groundAt(landX, landZ) + restY;

      if (age < fallDur) {
        const u = age / fallDur;
        // Smooth ease-in release from branch + helical horizontal flutter
        const env = Math.sin(u * Math.PI);
        const px = x0 + dvx * age + Math.sin(age * fX + fPh) * amp * (0.45 + 0.55 * env);
        const pz = z0 + dvz * age + Math.cos(age * fZ + fPh * 1.3) * amp * (0.45 + 0.55 * env);
        const drop = y0 - landY;
        const py = y0 - drop * u + Math.sin(age * (fX * 0.85) + fPh) * 0.09 * env;

        P[i3] = px;
        P[i3 + 1] = Math.max(landY, py);
        P[i3 + 2] = pz;

        // Smooth deterministic tumble quaternion
        const ang = spin[i4 + 3] * age * 0.5 + Math.sin(age * fX + fPh) * 0.35;
        const ha = ang * 0.5;
        const sa = Math.sin(ha);
        const ca = Math.cos(ha);
        const tx = spin[i4] * sa;
        const ty = spin[i4 + 1] * sa;
        const tz = spin[i4 + 2] * sa;
        const tw = ca;

        const q0x = q0[i4], q0y = q0[i4 + 1], q0z = q0[i4 + 2], q0w = q0[i4 + 3];
        Q[i4] = q0w * tx + q0x * tw + q0y * tz - q0z * ty;
        Q[i4 + 1] = q0w * ty + q0y * tw + q0z * tx - q0x * tz;
        Q[i4 + 2] = q0w * tz + q0z * tw + q0x * ty - q0y * tx;
        Q[i4 + 3] = q0w * tw - q0x * tx - q0y * ty - q0z * tz;

        // Smooth scale-in right at detach so petals never pop
        const spawnFade = Math.min(1.0, age * 2.5);
        S[i4] = baseScale * spawnFade;
        S[i4 + 1] = baseCurl;
        S[i4 + 2] = tint;
        S[i4 + 3] = u * 0.35;
      } else if (age < fallDur + restDur) {
        const restAge = age - fallDur;
        P[i3] = landX;
        P[i3 + 1] = landY;
        P[i3 + 2] = landZ;

        Q[i4] = qRest[i4];
        Q[i4 + 1] = qRest[i4 + 1];
        Q[i4 + 2] = qRest[i4 + 2];
        Q[i4 + 3] = qRest[i4 + 3];

        S[i4] = baseScale;
        // Negative curl flags shader water-drift ripple animation for petals floating on the koi pond!
        S[i4 + 1] = onWater ? -baseCurl * 0.5 : baseCurl * 0.85;
        S[i4 + 2] = tint;
        S[i4 + 3] = 0.35 + 0.45 * (restAge / restDur);
      } else {
        const fadeU = (age - fallDur - restDur) / fadeDur;
        P[i3] = landX;
        P[i3 + 1] = landY;
        P[i3 + 2] = landZ;

        Q[i4] = qRest[i4];
        Q[i4 + 1] = qRest[i4 + 1];
        Q[i4 + 2] = qRest[i4 + 2];
        Q[i4 + 3] = qRest[i4 + 3];

        S[i4] = baseScale * Math.max(0.0, 1.0 - fadeU);
        S[i4 + 1] = onWater ? -baseCurl * 0.5 : baseCurl * 0.85;
        S[i4 + 2] = tint;
        S[i4 + 3] = 0.8 + 0.2 * fadeU;
      }
    }

    if (!warm) {
      this.geometry.getAttribute('iPos').needsUpdate = true;
      this.geometry.getAttribute('iQuat').needsUpdate = true;
      this.geometry.getAttribute('iParams').needsUpdate = true;
    }
  }
}
