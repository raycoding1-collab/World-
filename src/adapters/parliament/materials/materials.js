// Isolated material library for Országház Parliament.
// Patched with building-local architectural uplighting and warm leaded-pane interior glow
// smoothly driven by shared golden-hour / twilight sun elevation.
import * as THREE from 'three';
import * as TX from './textures.js';
import { weather } from './realism.js';

const PARL_FLOOD_PARS = /* glsl */`
uniform float uParlFlood;
uniform vec3 uParlFloodColor;
varying vec3 vParlFLocal;
varying vec3 vParlFNLocal;
float parlUplight(vec3 L, vec3 N, float k, float c) {
  float d = length(L);
  vec3 l = L / max(d, 1e-3);
  float ndl = max(dot(N, l) * 0.84 + 0.16, 0.0);
  float aim = 0.55 + 1.15 * clamp(-l.y, 0.0, 1.0);
  return ndl * aim * k / (d + c);
}
vec3 parlFloodLight(vec3 P, vec3 N, float floodMul) {
  if (uParlFlood <= 0.001) return vec3(0.0);
  float a = 0.0;
  // Architectural bay-scalloped uplight along the grand Danube quay & colonnades (y = 0..52m native = 0..16m world)
  float hMask = (1.0 - smoothstep(14.0, 56.0, P.y)) * smoothstep(-1.0, 1.5, P.y);
  float scal = mix(0.68 + 0.32 * pow(cos(3.14159 * P.x / 4.8), 2.0), 1.0, smoothstep(2.0, 18.0, P.y));
  a += parlUplight(vec3(clamp(P.x, -138.0, 138.0), 0.6, 46.0) - P, N, 32.0, 6.5) * scal;
  a += parlUplight(vec3(clamp(P.x, -110.0, 110.0), 0.6, -34.0) - P, N, 22.0, 7.0) * scal * smoothstep(34.0, 46.0, abs(P.x));
  a += parlUplight(vec3(clamp(P.x, -44.0, 44.0), 0.6, -86.0) - P, N, 22.0, 7.0) * scal;
  a += parlUplight(vec3(148.0, 0.6, clamp(P.z, -30.0, 44.0)) - P, N, 20.0, 7.0);
  a += parlUplight(vec3(-148.0, 0.6, clamp(P.z, -30.0, 44.0)) - P, N, 20.0, 7.0);

  // Height-attenuated warm 2,700K grazing wash on outward Danube-facing limestone reliefs & colonnades
  float frontFacing = smoothstep(-0.15, 0.75, N.z) * smoothstep(10.0, 29.0, P.z);
  float sideFacing = smoothstep(0.15, 0.85, abs(N.x)) * smoothstep(95.0, 128.0, abs(P.x));
  float graze = (frontFacing * 0.82 + sideFacing * 0.45) * hMask * (0.72 + 0.28 * scal);
  a += graze * 1.15;

  // Central 16-sided maroon dome drum, Gothic ribs & lantern crown floodlighting
  vec3 domeL = vec3(0.0, 38.0, 18.0) - P;
  float domeD = length(domeL);
  float domeH = smoothstep(22.0, 34.0, P.y) * (1.0 - smoothstep(74.0, 96.0, P.y));
  float domeRad = 1.0 - smoothstep(14.0, 32.0, length(P.xz - vec2(0.0, 7.8)));
  float domeN = max(dot(N, domeL / max(domeD, 1e-3)) * 0.7 + 0.3, 0.0);
  a += domeN * 980.0 / (domeD * domeD + 360.0) + domeH * domeRad * (0.48 + 0.45 * max(N.z, 0.0));

  // Flanking central Danube crocketed spire towers (x = +-21, z = 31)
  float towerH = smoothstep(20.0, 32.0, P.y) * (1.0 - smoothstep(56.0, 72.0, P.y));
  float towerNear = 1.0 - smoothstep(5.0, 14.0, min(length(P.xz - vec2(21.0, 31.0)), length(P.xz - vec2(-21.0, 31.0))));
  a += towerH * towerNear * (0.55 + 0.45 * max(N.z, 0.0)) * 0.9;

  return uParlFloodColor * a * uParlFlood * floodMul;
}
`;

