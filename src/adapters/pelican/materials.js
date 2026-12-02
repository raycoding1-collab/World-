// Self-contained per-material shader patching for Pelican & Cherry-Red Cruiser.
// NEVER mutates THREE.ShaderChunk (no installChunks).
// Computes backlit thin-surface translucency (gular pouch, bill, feathers) and warm rim
// lighting directly inside each patched material's fragment shader using unified world sun state.
import * as THREE from 'three';

export const G = {
  uRimColor: { value: new THREE.Color(1.0, 0.86, 0.70).multiplyScalar(0.55) },
  uSunDirWorld: { value: new THREE.Vector3(-0.7, 0.35, -0.6).normalize() },
  uSunColor: { value: new THREE.Color(1.0, 0.86, 0.68) },
  uTime: { value: 0 },
  uContact: {
    value: [
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0)
    ]
  },
  uRoadScroll: { value: 0 }
};

let keyId = 0;

export function patch(mat, opts = {}) {
  const key = 'pelPatch_' + keyId++;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';

  mat.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    let fh = '';
    let fb = '';
    let vh = '';
    let vb = '';

    shader.uniforms.uTime = G.uTime;

    if (opts.translucency) {
      shader.uniforms.uPelSunDirWorld = G.uSunDirWorld;
      shader.uniforms.uPelSunColor = G.uSunColor;
      shader.uniforms.uTransColor = { value: opts.translucency.color };
      shader.uniforms.uTransAmt = { value: opts.translucency.amount ?? 1.0 };
      shader.uniforms.uTransWrap = { value: opts.translucency.wrap ?? 0.0 };
      fh +=
        'uniform vec3 uPelSunDirWorld; uniform vec3 uPelSunColor; uniform vec3 uTransColor; uniform float uTransAmt; uniform float uTransWrap;\n';
      if (!/transMask/.test(opts.fragPre || '')) fh += '#define transMask 1.0\n';
      fb += `{
        vec3 pelSunV = normalize((viewMatrix * vec4(uPelSunDirWorld, 0.0)).xyz);
        vec3 pelTransLight = uPelSunColor * clamp(-dot(normal, pelSunV), 0.0, 1.0);
        vec3 pelTransWrap = uPelSunColor * clamp(dot(normal, pelSunV) * 0.5 + 0.5, 0.0, 1.0);
        reflectedLight.directDiffuse += (pelTransLight * uTransAmt + pelTransWrap * uTransWrap) * uTransColor * RECIPROCAL_PI * transMask * 0.85;
      }\n`;
    }

    if (opts.rim) {
      shader.uniforms.uRimColor = G.uRimColor;
      shader.uniforms.uPelRimSunWorld = G.uSunDirWorld;
      shader.uniforms.uRimAmt = { value: opts.rim };
      fh += 'uniform vec3 uRimColor; uniform vec3 uPelRimSunWorld; uniform float uRimAmt;\n';
      fb += `{
        vec3 pelRimDir = normalize((viewMatrix * vec4(uPelRimSunWorld, 0.0)).xyz);
        float pelFr = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 3.0);
        float pelRl = clamp(dot(normal, pelRimDir) * 0.6 + 0.4, 0.0, 1.0);
        reflectedLight.directDiffuse += uRimColor * pelFr * pelRl * uRimAmt * (0.35 + 0.65 * material.diffuseColor);
      }\n`;
    }

    if (opts.worldPos) {
      vh += 'varying vec3 vWPos; varying vec3 vLPos;\n';
      vb += 'vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vLPos = transformed;\n';
      fh += 'varying vec3 vWPos; varying vec3 vLPos;\n';
    }

    if (opts.uniforms) Object.assign(shader.uniforms, opts.uniforms);
    fh += opts.fragHead || '';
    vh += opts.vertHead || '';
    vb += opts.vertBody || '';

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + vh)
      .replace('#include <project_vertex>', (opts.vertPre || '') + '\n#include <project_vertex>\n' + vb);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + fh)
      .replace('#include <lights_fragment_begin>', (opts.fragPre || '') + '\n#include <lights_fragment_begin>')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + fb + (opts.fragBody || ''));

    if (opts.fragMap) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + opts.fragMap);
    }
    if (opts.fragRough) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n' + opts.fragRough
      );
    }
    if (opts.fragNormal) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n' + opts.fragNormal
      );
    }
    if (opts.onShader) opts.onShader(shader);
  };

  mat.customProgramCacheKey = () => prevKey() + key;
  return mat;
}
