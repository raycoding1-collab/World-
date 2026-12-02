import * as THREE from 'three';
import { reseed, SPEED, LOOP } from './pelican/util.js';
import { G } from './pelican/materials.js';
import { makeHeroTextures } from './pelican/textures.js';
import { buildBicycle } from './pelican/bicycle.js';
import { buildPelican } from './pelican/pelican.js';
import {
  getHeroSlot,
  getSafeLightingState,
  computeGroundedBox,
  harmonizeMaterials,
  createContactShadow,
  disposeObject3D
} from './utils.js';

export const HERO_ID = 'pelican-cruiser';

export async function init(sharedContext = {}) {
  const slot = getHeroSlot(sharedContext, HERO_ID);
  reseed(20251127);

  const T = makeHeroTextures();
  const bike = buildBicycle(T);
  const pelican = buildPelican(T);

  // Authentic parenting: pelican rides inside bike.lean so frame sway & pedals stay locked
  bike.lean.add(pelican.group);

  // Run initial animation frame so continuous loft body, IK legs & wings are fully built
  const initState = bike.update(0);
  pelican.update(0, initState);

  // Measure exact unscaled local bounds so tires touch y = 0.000 cleanly
  bike.root.updateMatrixWorld(true);
  const rawBox = computeGroundedBox(bike.root);

  const outerGroup = new THREE.Group();
  outerGroup.name = `Hero_${slot.id}`;

  const riderPivot = new THREE.Group();
  riderPivot.name = 'PelicanCruiserRiderPivot';

  // Shift bike.root vertically by -rawBox.min.y so bottom of rubber tires rests at exact y = 0
  const baseTireLiftY = -rawBox.min.y;
  bike.root.position.y = baseTireLiftY;
  riderPivot.add(bike.root);

  const scaleApplied = slot.targetScale ?? 1.35;
  riderPivot.scale.setScalar(scaleApplied);

  // Whisper-subtle soft radial contact shadows directly beneath the rear & front rubber tire contact patches
  // (eliminates any oversized dark disc artifact; sits at exact 8mm world height with polygonOffset & depthWrite=false)
  const tirePatchY = 0.008 / scaleApplied;
  const rearTireContact = createContactShadow(0.24, 0.085, 0.28);
  rearTireContact.name = 'RearTireContactShadow';
  rearTireContact.position.set(-0.56, tirePatchY, 0);
  const frontTireContact = createContactShadow(0.24, 0.085, 0.28);
  frontTireContact.name = 'FrontTireContactShadow';
  frontTireContact.position.set(0.56, tirePatchY, 0);
  riderPivot.add(rearTireContact, frontTireContact);

  // Subtle, ultra-restrained warm golden promenade bollard-bounce fill (intensity <= 0.6, distance: 6m)
  // kissing the camera-facing cherry-red cruiser, wicker basket, baguettes & white pelican feathers
  const promenadeBounceLight = new THREE.PointLight(0xffd296, 0.56, 6.0, 1.5);
  promenadeBounceLight.name = 'PelicanPromenadeBounceFill';
  promenadeBounceLight.position.set(0.35, 1.12, 1.35);
  promenadeBounceLight.castShadow = false;
  promenadeBounceLight.layers.set(0);
  riderPivot.add(promenadeBounceLight);

  outerGroup.add(riderPivot);

  // Build closed CatmullRomCurve3 along the 20-waypoint Lagoon Promenade
  const groundY = slot.groundY ?? 1.6;
  const waypoints = (slot.promenadePath || [[slot.position.x, groundY, slot.position.z]]).map(
    (pt) => new THREE.Vector3(pt[0], groundY, pt[2])
  );
  const promenadeCurve =
    waypoints.length >= 3
      ? new THREE.CatmullRomCurve3(waypoints, slot.promenadeClosed !== false, 'centripetal', 0.5)
      : null;
  const curveLength = promenadeCurve ? promenadeCurve.getLength() : 1.0;

  // Real-world bike speed in scaled world units (matches wheel rotation so zero tire slip!)
  const worldSpeed = SPEED * scaleApplied;

  const _pos = new THREE.Vector3();
  const _tan = new THREE.Vector3();
  const _tanAhead = new THREE.Vector3();
  const _worldPos = new THREE.Vector3();

  function placeAlongPromenade(u) {
    if (!promenadeCurve) {
      riderPivot.position.set(slot.position.x, groundY, slot.position.z);
      riderPivot.rotation.set(0, slot.yaw ?? 0, 0);
      bike.root.position.y = baseTireLiftY;
      bike.root.rotation.x = 0;
      return;
    }
    const uNorm = ((u % 1) + 1) % 1;
    promenadeCurve.getPointAt(uNorm, _pos);
    promenadeCurve.getTangentAt(uNorm, _tan);
    promenadeCurve.getTangentAt((uNorm + 0.012) % 1, _tanAhead);

    // Keep exact deck elevation y = 1.600 everywhere along causeway
    riderPivot.position.set(_pos.x, groundY, _pos.z);

    // Native bicycle +X is forward: yaw = atan2(-tan.z, tan.x) aligns local +X with _tan!
    const yaw = Math.atan2(-_tan.z, _tan.x);

    // Subtle realistic banking into curves derived from tangent curvature
    const crossY = _tan.x * _tanAhead.z - _tan.z * _tanAhead.x;
    const bankRoll = THREE.MathUtils.clamp(crossY * 1.4, -0.14, 0.14);

    riderPivot.rotation.set(0, yaw, 0);
    // Apply subtle curve lean around forward axis (+X) while compensating balloon-tyre sidewall drop
    // so the rubber tire contact patch stays locked to exact minY = 1.600m (< 1mm error!)
    bike.root.rotation.x = bankRoll;
    bike.root.position.y = baseTireLiftY + Math.abs(Math.sin(bankRoll)) * 0.029;
  }

  // Place cleanly at t = 0 near (0, 1.6, 6.4) facing +X along the sunlit central span
  placeAlongPromenade(0);
  outerGroup.updateMatrixWorld(true);

  harmonizeMaterials(outerGroup, sharedContext, {
    maxEmissive: 1.6,
    castShadow: true,
    receiveShadow: true
  });

  // Preserve crisp terrestrial IBL reflections on cherry-red enamel, brushed chrome & cream feathers (Layer 0)
  bike.materials.paint.envMapIntensity = 1.15;
  bike.materials.chrome.envMapIntensity = 1.35;
  pelican.materials.featherBody.envMapIntensity = 1.18;
  pelican.materials.featherFlight.envMapIntensity = 1.18;
  outerGroup.traverse((obj) => {
    if (obj.isMesh || obj.isInstancedMesh) {
      obj.layers.set(0);
    }
  });

  const bounds = computeGroundedBox(riderPivot);

  let currentT = 0;

  // Ride profile (world_layout.json -> pelican hero `rideProfile`): the rider can brake to a stop
  // for the film's finale. Distance, wheel spin and pedalling are all driven by this effective
  // ride time, so they stay consistent (no tyre slip) while braking and freeze when stopped.
  const ride = slot.rideProfile || null;
  function rideTime(t) {
    if (!ride || !(ride.stopAt >= 0)) return t;
    const B = Math.max(0.1, ride.brakeSeconds ?? 3.0);
    if (t <= ride.stopAt) return t;
    const tau = Math.min(t - ride.stopAt, B);
    return ride.stopAt + tau - (tau * tau) / (2 * B);
  }

  // 100% deterministic pure function of t (wheel spin, pedaling leg IK, wing IK, promenade position)
  function update(t, _dt = 0.016, proximity = 0.0) {
    currentT = t;
    const ls = getSafeLightingState(sharedContext);
    G.uTime.value = t;
    G.uSunDirWorld.value.copy(ls.sunDir);
    G.uSunColor.value.copy(ls.sunColor).multiplyScalar(Math.min(ls.sunIntensity * 0.46, 1.75));
    G.uRimColor.value.copy(ls.sunColor).multiplyScalar(0.48 + 0.28 * proximity);

    // Ultra-restrained warm promenade bounce responds gently to dusk & proximity (always <= 0.6)
    promenadeBounceLight.intensity = Math.min(0.6, 0.46 + 0.12 * proximity);

    // Loop time cleanly for Birdy's periodic pedaling/blinking/glancing choreography
    // With a ride profile, bike and bird both follow ride time so the legs never pedal a stopped
    // bike (the bird holds still once braked; fine for the finale's slow pull-back).
    const rt = rideTime(t);
    const loopT = ((t % LOOP) + LOOP) % LOOP;
    const rideLoopT = ((rt % LOOP) + LOOP) % LOOP;
    const bs = bike.update(rideLoopT);
    pelican.update(ride ? rideLoopT : loopT, bs);

    // Advance along the closed Lagoon Promenade loop at matched no-slip speed
    const dist = rt * worldSpeed;
    const u = promenadeCurve ? dist / curveLength : 0;
    placeAlongPromenade(u);
  }

  const _fwd = new THREE.Vector3();
  // Rider pose for film shots: ground position and unit forward (direction of travel).
  function getPose(outPos = new THREE.Vector3(), outForward = new THREE.Vector3()) {
    riderPivot.updateWorldMatrix(true, false);
    riderPivot.getWorldPosition(outPos);
    _fwd.set(1, 0, 0).transformDirection(riderPivot.matrixWorld);
    outForward.set(_fwd.x, 0, _fwd.z).normalize();
    return { position: outPos, forward: outForward };
  }

  // Where the rider comes to rest under the ride profile (deterministic; used to anchor the
  // finale camera so the bird rolls into frame and stops on its mark).
  function getRestPose(outPos = new THREE.Vector3(), outForward = new THREE.Vector3()) {
    if (!promenadeCurve || !ride || !(ride.stopAt >= 0)) return getPose(outPos, outForward);
    const restT = rideTime(ride.stopAt + 1e6);
    const u = ((((restT * worldSpeed) / curveLength) % 1) + 1) % 1;
    promenadeCurve.getPointAt(u, outPos);
    outPos.y = groundY;
    promenadeCurve.getTangentAt(u, outForward);
    outForward.y = 0;
    outForward.normalize();
    outerGroup.updateWorldMatrix(true, false);
    outPos.applyMatrix4(outerGroup.matrixWorld);
    outForward.transformDirection(outerGroup.matrixWorld);
    return { position: outPos, forward: outForward };
  }

  function getWorldPosition(target = new THREE.Vector3()) {
    riderPivot.getWorldPosition(_worldPos);
    return target.copy(_worldPos);
  }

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
    getWorldPosition,
    getPose,
    getRestPose,
    getPromenadeProgress: () => (promenadeCurve ? ((rideTime(currentT) * worldSpeed) / curveLength) % 1 : 0),
    update,
    dispose
  };
}
