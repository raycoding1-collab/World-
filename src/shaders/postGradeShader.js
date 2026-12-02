import * as THREE from 'three';

/**
 * Cinema finishing ShaderPass applied AFTER OutputPass (in display-referred sRGB space).
 * Zero double tone-mapping: ACESFilmicToneMapping & linear->sRGB happen once in OutputPass;
 * this pass adds subtle 2.4% monochrome 35mm film grain (strictly deterministic in uTime),
 * restrained optical vignette, delicate shadow/highlight contrast refinement, and smooth
 * theatrical fade-to-black (uFade: 0.0 = normal, 1.0 = pure black).
 */
export const PostGradeShader = {
  name: 'ContinuumPostGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0.0 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uGrainStrength: { value: 0.024 },
    uVignetteStrength: { value: 0.24 },
    uVignetteSoftness: { value: 0.66 },
    uContrast: { value: 1.03 },
    uSaturation: { value: 1.035 },
    uShadowLift: { value: 0.002 },
    uFade: { value: 0.0 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;

    varying vec2 vUv;

    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uGrainStrength;
    uniform float uVignetteStrength;
    uniform float uVignetteSoftness;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uShadowLift;
    uniform float uFade;

    // Interleaved gradient noise for clean, non-clumpy monochrome film grain
    float interleavedGradientNoise(vec2 pixelCoord, float frameSeed) {
      vec2 p = pixelCoord + vec2(frameSeed * 5.588238, frameSeed * 3.171592);
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // Delicate filmic S-curve micro-contrast & gentle shadow readability
      col = (col - 0.5) * uContrast + 0.5;
      col += uShadowLift * (1.0 - smoothstep(0.0, 0.35, dot(col, vec3(0.299, 0.587, 0.114))));

      // Subtle saturation polish
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      // Restrained optical edge vignette
      vec2 centered = vUv - 0.5;
      float aspect = uResolution.x / max(uResolution.y, 1.0);
      centered.x *= mix(1.0, aspect * 0.62, 0.45);
      float radius = length(centered);
      float vig = 1.0 - smoothstep(uVignetteSoftness * 0.50, uVignetteSoftness * 1.30, radius) * uVignetteStrength;
      col *= vig;

      // Subtle 2.4% monochrome 35mm grain driven strictly by deterministic uTime
      float seed = fract(floor(uTime * 60.0 + 0.5) * 0.61803398875);
      float n1 = interleavedGradientNoise(gl_FragCoord.xy, seed);
      float n2 = interleavedGradientNoise(gl_FragCoord.xy + vec2(17.3, 9.1), seed + 0.37);
      float grain = (n1 + n2 - 1.0);
      float midtoneMask = smoothstep(0.02, 0.18, luma) * (1.0 - smoothstep(0.78, 1.0, luma) * 0.65);
      col += vec3(grain * uGrainStrength * (0.45 + 0.55 * midtoneMask));

      // Silky theatrical fade-to-black (applied last so pure black has zero grey grain floor)
      float visibility = clamp(1.0 - uFade, 0.0, 1.0);
      col = clamp(col, 0.0, 1.0) * visibility;

      gl_FragColor = vec4(col, texel.a);
    }
  `
};
