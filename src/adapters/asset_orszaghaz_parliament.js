import * as THREE from 'three';
import { Kit } from './parliament/geo/kit.js';
import { createMaterials } from './parliament/materials/materials.js';
import { buildBuilding2 } from './parliament/arch/building2.js';
import {
  getHeroSlot,
  getSafeLightingState,
  normalizeAndPlace,
  harmonizeMaterials,
  createContactShadow,
  disposeObject3D
} from './utils.js';

export const HERO_ID = 'orszaghaz-parliament';

export async function init(sharedContext = {}) {
  const slot = getHeroSlot(sharedContext, HERO_ID);
  const texSize = sharedContext?.quality === 'cinema4k' ? 1024 : 512;

  const { materials, uniforms } = createMaterials({ tex: texSize });
  const kit = new Kit(materials);
  buildBuilding2(kit);

  const buildingGroup = kit.build(new THREE.Group());
  buildingGroup.name = 'OrszaghazParliamentInner';

  // Normalize scale and ground flush at y = 0 -> slot.groundY = 2.2
  const { outerGroup, bounds, scaleApplied, localSize } = normalizeAndPlace(buildingGroup, slot, {
    useTargetScale: true,
    centerXZ: true,
    groundYToZero: true
  });

  // Subtle grounded contact-AO shadow on the travertine quay
  const contactAO = createContactShadow(localSize.x * 0.52, localSize.z * 0.54, 0.28);
  outerGroup.add(contactAO);

  // Harmonize all materials with shared HDR PMREM & shadows
  harmonizeMaterials(outerGroup, sharedContext, {
    maxEmissive: 2.0,
    castShadow: true,
    receiveShadow: true
  });

  // Keep all limestone, arcade, and dome solid geometry on Layer 0 so it reflects radiantly in the mirror lagoon
  outerGroup.traverse((obj) => {
    if (obj.isMesh || obj.isInstancedMesh) {
      obj.layers.set(0);
    }
  });

  // Physically placed 2,700K warm golden architectural uplight PointLight array:
  // 6 evenly spaced along the Danube quay arcade colonnade base + 2 grazing the 16-sided maroon dome drum & spires
  const floodLights = [];
  const floodSpecs = [
    // Danube quay arcade base uplights (local z = +18.2m, ~2.3m in front of limestone colonnade)
    { pos: [-35.0, 2.6, 18.2], color: 0xffbe6b, baseIntensity: 17.5, distance: 30.0, decay: 1.6 },
    { pos: [-21.5, 2.6, 18.2], color: 0xffbe6b, baseIntensity: 19.0, distance: 30.0, decay: 1.6 },
    { pos: [-8.5, 2.8, 18.8], color: 0xffc06d, baseIntensity: 20.0, distance: 32.0, decay: 1.6 },
    { pos: [8.5, 2.8, 18.8], color: 0xffc06d, baseIntensity: 20.0, distance: 32.0, decay: 1.6 },
    { pos: [21.5, 2.6, 18.2], color: 0xffbe6b, baseIntensity: 19.0, distance: 30.0, decay: 1.6 },
    { pos: [35.0, 2.6, 18.2], color: 0xffbe6b, baseIntensity: 17.5, distance: 30.0, decay: 1.6 },
    // Central 16-sided dome drum & crocketed spire uplights
    { pos: [-6.0, 14.2, 13.6], color: 0xffc472, baseIntensity: 17.0, distance: 28.0, decay: 1.6 },
    { pos: [6.0, 14.2, 13.6], color: 0xffc472, baseIntensity: 17.0, distance: 28.0, decay: 1.6 }
  ];

  const floodRig = new THREE.Group();
  floodRig.name = 'OrszaghazArchitecturalFloodlights';
  for (let i = 0; i < floodSpecs.length; i++) {
    const spec = floodSpecs[i];
    const light = new THREE.PointLight(spec.color, spec.baseIntensity, spec.distance, spec.decay);
    light.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    light.castShadow = false;
    light.layers.set(0);
    floodRig.add(light);
    floodLights.push({ light, baseIntensity: spec.baseIntensity, phase: i * 1.17 });
  }
  outerGroup.add(floodRig);

  function update(t, _dt = 0.016, proximity = 0.0) {
    uniforms.uTime.value = t;
    const ls = getSafeLightingState(sharedContext);
    const tw = THREE.MathUtils.clamp(ls.twilightFactor ?? 0.25, 0, 1);

    // Deterministic golden-hour to blue-hour Budapest architectural floodlighting:
    // sculpted & restrained limestone facade lighting (~30% pulled back from blown-out cream)
    // so warm golden leaded-glass Gothic windows and deep shadowed Danube arcades hold rich
    // dramatic contrast against the indigo blue-hour sky and floating water lanterns.
    const breathe = 0.97 + 0.03 * Math.sin(t * 0.75);
    const proxBoost = 1.0 + 0.10 * proximity;
    const twEase = tw * tw * (3.0 - 2.0 * tw);
    uniforms.uGlow.value = THREE.MathUtils.lerp(0.55, 1.88, twEase) * proxBoost * breathe;
    uniforms.uFlood.value = THREE.MathUtils.lerp(0.14, 0.62, twEase) * (1.0 + 0.06 * proximity);

    const lightGain = THREE.MathUtils.lerp(0.22, 0.86, twEase) * (1.0 + 0.06 * proximity);
    for (let i = 0; i < floodLights.length; i++) {
      const fl = floodLights[i];
      const shimmer = 0.98 + 0.02 * Math.sin(t * 1.1 + fl.phase);
      fl.light.intensity = fl.baseIntensity * lightGain * shimmer;
    }
  }

  // Initialize deterministically at t = 0
  update(0, 0.016, 0);

  function dispose() {
    disposeObject3D(outerGroup, sharedContext?.envMap || sharedContext?.scene?.environment || null);
  }

  return {
    id: slot.id,
    name: slot.name,
    group: outerGroup,
    bounds,
    scaleApplied,
    heroCameraAnchor: slot.heroCameraAnchor,
    moodPreset: slot.moodPreset,
    update,
    dispose
  };
}