function patchFlood(mat, U, floodMul = 1) {
  mat.userData.floodMul = floodMul;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uParlFlood = U.uFlood;
    sh.uniforms.uParlFloodColor = U.uFloodColor;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vParlFLocal;\nvarying vec3 vParlFNLocal;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 fw = vec4(transformed, 1.0);
        vec3 fn = objectNormal;
        #ifdef USE_INSTANCING
          fw = instanceMatrix * fw;
          fn = mat3(instanceMatrix) * fn;
        #endif
        vParlFLocal = fw.xyz;
        vParlFNLocal = normalize(fn);
      }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARL_FLOOD_PARS)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        vec3 fl = parlFloodLight(vParlFLocal, normalize(vParlFNLocal), ${floodMul.toFixed(3)});
        reflectedLight.directDiffuse += material.diffuseColor * fl * 0.49;
        reflectedLight.directSpecular += fl * 0.11;
      }`);
  };
  mat.customProgramCacheKey = () => prevKey() + 'parlFlood_' + floodMul;
  return mat;
}

function patchGlass(mat, U) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uParlGlow = U.uGlow;
    sh.uniforms.uParlGlowColor = U.uGlowColor;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aExtra;\nvarying float vParlExtra;\nvarying vec3 vParlGPos;\nvarying vec3 vParlGLoc;'
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vParlExtra = aExtra;
        vParlGPos = position;
        {
          vec4 glp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            glp = instanceMatrix * glp;
          #endif
          vParlGLoc = glp.xyz;
        }`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uParlGlow;\nuniform vec3 uParlGlowColor;\nvarying float vParlExtra;\nvarying vec3 vParlGPos;\nvarying vec3 vParlGLoc;'
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 cell = floor(vParlGLoc * vec3(0.55, 0.26, 0.55));
          float hc = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          diffuseColor.rgb += vec3(0.085, 0.074, 0.062) * step(0.58, hc) * (0.5 + 0.9 * fract(hc * 7.0));
          roughnessFactor = clamp(roughnessFactor + (fract(hc * 13.0) - 0.5) * 0.05, 0.02, 0.3);
        }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float g = (0.24 + vParlExtra * 0.76) * uParlGlow;
          float lead = step(0.9, fract(vParlGPos.y * 2.2)) * 0.6 + step(0.92, fract(vParlGPos.x * 2.6 + 0.5)) * 0.6;
          totalEmissiveRadiance += uParlGlowColor * g * (1.0 - min(lead, 0.78)) * (0.78 + 0.22 * smoothstep(0.0, 2.0, vParlGPos.y));
        }`
      );
  };
  mat.customProgramCacheKey = () => 'parlGlass';
  mat.userData.instanceExtra = true;
  return mat;
}

export function createMaterials(q = { tex: 512 }) {
  const U = {
    uFlood: { value: 0.38 },
    uFloodColor: { value: new THREE.Color('#f7ad54') },
    uGlow: { value: 0.85 },
    uGlowColor: { value: new THREE.Color('#ffba5c') },
    uTime: { value: 0 }
  };

  const tMain = q.tex || 512;
  const tHalf = Math.max(256, tMain >> 1);

  const ash = TX.stoneAshlar(tMain, 6.4, 7, true);
  const fine = TX.stoneAshlar(tHalf, 3.2, 9, false);
  const roof = TX.roofTiles(tHalf, 2.4, 11, 'slate');
  const domeT = TX.roofTiles(tHalf, 2.0, 13, 'dome');
  const brk = TX.brick(tHalf, 4, 61);
  const zs = TX.zsolnay(256, 1.0);
  const pave = TX.paving(tHalf, 8, 21, 1.0, [0.58, 0.56, 0.53]);
  const quay = TX.paving(tHalf, 6, 23, 0.75, [0.54, 0.52, 0.48]);

  const std = (o) => new THREE.MeshStandardMaterial(o);
  const m = {};

  // Hungarian Süttő limestone: warm ivory-cream, slightly porous
  m.stone = patchFlood(
    std({
      color: 0xe2dacb,
      map: ash.map,
      normalMap: ash.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: ash.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.96
    }),
    U,
    1.05
  );
  m.carve = patchFlood(
    std({
      color: 0xe8e1d2,
      map: fine.map,
      normalMap: fine.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: fine.roughnessMap,
      roughness: 1.0,
      envMapIntensity: 0.98
    }),
    U,
    1.12
  );
  m.statue = patchFlood(
    std({ color: 0xd9d2c4, map: fine.map, normalMap: fine.normalMap, roughness: 0.92, envMapIntensity: 0.95 }),
    U,
    1.15
  );
  m.dark = patchFlood(std({ color: 0x767067, map: fine.map, roughness: 0.9, envMapIntensity: 0.72 }), U, 0.36);
  m.shade = patchFlood(std({ color: 0x342f2a, map: fine.map, roughness: 0.95, envMapIntensity: 0.45 }), U, 0.22);

  // Maroon natural slate (fish-scale), gently reflective
  m.roof = patchFlood(
    std({
      color: 0xeee2e0,
      map: roof.map,
      normalMap: roof.normalMap,
      roughnessMap: roof.roughnessMap,
      roughness: 0.74,
      metalness: 0.05,
      envMapIntensity: 0.95
    }),
    U,
    0.68
  );
  m.domeRoof = patchFlood(
    std({
      color: 0xf6e8e4,
      map: domeT.map,
      normalMap: domeT.normalMap,
      roughnessMap: domeT.roughnessMap,
      roughness: 0.70,
      metalness: 0.06,
      envMapIntensity: 1.02
    }),
    U,
    1.08
  );
  m.lead = patchFlood(std({ color: 0x3b3537, roughness: 0.48, metalness: 0.52, envMapIntensity: 0.9 }), U, 0.45);
  m.brick = patchFlood(
    std({ map: brk.map, normalMap: brk.normalMap, roughnessMap: brk.roughnessMap, roughness: 1.0 }),
    U,
    0.55
  );
  m.zsolnay = patchFlood(std({ map: zs.map, roughness: 0.28, metalness: 0.0, envMapIntensity: 1.0 }), U, 0.55);
  m.glass = patchGlass(
    std({ color: 0x0d141c, roughness: 0.08, metalness: 0.22, envMapIntensity: 1.35, emissive: 0x000000 }),
    U
  );
  m.glass.userData.cast = false;
  m.gold = patchFlood(std({ color: 0xd9a54a, roughness: 0.3, metalness: 0.95, envMapIntensity: 1.15 }), U, 1.0);
  m.iron = patchFlood(std({ color: 0x23282a, roughness: 0.5, metalness: 0.68 }), U, 0.35);
  m.bronze = patchFlood(std({ color: 0x5c4a32, roughness: 0.44, metalness: 0.82 }), U, 0.55);
  m.copper = patchFlood(std({ color: 0x6b9c88, roughness: 0.62, metalness: 0.18, envMapIntensity: 0.85 }), U, 0.45);
  m.paving = patchFlood(
    std({ map: pave.map, normalMap: pave.normalMap, roughnessMap: pave.roughnessMap, roughness: 1.0 }),
    U,
    0.2
  );
  m.quay = patchFlood(
    std({ color: 0xa3a3a0, map: quay.map, normalMap: quay.normalMap, roughnessMap: quay.roughnessMap, roughness: 1.0 }),
    U,
    0.4
  );

  // Per-material building-space weathering
  const LIME = { amount: 0.95, tint: 0.07, grime: [0.54, 0.51, 0.47] };
  weather(m.stone, LIME);
  weather(m.carve, { ...LIME, amount: 1.1, under: 1.25 });
  weather(m.statue, { ...LIME, amount: 1.2, under: 1.3, grime: [0.5, 0.48, 0.45] });
  weather(m.dark, { amount: 0.5, tint: 0.05 });
  weather(m.shade, { amount: 0.4, tint: 0.05 });
  weather(m.roof, { amount: 0.32, tint: 0.12, grime: [1.22, 1.18, 1.14], under: 0, top: 0.35, base: 0 });
  weather(m.domeRoof, { amount: 0.25, tint: 0.1, grime: [1.18, 1.14, 1.1], under: 0, top: 0.3, base: 0 });
  weather(m.copper, { amount: 0.55, tint: 0.18, grime: [0.74, 0.84, 0.8], under: 0.35, top: 0.2, base: 0 });
  weather(m.lead, { amount: 0.28, tint: 0.1, grime: [1.12, 1.12, 1.1], base: 0 });
  weather(m.brick, { amount: 0.65, tint: 0.1, grime: [0.62, 0.58, 0.54] });
  weather(m.quay, { amount: 0.8, tint: 0.1, grime: [0.58, 0.58, 0.54], top: 0.2 });
  weather(m.paving, { amount: 0.45, tint: 0.12, grime: [0.74, 0.72, 0.68], streak: 0, under: 0, base: 0 });

  for (const [k, v] of Object.entries(m)) {
    if (v && v.isMaterial) v.name = 'parl_' + k;
  }

  return { materials: m, uniforms: U };
}
