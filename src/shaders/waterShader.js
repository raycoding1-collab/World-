import * as THREE from 'three';

const WATER_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vTerrainUV;
  varying vec4 vReflClipPos;

  uniform float uTime;
  uniform float uWaterLevel;
  uniform float uTerrainSize;
  uniform mat4 uReflectViewProj;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);

    // Subtle low-amplitude lagoon swell (strictly deterministic in uTime)
    float swellA = sin(worldPos.x * 0.14 + worldPos.z * 0.11 + uTime * 0.65) * 0.020;
    float swellB = cos(worldPos.x * 0.09 - worldPos.z * 0.16 + uTime * 0.52) * 0.016;
    worldPos.y += swellA + swellB;

    vWorldPos = worldPos.xyz;
    vTerrainUV = (worldPos.xz / uTerrainSize) + 0.5;

    // Exact reflection-camera clip coordinates on the horizontal mirror plane y = uWaterLevel
    vReflClipPos = uReflectViewProj * vec4(worldPos.x, uWaterLevel, worldPos.z, 1.0);

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  precision highp float;

  varying vec3 vWorldPos;
  varying vec2 vTerrainUV;
  varying vec4 vReflClipPos;

  uniform float uTime;
  uniform float uWaterLevel;
  uniform float uTerrainMinY;
  uniform float uTerrainMaxY;
  uniform sampler2D uHeightMap;

  // Half-resolution linear-HDR planar reflection buffer
  uniform sampler2D uReflectionMap;
  uniform float uHasReflection;

  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGlowColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uTwilightFactor;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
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

  // Multi-octave calm lagoon capillary ripple field (deterministic in t)
  float waveHeight(vec2 p, float t) {
    float w = 0.0;
    w += sin(dot(p, vec2(0.42, 0.27)) + t * 0.85) * 0.028;
    w += sin(dot(p, vec2(-0.31, 0.51)) + t * 0.72) * 0.022;
    w += sin(dot(p, vec2(0.68, -0.44)) - t * 1.08) * 0.013;

    vec2 q = p * 0.48 + vec2(t * 0.14, -t * 0.10);
    w += (vnoise(q) - 0.5) * 0.036;
    w += (vnoise(q * 2.15 + vec2(-t * 0.22, t * 0.18)) - 0.5) * 0.019;
    w += (vnoise(q * 4.4 + vec2(t * 0.30, t * 0.25)) - 0.5) * 0.009;
    return w;
  }

  vec3 computeWaveNormal(vec2 p, float t, float calmMask) {
    float eps = 0.18;
    float hC = waveHeight(p, t);
    float hX = waveHeight(p + vec2(eps, 0.0), t);
    float hZ = waveHeight(p + vec2(0.0, eps), t);
    float amp = mix(0.32, 0.72, calmMask);
    return normalize(vec3((hC - hX) * amp / eps, 1.0, (hC - hZ) * amp / eps));
  }

  vec3 sampleSkyReflectionFallback(vec3 reflDir) {
    vec3 dir = normalize(reflDir);
    vec3 sunDir = normalize(uSunDir);
    float up = max(dir.y, 0.0);

    float horizonFactor = pow(1.0 - up, 2.75);
    vec3 midSky = mix(uZenithColor, uHorizonColor, 0.46);
    vec3 skyCol = mix(uZenithColor, midSky, pow(1.0 - up, 1.12));
    skyCol = mix(skyCol, uHorizonColor, horizonFactor);

    float cosTheta = max(dot(dir, sunDir), 0.0);
    float warmScatter = pow(cosTheta, 4.2) * (0.45 + 0.55 * horizonFactor);
    float tightMie = pow(cosTheta, 32.0) * 0.42;
    skyCol += uGlowColor * (warmScatter * 0.60 + tightMie) * (0.45 + 0.55 * uSunIntensity * 0.3);

    return skyCol;
  }

  void main() {
    vec3 viewVec = cameraPosition - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 0.0001);

    // Sample baked archipelago bathymetry heightmap
    vec2 uv = clamp(vTerrainUV, vec2(0.002), vec2(0.998));
    float inBounds = step(0.001, vTerrainUV.x) * step(vTerrainUV.x, 0.999) *
                     step(0.001, vTerrainUV.y) * step(vTerrainUV.y, 0.999);
    float encodedH = texture2D(uHeightMap, uv).r;
    float bedY = mix(-4.6, mix(uTerrainMinY, uTerrainMaxY, encodedH), inBounds);
    float waterDepth = max(0.0, uWaterLevel - bedY);

    // Serene mirror inner basin, gently livelier outer lagoon, calm right against shorelines
    float distCalm = smoothstep(20.0, 145.0, length(vWorldPos.xz));
    float shoreCalm = smoothstep(0.0, 3.2, waterDepth);
    vec3 N = computeWaveNormal(vWorldPos.xz, uTime, distCalm * shoreCalm);

    // Distance normal attenuation to eliminate far specular aliasing
    float normalFade = 1.0 - smoothstep(130.0, 360.0, dist);
    N = normalize(mix(vec3(0.0, 1.0, 0.0), N, 0.22 + 0.78 * normalFade));

    // Physical Schlick Fresnel (F0 = 0.025) with expressive grazing mirror reflectivity
    float NoV = max(dot(N, V), 0.0);
    float F0 = 0.025;
    float fresnel = F0 + (1.0 - F0) * pow(1.0 - NoV, 4.4);
    // Keep subtle crisp architectural mirror readability even at mid-elevated establishing angles
    fresnel = clamp(fresnel * 1.14 + 0.08 * (1.0 - NoV), 0.04, 0.94);

    // Deep teal-obsidian water body absorption
    vec3 shallowColor = vec3(0.030, 0.092, 0.095);
    vec3 deepObsidian = vec3(0.009, 0.026, 0.036);
    float depthT = 1.0 - exp(-waterDepth * 0.68);
    vec3 bodyCol = mix(shallowColor, deepObsidian, depthT);

    // Darkened wet-rock littoral contact absorption hugging stone seawalls & basalt shores
    float shoreAO = mix(0.38, 1.0, smoothstep(0.0, 1.6, waterDepth));
    bodyCol *= shoreAO;

    // Analytic sky reflection fallback
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 fallbackRefl = sampleSkyReflectionFallback(R);

    // Half-resolution linear-HDR planar reflection lookup with shore-damped ripple distortion
    vec3 reflCol = fallbackRefl;
    if (uHasReflection > 0.5 && vReflClipPos.w > 0.001) {
      vec2 baseReflUV = (vReflClipPos.xy / vReflClipPos.w) * 0.5 + 0.5;

      // Damp ripple UV distortion near shoreline (depth < 0.85m) and screen edges so shores never bleed!
      float shoreDamp = smoothstep(0.0, 0.85, waterDepth);
      float edgeMargin = min(
        min(baseReflUV.x, 1.0 - baseReflUV.x),
        min(baseReflUV.y, 1.0 - baseReflUV.y)
      );
      float edgeDamp = smoothstep(0.0, 0.06, edgeMargin);
      float distDistort = 1.0 / (1.0 + dist * 0.012);
      vec2 rippleOffset = vec2(N.x, N.z) * (0.042 * shoreDamp * edgeDamp * (0.45 + 0.55 * distDistort));

      vec2 sampleUV = clamp(baseReflUV + rippleOffset, vec2(0.003), vec2(0.997));
      vec3 planarSample = texture2D(uReflectionMap, sampleUV).rgb;

      // Subtle clean edge fade into analytic sky only at extreme viewport borders
      float validMask = smoothstep(-0.02, 0.04, edgeMargin) * uHasReflection;
      reflCol = mix(fallbackRefl, planarSample, validMask);
    }

    // Crisp sun specular shimmer across mirror ripples (GGX-like dual lobe)
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float NoH = max(dot(N, H), 0.0);
    float specBroad = pow(NoH, 120.0) * 0.34;
    float specTight = pow(NoH, 760.0) * 1.85;
    float sunAbove = smoothstep(-0.02, 0.08, L.y);
    vec3 sunSpec = uSunColor * (specBroad + specTight) * uSunIntensity * 0.32 * sunAbove;

    // Combine deep teal-obsidian water body + crisp planar mirror reflection + sun sparkle
    vec3 waterCol = mix(bodyCol, reflCol, fresnel) + sunSpec * smoothstep(0.05, 0.55, waterDepth);

    // Subtle darkened wet-edge absorption in final 0.35m shallows (ZERO bright white/cyan shoreline halo!)
    float wetEdgeDark = mix(0.62, 1.0, smoothstep(0.0, 0.38, waterDepth));
    waterCol *= wetEdgeDark;

    // Exact FogExp2 atmospheric integration matching Three.js scene.fog
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

    // Ultra-smooth depth-based shoreline alpha feathering into wet darkened basalt shoreline rock
    float shoreAlpha = mix(1.0, smoothstep(0.0, 0.32, waterDepth), inBounds);

    gl_FragColor = vec4(max(waterCol, vec3(0.0)), shoreAlpha);
  }
