// Isolated per-material weathering shader hook for Országház Parliament.
// Never mutates THREE.ShaderChunk (no installHaze). Uses local building-space
// coordinates (vParlPos) so weathering streaks & splash zone stay accurate at any world scale.

const PARL_WEATHER_GLSL = /* glsl */`
varying vec3 vParlWPos;
float parlWHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float parlWNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(parlWHash(i), parlWHash(i + vec3(1, 0, 0)), f.x), mix(parlWHash(i + vec3(0, 1, 0)), parlWHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(parlWHash(i + vec3(0, 0, 1)), parlWHash(i + vec3(1, 0, 1)), f.x), mix(parlWHash(i + vec3(0, 1, 1)), parlWHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float parlWFbm(vec3 p) { return 0.55 * parlWNoise(p) + 0.3 * parlWNoise(p * 2.1 + 5.3) + 0.15 * parlWNoise(p * 4.3 + 9.1); }
`;

/**
 * Add building-space weathering to a MeshStandardMaterial.
 * cfg: { amount, tint, grime:[r,g,b], streak, under, top, base }
 */
export function weather(mat, cfg) {
  const c = { amount: 1, tint: 0.1, grime: [0.55, 0.52, 0.48], streak: 1, under: 1, top: 1, base: 1, ...cfg };
  const key = 'parlW_' + JSON.stringify(c);
  const f = (v) => Number(v).toFixed(4);
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';

  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vParlWPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 parlP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          parlP = instanceMatrix * parlP;
        #endif
        vParlWPos = parlP.xyz;
      }`);

    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARL_WEATHER_GLSL)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 wp = vParlWPos;
        vec3 wn = normalize((vec4(nonPerturbedNormal, 0.0) * viewMatrix).xyz);
        float big = parlWFbm(wp * 0.028);
        float mid = parlWNoise(wp * 0.13 + 7.3);
        float str = parlWFbm(vec3(wp.x * 0.8, wp.y * 0.05, wp.z * 0.8) + 3.1);
        float vert = 1.0 - smoothstep(0.55, 0.9, abs(wn.y));
        float dirt = smoothstep(0.5, 0.82, str) * 0.6 * vert * ${f(c.streak)};
        dirt += smoothstep(-0.2, -0.85, wn.y) * 0.5 * ${f(c.under)};
        dirt += smoothstep(0.6, 0.95, wn.y) * 0.22 * ${f(c.top)};
        dirt += (1.0 - smoothstep(0.0, 3.2, wp.y)) * 0.32 * vert * ${f(c.base)};
        dirt = clamp(dirt * ${f(c.amount)} * (0.55 + 0.9 * mid), 0.0, 0.85);
        float tint = (big - 0.5) * ${f(c.tint)} * 2.0 + (mid - 0.5) * ${f(c.tint)};
        diffuseColor.rgb *= 1.0 + tint;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(${c.grime.map(f).join(', ')}), dirt);
        roughnessFactor = clamp(roughnessFactor + dirt * 0.08, 0.04, 1.0);
      }`);
  };
  mat.customProgramCacheKey = () => prevKey() + key;
  return mat;
}
