import * as THREE from 'three';

const MIST_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying float vDist;
  varying float vSeed;

  attribute float aSeed;

  void main() {
    vUv = uv;
    vSeed = aSeed;
    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vDist = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const MIST_FRAGMENT = /* glsl */ `
  precision mediump float;

  varying vec2 vUv;
  varying float vDist;
  varying float vSeed;

  uniform float uTime;
  uniform vec3 uMistColor;
  uniform vec3 uSunGlow;
  uniform float uOpacity;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 41.23);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec2 centered = (vUv - 0.5) * 2.0;
    float r = length(centered);
    float radial = smoothstep(1.0, 0.12, r);

    vec2 drift = vec2(uTime * 0.024 + vSeed * 7.3, -uTime * 0.015 + vSeed * 4.1);
    float n1 = vnoise(vUv * 3.2 + drift);
    float n2 = vnoise(vUv * 6.5 - drift * 1.4);
    float wisp = smoothstep(0.28, 0.85, n1 * 0.65 + n2 * 0.35);

    // Soft near/far fade so mist never pops against the camera lens
    float distFade = smoothstep(12.0, 34.0, vDist) * (1.0 - smoothstep(220.0, 380.0, vDist));
    float alpha = radial * radial * wisp * distFade * uOpacity;

    if (alpha < 0.004) discard;

    vec3 col = mix(uMistColor, uSunGlow, 0.22 + 0.18 * n1);
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createLagoonMist(options = {}) {
  const { count = 34, waterLevel = 0.0, initialMood = {} } = options;

  const uniforms = {
    uTime: { value: 0 },
    uMistColor: { value: new THREE.Color(initialMood.fogColor || '#c9a88e') },
    uSunGlow: { value: new THREE.Color(initialMood.skyGlowColor || '#ffbe7a') },
    uOpacity: { value: 0.11 }
  };

  const baseGeo = new THREE.PlaneGeometry(1, 1);
  baseGeo.rotateX(-Math.PI / 2);

  const seeds = new Float32Array(count);
  const material = new THREE.ShaderMaterial({
    name: 'ContinuumLagoonMistShader',
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const mesh = new THREE.InstancedMesh(baseGeo, material, count);
  mesh.name = 'LagoonAtmosphericMist';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  // Deterministic placement around outer lagoon channels, coves, and mountain base
  // Deliberately avoids tight foreground of Pelican causeway and seam-crop views
  const dummy = new THREE.Object3D();
  const pockets = [
    [-76, 1.35, -16, 46, 36],
    [-38, 1.15, 22, 34, 28],
    [-72, 1.45, 50, 42, 34],
    [16, 1.25, -46, 48, 38],
    [42, 1.35, -72, 54, 42],
    [82, 1.65, 16, 46, 38],
    [68, 1.35, 58, 44, 34],
    [-26, 1.45, 86, 52, 38],
    [28, 1.35, 76, 48, 36]
  ];

  for (let i = 0; i < count; i++) {
    const s = ((i * 73 + 19) % 100) / 100;
    seeds[i] = s;

    let x, y, z, sx, sz;
    if (i < pockets.length) {
      [x, y, z, sx, sz] = pockets[i];
    } else {
      const angle = ((i - pockets.length) / Math.max(1, count - pockets.length)) * Math.PI * 2.0 + s * 0.35;
      const radius = 128 + s * 105;
      x = Math.cos(angle) * radius;
      z = Math.sin(angle) * radius;
      y = waterLevel + 1.6 + s * 4.8;
      sx = 56 + s * 54;
      sz = 44 + ((i * 37) % 100) * 0.42;
    }

    dummy.position.set(x, y, z);
    dummy.rotation.set(0, s * Math.PI * 2, 0);
    dummy.scale.set(sx, 1, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }

  baseGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  mesh.instanceMatrix.needsUpdate = true;

  return { mesh, material, uniforms };
}
