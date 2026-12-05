import * as THREE from 'three';
import { NO_REFLECT_LAYER } from '../config.js';

// ===========================================================================
// Living Lagoon Wildlife:
//  1. Flight of coastal egrets / swallows soaring over the archipelago (Layer 0)
//  2. Blue-hour fireflies drifting over the sakura koi pond, reeds & hills (Layer 1)
//
// Strictly deterministic pure functions of time `t` (zero accumulated `dt` state).
// ===========================================================================

function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Create a lightweight, articulated-wing flock of soaring coastal birds.
 * Uses a custom vertex-shader wing flap driven strictly by `uTime` + per-bird `aPhase`
 * so the entire flock draws in ONE InstancedMesh draw call (~160 triangles total).
 */
export function createLagoonBirds({ count = 16, waterY = 0.0 } = {}) {
  // Slender stylized egret/swallow silhouette (10 triangles):
  // Local +Z = forward, +Y = up, +/-X = wingspan (flap bends vertices by abs(x))
  const verts = new Float32Array([
    // Fuselage / neck / tail diamond (4 tris)
    0.0, 0.02, 0.56,    -0.07, 0.0, 0.08,    0.07, 0.0, 0.08,
    -0.07, 0.0, 0.08,    0.0, -0.02, -0.46,  0.07, 0.0, 0.08,
    0.0, 0.02, 0.56,     0.0, 0.05, 0.05,   -0.07, 0.0, 0.08,
    0.0, 0.02, 0.56,     0.07, 0.0, 0.08,    0.0, 0.05, 0.05,

    // Left inner wing
    -0.05, 0.02, 0.16,  -0.52, 0.05, 0.04,  -0.05, 0.01, -0.14,
    // Left outer swept wingtip
    -0.52, 0.05, 0.04,  -1.08, 0.02, -0.18, -0.42, 0.02, -0.16,
    -0.52, 0.05, 0.04,  -0.42, 0.02, -0.16, -0.05, 0.01, -0.14,

    // Right inner wing
    0.05, 0.02, 0.16,    0.05, 0.01, -0.14,  0.52, 0.05, 0.04,
    // Right outer swept wingtip
    0.52, 0.05, 0.04,    0.42, 0.02, -0.16,  1.08, 0.02, -0.18,
    0.52, 0.05, 0.04,    0.05, 0.01, -0.14,  0.42, 0.02, -0.16
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();

  // Per-instance wing flap phase & flap frequency
  const phases = new Float32Array(count);
  const freqs = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = hash(i * 11.3 + 2.1) * Math.PI * 2;
    freqs[i] = 4.6 + hash(i * 5.7 + 1.3) * 1.6;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aFreq', new THREE.InstancedBufferAttribute(freqs, 1));

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.3, 0.7).normalize() },
    uSunColor: { value: new THREE.Color('#ffd5a0') },
    uFogColor: { value: new THREE.Color('#c9ad96') },
    uFogDensity: { value: 0.0019 },
    uTwilight: { value: 0.0 }
  };

  const mat = new THREE.ShaderMaterial({
    name: 'LagoonBirdsShader',
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aFreq;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vWingSpan;

      void main() {
        vec3 p = position;
        float span = abs(p.x);
        // Periodic soaring glide mixed with smooth sinusoidal wingbeats (100% deterministic in uTime)
        float glideEnv = 0.25 + 0.75 * smoothstep(-0.2, 0.65, sin(uTime * 0.42 + aPhase));
        float flap = sin(uTime * aFreq + aPhase - span * 1.45) * glideEnv;
        // Articulated double-jointed wing arc: inner lifts gently, outer tip sweeps farther
        p.y += flap * (0.24 * span + 0.18 * span * span);
        p.x *= 1.0 - 0.08 * abs(flap) * span;

        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vWingSpan = clamp(span, 0.0, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uTwilight;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vWingSpan;

      void main() {
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        vec3 l = normalize(uSunDir);
        float ndl = max(dot(n, l), 0.0) * 0.72 + 0.28;
        // Warm ivory plumage with subtle slate-grey primary wingtips
        vec3 body = mix(vec3(0.95, 0.92, 0.87), vec3(0.46, 0.48, 0.52), smoothstep(0.55, 1.0, vWingSpan));
        vec3 lit = body * (uSunColor * ndl * mix(0.92, 0.35, uTwilight) + mix(vec3(0.32, 0.34, 0.40), vec3(0.14, 0.18, 0.28), uTwilight));
        float dist = length(cameraPosition - vWorldPos);
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        lit = mix(lit, uFogColor, clamp(fog, 0.0, 1.0));
        gl_FragColor = vec4(lit, 1.0);
      }
    `
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'LagoonFlockBirds';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.layers.set(0);

  // Two serene elliptical V-echelon flocks wheeling across the lagoon & temple skies
  const birds = [];
  for (let i = 0; i < count; i++) {
    const flock = i < Math.ceil(count * 0.56) ? 0 : 1;
    const rank = flock === 0 ? i : i - Math.ceil(count * 0.56);
    const side = rank % 2 === 0 ? 1 : -1;
    const row = Math.floor((rank + 1) / 2);
    birds.push({
      flock,
      // V-formation offset relative to flock leader
      trailLag: row * 0.022 + hash(i * 4.1) * 0.008,
      lateralOff: side * (row * 1.45 + 0.55 * hash(i * 7.3)),
      vertOff: (hash(i * 9.7) - 0.5) * 1.8 + row * 0.18,
      scale: 0.78 + hash(i * 3.3) * 0.34
    });
  }

  function flockLeaderPos(flock, theta, out) {
    if (flock === 0) {
      // Main lagoon soaring loop: sweeps past Parliament, Lagoon center, and Sensō-ji Pagoda
      const x = -6.0 + Math.cos(theta) * 58.0 + Math.sin(theta * 2.0) * 9.0;
      const z = -6.0 + Math.sin(theta) * 46.0;
      const y = waterY + 23.5 + Math.sin(theta * 2.0 + 0.6) * 4.2;
      out.set(x, y, z);
    } else {
      // Eastern thermal loop: wheels high over Emerald Valley & Sensō-ji ridge
      const x = 36.0 + Math.cos(-theta * 0.92 + 1.4) * 44.0;
      const z = 4.0 + Math.sin(-theta * 0.92 + 1.4) * 40.0;
      const y = waterY + 29.0 + Math.cos(theta * 2.0) * 3.4;
      out.set(x, y, z);
    }
    return out;
  }

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const lookM = new THREE.Matrix4();
  const bankQ = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const M = new THREE.Matrix4();

  function update(t, lightingState) {
    uniforms.uTime.value = t;
    if (lightingState) {
      if (lightingState.sunDir) uniforms.uSunDir.value.copy(lightingState.sunDir);
      if (lightingState.sunColor) uniforms.uSunColor.value.copy(lightingState.sunColor);
      if (lightingState.fogColor) uniforms.uFogColor.value.copy(lightingState.fogColor);
      if (lightingState.fogDensity != null) uniforms.uFogDensity.value = lightingState.fogDensity;
      if (lightingState.twilightFactor != null) uniforms.uTwilight.value = lightingState.twilightFactor;
    }

    // One serene revolution every ~52 seconds
    const baseTheta = t * ((Math.PI * 2) / 52.0) + 0.85;
    const dTheta = 0.02;

    for (let i = 0; i < count; i++) {
      const b = birds[i];
      const th = baseTheta - b.trailLag;
      flockLeaderPos(b.flock, th, p0);
      flockLeaderPos(b.flock, th + dTheta, p1);
      fwd.subVectors(p1, p0).normalize();
      right.crossVectors(fwd, up).normalize();

      pos.copy(p0).addScaledVector(right, b.lateralOff);
      pos.y += b.vertOff + Math.sin(t * 1.1 + i) * 0.25;

      // Subtle bank into the elliptical turn
      lookM.lookAt(pos, p1.copy(pos).add(fwd), up);
      q.setFromRotationMatrix(lookM);
      // Local +Z is forward while lookAt points -Z toward target -> flip 180° around Y
      bankQ.setFromAxisAngle(up, Math.PI);
      q.multiply(bankQ);
      const bankAngle = b.flock === 0 ? -0.18 : 0.16;
      bankQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), bankAngle);
      q.multiply(bankQ);

      s.setScalar(b.scale);
      M.compose(pos, q, s);
      mesh.setMatrixAt(i, M);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  update(0, null);

  function dispose() {
    geo.dispose();
    mat.dispose();
  }

  return { mesh, update, dispose };
}

/**
 * Create warm chartreuse-gold blue-hour fireflies drifting lazily over the
 * Sakura koi pond, reed banks, Sensō-ji garden, and Roma Aeterna slopes.
 * Placed strictly on NO_REFLECT_LAYER (Layer 1) so planar reflection cost is zero.
 */
export function createBlueHourFireflies({ count = 110, getGroundHeight = () => 1.5 } = {}) {
  // Curated natural habitat clusters (x, z, spreadRadius, weight)
  const clusters = [
    { x: -56, z: 34, r: 15.0 },  // Yūzakura weeping cherry & koi pond (richest cluster)
    { x: -52, z: 40, r: 10.0 },  // Sakura bridge cove & reeds
    { x: 56, z: 42, r: 18.0 },   // Sensō-ji sanctuary terrace & moss ledges
    { x: -4, z: 62, r: 22.0 },   // Roma Aeterna slopes & cypresses
    { x: 0, z: 12, r: 24.0 }     // Central causeway shoreline reeds
  ];

  const basePos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4); // [phase, pulseFreq, driftRadius, sizeScale]

  for (let i = 0; i < count; i++) {
    // Bias ~45% around Sakura cove where Shot 9 pushes in close at dusk!
    const ci = i < count * 0.45 ? (i % 2) : (2 + (i % (clusters.length - 2)));
    const cl = clusters[ci];
    const ang = hash(i * 13.7 + 1.9) * Math.PI * 2;
    const rad = Math.sqrt(hash(i * 5.3 + 4.2)) * cl.r;
    const bx = cl.x + Math.cos(ang) * rad;
    const bz = cl.z + Math.sin(ang) * rad;
    const gy = Math.max(0.25, getGroundHeight(bx, bz));
    const by = gy + 0.55 + hash(i * 8.9 + 0.7) * 3.8;

    basePos[i * 3] = bx;
    basePos[i * 3 + 1] = by;
    basePos[i * 3 + 2] = bz;

    seed[i * 4] = hash(i * 17.3) * Math.PI * 2;          // phase
    seed[i * 4 + 1] = 0.65 + hash(i * 23.1) * 1.15;      // pulse freq
    seed[i * 4 + 2] = 0.45 + hash(i * 19.7) * 1.15;      // drift radius
    seed[i * 4 + 3] = 0.75 + hash(i * 31.3) * 0.75;      // size scale
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));

  const uniforms = {
    uTime: { value: 0 },
    uVisibility: { value: 0 },
    uPixelRatio: { value: 1.0 }
  };

  const mat = new THREE.ShaderMaterial({
    name: 'BlueHourFirefliesShader',
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uVisibility;
      uniform float uPixelRatio;
      varying float vPulse;

      void main() {
        float ph = aSeed.x;
        float freq = aSeed.y;
        float rad = aSeed.z;
        float sz = aSeed.w;

        // Gentle deterministic figure-eight bobbing drift
        vec3 p = position;
        p.x += sin(uTime * 0.55 * freq + ph) * rad;
        p.z += cos(uTime * 0.43 * freq + ph * 1.37) * rad;
        p.y += sin(uTime * 0.82 * freq + ph * 0.71) * 0.42;

        // Asynchronous biological bioluminescent pulse (sharp peak, soft rest)
        float wave = 0.5 + 0.5 * sin(uTime * (1.8 * freq) + ph * 2.3);
        vPulse = (0.12 + 0.88 * pow(wave, 3.6)) * uVisibility;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.5, -mvPos.z);
        gl_PointSize = clamp((135.0 * sz * uPixelRatio) / dist, 1.8, 13.0) * step(0.01, vPulse);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vPulse;

      void main() {
        if (vPulse <= 0.01) discard;
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(uv, uv);
        if (r2 > 1.0) discard;
        float core = exp(-r2 * 5.8);
        float halo = exp(-r2 * 1.9) * 0.42;
        // Warm chartreuse-gold firefly glow (calibrated HDR so subtle bloom catches bright cores)
        vec3 col = mix(vec3(0.82, 0.98, 0.34), vec3(1.0, 0.94, 0.62), core);
        float alpha = (core + halo) * vPulse;
        gl_FragColor = vec4(col * (1.35 * alpha), alpha);
      }
    `
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'BlueHourFireflies';
  points.frustumCulled = false;
  points.layers.set(NO_REFLECT_LAYER); // Layer 1: main view only

  function update(t, twilightFactor = 0.0, pixelRatio = 1.0) {
    uniforms.uTime.value = t;
    uniforms.uPixelRatio.value = pixelRatio;
    // Emerge softly as sunset deepens into dusk & blue hour (twilightFactor > 0.38)
    const vis = THREE.MathUtils.smoothstep(twilightFactor, 0.36, 0.78);
    uniforms.uVisibility.value = vis;
    points.visible = vis > 0.005;
  }

  update(0, 0, 1);

  function dispose() {
    geo.dispose();
    mat.dispose();
  }

  return { points, update, dispose };
}