`;

export function createLagoonWater(options = {}) {
  const {
    terrainSize = 440,
    waterLevel = 0.0,
    terrainMinY = -6.0,
    terrainMaxY = 24.0,
    heightMap = null,
    segments = 160,
    initialMood = {}
  } = options;

  const uniforms = {
    uTime: { value: 0 },
    uWaterLevel: { value: waterLevel },
    uTerrainSize: { value: terrainSize },
    uTerrainMinY: { value: terrainMinY },
    uTerrainMaxY: { value: terrainMaxY },
    uHeightMap: { value: heightMap },
    uReflectionMap: { value: null },
    uReflectViewProj: { value: new THREE.Matrix4() },
    uHasReflection: { value: 0.0 },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.3, 0.7).normalize() },
    uSunColor: { value: new THREE.Color(initialMood.sunColor || '#ffd5a0') },
    uSunIntensity: { value: initialMood.sunIntensity ?? 3.6 },
    uZenithColor: { value: new THREE.Color(initialMood.skyZenith || '#1f3559') },
    uHorizonColor: { value: new THREE.Color(initialMood.skyHorizon || '#e5ab7d') },
    uGlowColor: { value: new THREE.Color(initialMood.skyGlowColor || '#ffc684') },
    uFogColor: { value: new THREE.Color(initialMood.fogColor || '#c9ad96') },
    uFogDensity: { value: initialMood.fogDensity ?? 0.0019 },
    uTwilightFactor: { value: 0.2 }
  };

  const material = new THREE.ShaderMaterial({
    name: 'ContinuumLagoonWaterShader',
    vertexShader: WATER_VERTEX,
    fragmentShader: WATER_FRAGMENT,
    uniforms,
    side: THREE.FrontSide,
    transparent: true,
    depthWrite: false
  });

  // Span out cleanly to the outer mountain horizon
  const geometry = new THREE.PlaneGeometry(980, 980, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ContinuumLagoonWater';
  mesh.position.y = waterLevel;
  mesh.renderOrder = 1;
  mesh.receiveShadow = false;
  mesh.castShadow = false;

  return { mesh, material, uniforms };
}
