import * as THREE from 'three';

const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  precision highp float;

  varying vec3 vWorldDir;

  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGlowColor;
  uniform vec3 uFogColor;
  uniform float uTime;
  uniform float uSunIntensity;
  uniform float uCloudOpacity;
  uniform float uCloudScale;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Dave Hoskins "hash without sine" (3D in). Used for the star field ONLY: the old
  // hash21(vec2*127.1/311.7) is exactly periodic every 10 integer cells, which lined
  // stars up into vertical dotted columns. Clouds keep hash21 so their look is unchanged.
  float starHash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 starHash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm5(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * valueNoise(p);
      p = rot * p * 2.04 + vec2(1.73, -1.27);
      a *= 0.49;
    }
    return v;
  }

  // Domain-warped high-altitude wispy cirrus + soft sunset stratus cloud density
  float sampleCloudField(vec2 p, vec2 wind) {
    // Domain warp for graceful atmospheric wind-sheared cloud ribbons (zero grid tiling)
    vec2 q = vec2(
      fbm5(p * 0.62 + wind * 0.65),
      fbm5(p * 0.62 + vec2(5.2, 1.3) - wind * 0.45)
    );
    vec2 r = vec2(
      fbm5(p * 1.18 + 1.45 * q + vec2(1.7, 9.2) + wind),
      fbm5(p * 1.18 + 1.45 * q + vec2(8.3, 2.8) + wind * 0.8)
    );

    // Layer A: Soft mid-high sunset stratus/altocumulus bands
    float stratusRaw = fbm5(p * 0.88 + 0.95 * r + wind * 0.55);
    float stratus = smoothstep(0.46, 0.78, stratusRaw);

    // Layer B: Fine wind-stretched high-altitude wispy cirrus streaks
    vec2 cirrusP = vec2(p.x * 0.68 + p.y * 0.24, p.y * 2.15 - p.x * 0.18);
    float cirrusRaw = fbm5(cirrusP + 0.72 * q + wind * 1.25);
    float cirrus = smoothstep(0.52, 0.86, cirrusRaw) * 0.68;

    return clamp(max(stratus, cirrus * 0.92 + stratus * 0.35), 0.0, 1.0);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);

    float elev = clamp(dir.y, -0.45, 1.0);
    float up = max(dir.y, 0.0);

    // Physical-inspired Rayleigh sky gradient with luminous terrestrial upper hemisphere
    float horizonFactor = pow(1.0 - up, 2.75);
    float midFactor = pow(1.0 - up, 1.12);
    vec3 midSky = mix(uZenithColor, uHorizonColor, 0.46);
    vec3 skyCol = mix(uZenithColor, midSky, midFactor);
    skyCol = mix(skyCol, uHorizonColor, horizonFactor);

    // Sunward Mie forward scattering glow
    float cosTheta = max(dot(dir, sunDir), 0.0);
    float sunElev = clamp(sunDir.y, 0.0, 1.0);
    float warmScatter = pow(cosTheta, 3.6) * (0.48 + 0.52 * horizonFactor);
    float tightMie = pow(cosTheta, 26.0) * 0.50;
    float aureole = pow(cosTheta, 240.0) * 1.12;

    // Crisp solar disc with calibrated HDR energy so bloom (>1.45) softly halates sun only
    float sunDisc = smoothstep(0.99925, 0.99972, cosTheta);
    float sunVisibility = smoothstep(-0.04, 0.06, sunDir.y) * smoothstep(-0.02, 0.03, dir.y);

    vec3 mieCol = uGlowColor * (warmScatter * 0.66 + tightMie + aureole) * (0.48 + 0.52 * uSunIntensity * 0.3);
    skyCol += mieCol * smoothstep(-0.08, 0.14, dir.y);
    skyCol += uGlowColor * sunDisc * sunVisibility * (2.5 + uSunIntensity * 0.5);

    // Curved upper-atmosphere sunset cirrus & stratus cloud dome (y > 0.04)
    if (dir.y > 0.035 && uCloudOpacity > 0.001) {
      // Exact ray-sphere projection onto curved atmospheric cloud shell for natural perspective foreshortening
      float shellT = -dir.y + sqrt(dir.y * dir.y + 0.24);
      // uCloudScale sets how many noise cells span the sky (at 1.12 the whole dome sampled a
      // single, nearly constant cell, so clouds never appeared).
      vec2 cloudUV = dir.xz * shellT * uCloudScale;
      vec2 wind = vec2(uTime * 0.0042, -uTime * 0.0024);

      float density = sampleCloudField(cloudUV, wind);

      // Directional sun-offset self-shadow sample for sculpted sunlit cloud rims & soft slate-violet undersides
      vec2 sunStep = normalize(sunDir.xz + vec2(0.0001)) * 0.14;
      float densityTowardSun = sampleCloudField(cloudUV + sunStep, wind);
      float litFactor = clamp(0.55 + (density - densityTowardSun) * 1.65, 0.0, 1.0);

      // Clean horizon & high-zenith fade (zero hard cutoffs or tiling bands)
      float horizonFade = smoothstep(0.04, 0.24, dir.y) * (1.0 - smoothstep(0.76, 0.99, dir.y) * 0.38);
      float cloudAlpha = density * horizonFade * uCloudOpacity;

      // Forward-scattered golden-peach/coral silver lining near sun azimuth + soft slate-violet cloud shadow
      float forwardScatter = pow(cosTheta, 5.0) * 0.78 + pow(cosTheta, 18.0) * 0.45;
      float edgeTranslucency = (1.0 - smoothstep(0.25, 0.92, density)) * (0.45 + 0.55 * forwardScatter);

      vec3 cloudShadow = mix(
        uZenithColor * 1.38 + vec3(0.07, 0.055, 0.095),
        uHorizonColor * 0.74,
        0.44 + 0.22 * horizonFactor
      );
      vec3 cloudCoral = mix(uHorizonColor * 1.14, uGlowColor * 1.36, 0.52 + 0.35 * (1.0 - sunElev));
      vec3 cloudRim = uGlowColor * (1.35 + 0.45 * forwardScatter);

      vec3 cloudCol = mix(cloudShadow, cloudCoral, smoothstep(0.18, 0.88, litFactor));
      cloudCol = mix(cloudCol, cloudRim, clamp(edgeTranslucency * (0.42 + 0.58 * forwardScatter), 0.0, 0.85));

      // Subtle atmospheric perspective tint so distant low-angle clouds melt softly into horizon haze
      float distHaze = 1.0 - smoothstep(0.04, 0.32, dir.y);
      cloudCol = mix(cloudCol, uHorizonColor * 1.04, distHaze * 0.55);

      skyCol = mix(skyCol, cloudCol, cloudAlpha * 0.72);
    }

    // Strictly gate stars to deep night / astronomical twilight ONLY (0.0 whenever sun > 0.6 deg)
    float nightGate = smoothstep(0.01, -0.10, sunDir.y);
    float starMask = nightGate * smoothstep(0.18, 0.62, dir.y);
    if (starMask > 0.001) {
      // Isotropic 3D sphere cells: no projection stretch, no lattice resonance.
      const float STAR_CELLS = 260.0;
      const float STAR_RADIUS = 0.24;           // in cell units (~1px at 1280w, ~3px at 4K)
      vec3 sp = dir * STAR_CELLS;
      vec3 cell = floor(sp);
      float starRand = starHash13(cell);
      if (starRand > 0.9955) {
        // Star centre kept >= STAR_RADIUS inside its cell, so the soft disc is never cut
        // by a cell boundary (no half-stars). Off-shell centres read as fainter stars.
        vec3 jitter = STAR_RADIUS + starHash33(cell + 17.0) * (1.0 - 2.0 * STAR_RADIUS);
        float d = length(sp - (cell + jitter)) / STAR_RADIUS;
        float core = 1.0 - smoothstep(0.0, 1.0, d);
        core *= core;
        float mag = 0.45 + 0.55 * starHash13(cell + 41.0);
        float twinkle = 0.78 + 0.22 * sin(uTime * 1.7 + starRand * 6283.0);
        vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.93, 0.82), starHash13(cell + 73.0));
        skyCol += tint * core * mag * twinkle * starMask * 0.85;
      }
    }

    // Seamless horizon-to-fog atmospheric band (zero hard seam at y = 0)
    float fogBand = smoothstep(0.14, -0.02, elev);
    skyCol = mix(skyCol, uFogColor, fogBand * 0.86);

    // Below horizon (y < 0): realistic soft warm earth/lagoon terrestrial bounce for PMREM IBL
    // (Prevents crushed black undersides on canopies, eaves, limestone arches, and bicycle frames!)
    if (dir.y < 0.0) {
      vec3 warmEarthBounce = mix(
        uFogColor * 0.68,
        mix(uHorizonColor * 0.42, vec3(0.28, 0.24, 0.19), 0.48),
        smoothstep(0.0, -0.42, dir.y)
      );
      skyCol = mix(skyCol, warmEarthBounce, smoothstep(0.0, -0.09, dir.y));
    }

    gl_FragColor = vec4(max(skyCol, vec3(0.0)), 1.0);
  }
`;

export function createSkyDome(initialMood = {}) {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(-0.6, 0.3, 0.7).normalize() },
    uZenithColor: { value: new THREE.Color(initialMood.skyZenith || '#1f3559') },
    uHorizonColor: { value: new THREE.Color(initialMood.skyHorizon || '#e5ab7d') },
    uGlowColor: { value: new THREE.Color(initialMood.skyGlowColor || '#ffc684') },
    uFogColor: { value: new THREE.Color(initialMood.fogColor || '#c9ad96') },
    uTime: { value: 0 },
    uSunIntensity: { value: initialMood.sunIntensity ?? 3.6 },
    uCloudOpacity: { value: 0.86 },
    uCloudScale: { value: (typeof window !== 'undefined' && window.__WORLD_TUNE__?.cloudScale) || 9.0 }
  };

  const material = new THREE.ShaderMaterial({
    name: 'ContinuumSkyShader',
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false
  });

  const geometry = new THREE.SphereGeometry(680, 48, 32);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'AtmosphericSkyDome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;

  return { mesh, material, uniforms };
}
