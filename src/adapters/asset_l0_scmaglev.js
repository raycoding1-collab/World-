import * as THREE from 'three';
import {
  getHeroSlot,
  getSafeLightingState,
  computeGroundedBox,
  harmonizeMaterials,
  disposeObject3D
} from './utils.js';

export const HERO_ID = 'l0-scmaglev';

// Exact metric JR Central L0 Series (Improved 950-Series) specifications from High-speed-2-/src/specs.py
const END_CAR_LENGTH = 28.0;
const NOSE_LENGTH = 15.0;
const MID_CAR_LENGTH = 24.3;
const CAR_GAP = 0.04;
const CAR_WIDTH = 2.9;
const CAR_HEIGHT = 3.1;
const LEVITATION_GAP = 0.1;
const BODY_BOTTOM_Z = 0.42;
const CAR_TOP_Z = BODY_BOTTOM_Z + CAR_HEIGHT; // 3.52m
const BOGIE_LENGTH = 5.4;
const BOGIE_WIDTH = 2.68;
const LEAD_BOGIE_OFFSET = 6.4;
const WINDOW_WIDTH = 0.30;
const WINDOW_HEIGHT = 0.44;
const WINDOW_Z_CENTER = BODY_BOTTOM_Z + 1.56; // 1.98m
const END_CAR_WINDOWS = 6;
const MID_CAR_WINDOWS = 15;
const NUM_MID_CARS = 2; // Sleek 4-car consist = 104.72m native -> 41.96m scaled (exact match to 42.0m target!)

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Exact parametric port of `l0_nose_envelope(s)` from High-speed-2-/src/assets/train_l0.py.
 * s = distance in metres from the front nose tip (0..15m Aero-Long-Nose -> full cabin).
 */
function l0NoseEnvelope(s) {
  const hwFull = CAR_WIDTH * 0.5;
  const zbFull = BODY_BOTTOM_Z;
  const ztFull = CAR_TOP_Z;

  if (s >= NOSE_LENGTH) {
    return { hw: hwFull, zb: zbFull, zt: ztFull, roofPow: 2.2, lowerSq: 4.2 };
  }

  const u = Math.max(0, Math.min(1, s / NOSE_LENGTH));

  // Width profile: rounded bullnose tip transitioning to sleek widening cheeks
  let wFrac;
  if (u < 0.04) {
    wFrac = Math.sqrt(Math.max(1e-5, u / 0.04)) * 0.52;
  } else {
    const u2 = (u - 0.04) / 0.96;
    wFrac = 0.52 + 0.48 * (1 - Math.pow(1 - Math.min(1, u2 / 0.85), 2.15));
  }
  const hw = hwFull * wFrac;

  // Upswept aerodynamic nose splitter dropping to flat underbelly
  const zb = zbFull + 0.24 * Math.pow(1 - smoothstep(0, 0.22, u), 1.8);

  // Iconic L0-950 "duckbill" Aero-Long-Nose top profile
  const tipH = 0.78 * (u < 0.04 ? Math.sqrt(Math.max(1e-5, u / 0.04)) : 1.0);
  let zt;
  if (u < 0.04) {
    zt = zb + tipH * 0.82;
  } else {
    const foreRise = 0.5 * smoothstep(0.04, 0.45, u);
    const canopyRise = 1.92 * Math.pow(smoothstep(0.32, 0.88, u), 1.12);
    const crownBlend = 0.14 * smoothstep(0.75, 1.0, u);
    zt = zbFull + 0.64 + foreRise + canopyRise + crownBlend;
  }

  const roofPow = 1.85 + 0.45 * smoothstep(0.25, 0.9, u);
  const lowerSq = 2.4 + 2.0 * smoothstep(0.2, 0.85, u);
  return { hw, zb, zt, roofPow, lowerSq };
}

/**
 * Exact port of `sample_cross_section(s, nRing)` returning (yBlender, zBlender) pairs.
 */
function sampleCrossSection(s, nRing = 40) {
  const { hw, zb, zt, roofPow, lowerSq } = l0NoseEnvelope(s);
  const h = Math.max(0.08, zt - zb);
  const zm = zb + h * 0.46;
  const hu = zt - zm;
  const hl = zm - zb;

  const pts = [];
  for (let i = 0; i <= nRing; i++) {
    const theta = (2 * Math.PI * i) / nRing; // 0 = top (+Z), pi/2 = +Y (left), pi = bottom
    const cy = Math.sin(theta);
    const cz = Math.cos(theta);
    let y, z;
    if (cz >= 0) {
      const sy = Math.sign(cy) * Math.pow(Math.abs(cy), 2 / roofPow);
      const sz = Math.pow(cz, 2 / roofPow);
      y = hw * sy;
      z = zm + hu * sz;
    } else {
      const sy = Math.sign(cy) * Math.pow(Math.abs(cy), 2 / lowerSq);
      const sz = -Math.pow(-cz, 2 / lowerSq);
      y = hw * sy * (0.96 + 0.04 * (1 + sz));
      z = zm + hl * sz;
    }
    pts.push([y, z]);
  }
  return pts;
}

/**
 * Build lofted Three.js BufferGeometry (Y-up!) for an L0-950 end car or mid car.
 * Maps Blender (x = -s, y, z) -> Three.js (x = -s, y = z - LEVITATION_GAP, z = -y)
 * so front nose tip sits at x = 0 pointing +X, body extends along -X, and bogie bottom rests at y = 0.
 */
function buildLoftedCarShell(sStations, carLen, nRing = 40, constantSection = false) {
  const pos = [];
  const uv = [];
  const idx = [];
  const stride = nRing + 1;

  for (let r = 0; r < sStations.length; r++) {
    const s = sStations[r];
    const sProf = constantSection ? NOSE_LENGTH + 2.0 : s;
    const pts = sampleCrossSection(sProf, nRing);
    const u = s / carLen;
    for (let j = 0; j <= nRing; j++) {
      const [by, bz] = pts[j];
      // Three.js Y-up mapping: x = -s, y = bz - LEVITATION_GAP, z = -by
      pos.push(-s, bz - LEVITATION_GAP, -by);
      uv.push(u, j / nRing);
    }
  }

  // Quad strips between consecutive rings (outward CCW winding so normals face outward!)
  for (let r = 0; r < sStations.length - 1; r++) {
    const rowA = r * stride;
    const rowB = (r + 1) * stride;
    for (let j = 0; j < nRing; j++) {
      const a0 = rowA + j;
      const a1 = rowA + j + 1;
      const b0 = rowB + j;
      const b1 = rowB + j + 1;
      idx.push(a0, a1, b1, a0, b1, b0);
    }
  }

  // Front cap (rounded nose tip fan for end car, flat bulkhead for mid car)
  const env0 = l0NoseEnvelope(constantSection ? NOSE_LENGTH + 2.0 : sStations[0]);
  const tipX = constantSection ? 0.0 : 0.06;
  const tipY = 0.5 * (env0.zb + env0.zt) - (constantSection ? 0 : 0.04) - LEVITATION_GAP;
  const frontCenter = pos.length / 3;
  pos.push(tipX, tipY, 0);
  uv.push(0, 0.5);
  for (let j = 0; j < nRing; j++) {
    idx.push(frontCenter, j + 1, j);
  }

  // Rear bulkhead cap
  const lastRow = (sStations.length - 1) * stride;
  const rearCenter = pos.length / 3;
  const envEnd = l0NoseEnvelope(NOSE_LENGTH + 2.0);
  pos.push(-carLen, 0.5 * (envEnd.zb + envEnd.zt) - LEVITATION_GAP, 0);
  uv.push(1, 0.5);
  for (let j = 0; j < nRing; j++) {
    idx.push(rearCenter, lastRow + j, lastRow + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Synthesize crisp JR Central L0-950 procedural livery CanvasTexture (with Node fallback).
 * UV convention:
 *   u in [0, 1]: longitudinal s / carLen (0 = nose tip / car front, 1 = car rear)
 *   v in [0, 1]: 0/1 = roof crown, 0.25 = -Z side waist, 0.5 = bottom belly, 0.75 = +Z side waist
 */
function createL0LiveryTexture(kind, carLen) {
  const W = 2048;
  const H = 1024;

  if (typeof document === 'undefined') {
    const data = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 236;
      data[i + 1] = 239;
      data[i + 2] = 243;
      data[i + 3] = 255;
    }
    const t = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Pearlescent porcelain-white aerospace clearcoat base (#f0f3f7)
  ctx.fillStyle = '#f0f3f7';
  ctx.fillRect(0, 0, W, H);

  // Subtle lower aerodynamic shadow band & dark technical underbelly around v = 0.5
  const bellyGrad = ctx.createLinearGradient(0, H * 0.34, 0, H * 0.66);
  bellyGrad.addColorStop(0.0, 'rgba(155, 160, 168, 0.0)');
  bellyGrad.addColorStop(0.20, 'rgba(130, 138, 148, 0.22)');
  bellyGrad.addColorStop(0.35, 'rgba(66, 72, 82, 0.90)');
  bellyGrad.addColorStop(0.50, 'rgba(48, 54, 64, 0.95)');
  bellyGrad.addColorStop(0.65, 'rgba(66, 72, 82, 0.90)');
  bellyGrad.addColorStop(0.80, 'rgba(130, 138, 148, 0.22)');
  bellyGrad.addColorStop(1.0, 'rgba(155, 160, 168, 0.0)');
  ctx.fillStyle = bellyGrad;
  ctx.fillRect(0, H * 0.34, W, H * 0.32);

  const BLUE = '#123c8a';
  const DARK_VISOR = '#0c1119';
  const SEAM = 'rgba(138, 146, 158, 0.58)';

  const xOf = (s) => (s / carLen) * W;
  // Helper: draw symmetric shapes mirrored across roof centerline (v and 1 - v)
  const fillSymmetricBand = (sStart, sEnd, steps, dRoofCenterFn, halfWidthFn, color) => {
    ctx.fillStyle = color;
    for (const side of [0, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const s = sStart + (sEnd - sStart) * t;
        const dc = dRoofCenterFn(s, t);
        const hw = halfWidthFn(s, t);
        const v = side === 0 ? dc - hw : 1 - (dc - hw);
        const px = xOf(s);
        const py = v * H;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      for (let i = steps; i >= 0; i--) {
        const t = i / steps;
        const s = sStart + (sEnd - sStart) * t;
        const dc = dRoofCenterFn(s, t);
        const hw = halfWidthFn(s, t);
        const v = side === 0 ? dc + hw : 1 - (dc + hw);
        ctx.lineTo(xOf(s), v * H);
      }
      ctx.closePath();
      ctx.fill();
    }
  };

  if (kind === 'end') {
    // 1. Converging JR Central indigo-blue nose roof spearhead stripes (s = 2.6m .. 13.5m)
    fillSymmetricBand(
      2.6,
      13.4,
      48,
      (_s, t) => 0.025 * Math.pow(t, 0.72),
      (s, t) => 0.019 * Math.pow(t, 0.72) * (s > 12.2 ? Math.max(0, 1 - (s - 12.2) / 1.3) : 1),
      BLUE
    );
    fillSymmetricBand(
      3.0,
      13.2,
      48,
      (_s, t) => 0.060 * Math.pow(t, 0.72),
      (s, t) => 0.008 * Math.pow(t, 0.72) * (s > 12.2 ? Math.max(0, 1 - (s - 12.2) / 1.1) : 1),
      BLUE
    );
    fillSymmetricBand(
      3.6,
      12.8,
      40,
      (_s, t) => 0.080 * Math.pow(t, 0.72),
      (s, t) => 0.0045 * Math.pow(t, 0.72) * (s > 12.0 ? Math.max(0, 1 - (s - 12.0) / 0.9) : 1),
      BLUE
    );

    // 2. High-mounted dark glossy optical camera visor (s = 9.35m .. 11.45m, roof centerline v = 0 & 1)
    for (const cy of [0, H]) {
      ctx.fillStyle = '#1e2632';
      ctx.beginPath();
      ctx.ellipse(xOf(10.4), cy, xOf(1.12), H * 0.056, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = DARK_VISOR;
      ctx.beginPath();
      ctx.ellipse(xOf(10.4), cy, xOf(1.0), H * 0.048, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Sweeping indigo cheek-wave stripe arching gracefully over the L0 emblem
    fillSymmetricBand(
      6.4,
      18.8,
      64,
      (_s, t) => 0.295 - 0.125 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, t * 1.15))), 1.2),
      (_s, t) => 0.0155 * Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.65),
      BLUE
    );

    // 4. Double horizontal cobalt cabin stripes tapering smoothly from s = 14.5m -> rear
    fillSymmetricBand(
      14.5,
      carLen,
      40,
      () => 0.136,
      (s) => 0.010 * (0.25 + 0.75 * Math.min(1, (s - 14.5) / 3.5)),
      BLUE
    );
    fillSymmetricBand(
      14.5,
      carLen,
      40,
      () => 0.158,
      (s) => 0.0048 * (0.20 + 0.80 * Math.min(1, (s - 14.5) / 3.5)),
      BLUE
    );

    // 5. Stylized gold-and-indigo "L0" emblem on both flanks (s = 13.3m)
    const ex = xOf(13.3);
    for (let si = 0; si < 2; si++) {
      const ey = si === 0 ? H * 0.245 : H * 0.755;
      ctx.save();
      ctx.translate(ex, ey);
      // Canvas flipY=true maps si=0 (v=0.25) to +Z flank (u goes right->left) and si=1 (v=0.75) to -Z flank (u goes left->right, y inverted)
      if (si === 0) ctx.scale(-1, 1);
      else ctx.scale(1, -1);
      ctx.strokeStyle = '#c5a44e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 20, 0, 0.3, Math.PI * 1.82);
      ctx.stroke();

      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-16, -11);
      ctx.lineTo(-16, 11);
      ctx.lineTo(-2, 11);
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(12, 0, 9, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Nose access hatch seam (s = 1.55m)
    ctx.strokeStyle = SEAM;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xOf(1.55), H * 0.18);
    ctx.lineTo(xOf(1.55), H * 0.42);
    ctx.moveTo(xOf(1.55), H * 0.58);
    ctx.lineTo(xOf(1.55), H * 0.82);
    ctx.stroke();
  } else {
    // Intermediate car: continuous double horizontal indigo-blue stripes above windows
    fillSymmetricBand(0, carLen, 8, () => 0.136, () => 0.010, BLUE);
    fillSymmetricBand(0, carLen, 8, () => 0.158, () => 0.0048, BLUE);
  }

  // Longitudinal aerospace panel seams & flush passenger door outlines
  ctx.strokeStyle = SEAM;
  ctx.lineWidth = 2;
  const seamStartX = kind === 'end' ? xOf(12.0) : 0;
  for (const dv of [0.095, 0.345]) {
    for (const v of [dv, 1 - dv]) {
      ctx.beginPath();
      ctx.moveTo(seamStartX, v * H);
      ctx.lineTo(W, v * H);
      ctx.stroke();
    }
  }

  // Flush plug passenger door outline near rear vestibule
  const doorX = carLen - 2.15;
  const dx0 = xOf(doorX - 0.44);
  const dw = xOf(0.88);
  for (const [v0, v1] of [
    [0.165, 0.345],
    [0.655, 0.835]
  ]) {
    ctx.strokeRect(dx0, v0 * H, dw, (v1 - v0) * H);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Build one complete 4-car articulated JR Central L0 Series SCMaglev consist.
 * Local coordinates (unscaled native metric):
 *   +X = forward travel direction (Lead Nose tip at +halfLen, Tail Nose tip at -halfLen)
 *    Y = 0 at bogie skirt bottom (LEVITATION_GAP datum)
 *    Z = lateral width (-1.45m .. +1.45m)
 */
function buildL0Consist(sharedResources, name) {
  const {
    endShellGeo,
    midShellGeo,
    bogieGeo,
    gangwayGeo,
    mats
  } = sharedResources;

  const consist = new THREE.Group();
  consist.name = name;

  const totalLen = 2 * END_CAR_LENGTH + NUM_MID_CARS * MID_CAR_LENGTH + (NUM_MID_CARS + 1) * CAR_GAP;
  const halfLen = totalLen * 0.5;

  // Inner shift group so consist is centered at x = 0 (nose tip at +halfLen, tail tip at -halfLen)
  const trainRoot = new THREE.Group();
  trainRoot.position.x = halfLen;
  consist.add(trainRoot);

  // Helper to attach flush rounded-rectangle cabin porthole windows on both sides of a car
  function addCarWindows(parent, winSPositions) {
    const hw = CAR_WIDTH * 0.5;
    const wy = WINDOW_Z_CENTER - LEVITATION_GAP;
    const bezelGeo = new THREE.BoxGeometry(WINDOW_WIDTH + 0.055, WINDOW_HEIGHT + 0.055, 0.036);
    const paneGeo = new THREE.BoxGeometry(WINDOW_WIDTH, WINDOW_HEIGHT, 0.044);
    const bezelInst = new THREE.InstancedMesh(bezelGeo, mats.gasket, winSPositions.length * 2);
    const paneInst = new THREE.InstancedMesh(paneGeo, mats.windowGlass, winSPositions.length * 2);
    const m4 = new THREE.Matrix4();
    let idx = 0;
    for (const s of winSPositions) {
      for (const side of [-1, 1]) {
        m4.makeTranslation(-s, wy, side * (hw - 0.008));
        bezelInst.setMatrixAt(idx, m4);
        m4.makeTranslation(-s, wy, side * (hw - 0.004));
        paneInst.setMatrixAt(idx, m4);
        idx++;
      }
    }
    bezelInst.instanceMatrix.needsUpdate = true;
    paneInst.instanceMatrix.needsUpdate = true;
    parent.add(bezelInst, paneInst);
  }

  function addNoseLamps(parent, lampMat) {
    const envVisor = l0NoseEnvelope(9.55);
    const envTip = l0NoseEnvelope(0.65);
    const grp = new THREE.Group();
    const barGeo = new THREE.BoxGeometry(0.18, 0.075, 0.24);
    const tipGeo = new THREE.BoxGeometry(0.14, 0.055, 0.17);
    for (const sz of [-0.26, 0.26]) {
      const m = new THREE.Mesh(barGeo, lampMat);
      m.position.set(-9.55, envVisor.zt - 0.13 - LEVITATION_GAP, sz);
      grp.add(m);
    }
    for (const sz of [-0.34, 0.34]) {
      const m = new THREE.Mesh(tipGeo, lampMat);
      m.position.set(-0.65, envTip.zb + 0.22 - LEVITATION_GAP, sz);
      grp.add(m);
    }
    parent.add(grp);
  }

  function addBogie(xPos) {
    const bg = new THREE.Group();
    bg.position.set(xPos, 0, 0);
    const mesh = new THREE.Mesh(bogieGeo, mats.bogie);
    bg.add(mesh);
    // Subtle cyan-white superconducting coil under-reflection strips along both SCM cryostat sides
    const coilGeo = new THREE.BoxGeometry(BOGIE_LENGTH * 0.78, 0.06, 0.06);
    for (const sz of [-1, 1]) {
      const glow = new THREE.Mesh(coilGeo, mats.scmGlow);
      glow.position.set(0, 0.12, sz * (BOGIE_WIDTH * 0.5 - 0.02));
      glow.userData.noShadowCast = true;
      bg.add(glow);
    }
    trainRoot.add(bg);
  }

  const endWins = Array.from({ length: END_CAR_WINDOWS }, (_, i) => 16.5 + i * 1.15);
  const midWins = Array.from({ length: MID_CAR_WINDOWS }, (_, i) => 2.8 + i * 1.18);

  // 1. Lead End Car (Car 1, nose tip at x = 0 pointing +X)
  const leadCar = new THREE.Group();
  leadCar.name = `${name}_Car01_Lead`;
  leadCar.add(new THREE.Mesh(endShellGeo, mats.endBody));
  addCarWindows(leadCar, endWins);
  addNoseLamps(leadCar, mats.headlight);
  trainRoot.add(leadCar);
  addBogie(-LEAD_BOGIE_OFFSET);

  // 2. Two Intermediate Cars (Cars 2 & 3) + articulated Jacobs bogies & flush gangway rings
  let curX = -END_CAR_LENGTH;
  for (let i = 0; i < NUM_MID_CARS; i++) {
    addBogie(curX);
    const gw = new THREE.Mesh(gangwayGeo, mats.gangway);
    gw.position.x = curX;
    trainRoot.add(gw);

    curX -= CAR_GAP;
    const midCar = new THREE.Group();
    midCar.name = `${name}_Car0${i + 2}_Mid`;
    midCar.position.x = curX;
    midCar.add(new THREE.Mesh(midShellGeo, mats.midBody));
    addCarWindows(midCar, midWins);
    trainRoot.add(midCar);

    curX -= MID_CAR_LENGTH;
  }

  // Final inter-car Jacobs bogie & gangway before Tail End Car
  addBogie(curX);
  const gwLast = new THREE.Mesh(gangwayGeo, mats.gangway);
  gwLast.position.x = curX;
  trainRoot.add(gwLast);

  // 3. Rear End Car (Car 4, mirrored 180 deg around Y so tail nose points -X with ruby tail lamps!)
  curX -= CAR_GAP;
  const tailTipX = curX - END_CAR_LENGTH;
  const rearCar = new THREE.Group();
  rearCar.name = `${name}_Car04_Rear`;
  rearCar.position.x = tailTipX;
  rearCar.rotation.y = Math.PI;
  rearCar.add(new THREE.Mesh(endShellGeo, mats.endBody));
  addCarWindows(rearCar, endWins);
  addNoseLamps(rearCar, mats.taillight);
  trainRoot.add(rearCar);
  addBogie(tailTipX + LEAD_BOGIE_OFFSET);

  return consist;
}

/**
 * Build Jacobs SCM bogie BufferGeometry with cryostat pods & retracted wheel doors
 * resting cleanly at local y = 0 (representing LEVITATION_GAP above guideway floor).
 */
function buildJacobsBogieGeometry() {
  const parts = [];
  const addBox = (cx, cy, cz, sx, sy, sz) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.translate(cx, cy, cz);
    parts.push(g);
  };

  // Main structural spine
  addBox(0, 0.46, 0, BOGIE_LENGTH * 0.92, 0.46, BOGIE_WIDTH * 0.68);
  // Left & right Superconducting Magnet (SCM) cryostat pods + aerodynamic tapered end caps
  for (const side of [-1, 1]) {
    const zPod = side * (BOGIE_WIDTH * 0.5 - 0.16);
    addBox(0, 0.36, zPod, BOGIE_LENGTH * 0.88, 0.54, 0.30);
    for (const ex of [-1, 1]) {
      addBox(ex * (BOGIE_LENGTH * 0.46), 0.36, zPod, 0.32, 0.42, 0.24);
    }
  }
  // Retracted rubber wheel bay doors flush at y = 0.04 (bottom = 0.00!)
  for (const wx of [-1.45, 1.45]) {
    addBox(wx, 0.04, 0, 0.95, 0.08, 1.38);
  }

  // Merge simple non-indexed/indexed boxes cleanly
  const pos = [];
  const nrm = [];
  const idx = [];
  let offset = 0;
  for (const g of parts) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const gi = g.index;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (let i = 0; i < gi.count; i++) {
      idx.push(gi.getX(i) + offset);
    }
    offset += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  merged.setIndex(idx);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Build flush inter-car gangway diaphragm ring filling the 4cm articulation seam.
 */
function buildGangwayRingGeometry(nRing = 36) {
  const pts = sampleCrossSection(NOSE_LENGTH + 2.0, nRing);
  const pos = [];
  const idx = [];
  const stride = nRing + 1;

  for (const x of [0.06, -0.06]) {
    for (let j = 0; j <= nRing; j++) {
      const [by, bz] = pts[j];
      pos.push(x, bz - LEVITATION_GAP, -by * 0.988);
    }
  }
  for (let j = 0; j < nRing; j++) {
    const a0 = j, a1 = j + 1;
    const b0 = stride + j, b1 = stride + j + 1;
    idx.push(a0, a1, b1, a0, b1, b0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

export async function init(sharedContext = {}) {
  const slot = getHeroSlot(sharedContext, HERO_ID);
  const viaduct = slot.viaductSpec || sharedContext?.layout?.viaductSpec || {
    origin: [72.0, 8.88, -44.0],
    yaw: -0.48,
    southTrackOffsetZ: 9.3443,
    northTrackOffsetZ: -9.8893,
    minS: -135.0,
    maxS: 115.0,
    showcaseS: -72.0,
    trackY: 8.88
  };

  const scaleApplied = slot.targetScale ?? 0.4007;

  // Build dense parametric loft stations along the 15m Aero-Long-Nose + cabin
  const linspace = (a, b, n, endpoint = true) => {
    const out = [];
    const denom = endpoint ? Math.max(1, n - 1) : Math.max(1, n);
    for (let i = 0; i < n; i++) out.push(a + ((b - a) * i) / denom);
    return out;
  };
  const endStations = [
    ...linspace(0.0, 1.2, 12, false),
    ...linspace(1.2, 15.0, 40, false),
    ...linspace(15.0, END_CAR_LENGTH, 10, true)
  ];
  const midStations = linspace(0.0, MID_CAR_LENGTH, 10, true);

  const endShellGeo = buildLoftedCarShell(endStations, END_CAR_LENGTH, 40, false);
  const midShellGeo = buildLoftedCarShell(midStations, MID_CAR_LENGTH, 40, true);
  const bogieGeo = buildJacobsBogieGeometry();
  const gangwayGeo = buildGangwayRingGeometry(36);

  const endTex = createL0LiveryTexture('end', END_CAR_LENGTH);
  const midTex = createL0LiveryTexture('mid', MID_CAR_LENGTH);

  const mats = {
    endBody: new THREE.MeshPhysicalMaterial({
      color: 0xf4f7fb,
      map: endTex,
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: 0.94,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.25
    }),
    midBody: new THREE.MeshPhysicalMaterial({
      color: 0xf4f7fb,
      map: midTex,
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: 0.94,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.25
    }),
    windowGlass: new THREE.MeshPhysicalMaterial({
      color: 0x0b1622,
      roughness: 0.06,
      metalness: 0.18,
      clearcoat: 1.0,
      envMapIntensity: 1.2,
      emissive: new THREE.Color(0xffd79e),
      emissiveIntensity: 0.55
    }),
    gasket: new THREE.MeshStandardMaterial({
      color: 0x202630,
      roughness: 0.54,
      metalness: 0.18,
      envMapIntensity: 0.9
    }),
    bogie: new THREE.MeshStandardMaterial({
      color: 0x2c323c,
      roughness: 0.42,
      metalness: 0.62,
      envMapIntensity: 0.95
    }),
    gangway: new THREE.MeshStandardMaterial({
      color: 0x353b45,
      roughness: 0.52,
      metalness: 0.24,
      envMapIntensity: 0.95
    }),
    scmGlow: new THREE.MeshStandardMaterial({
      color: 0x4ca8d8,
      emissive: new THREE.Color(0x64d6ff),
      emissiveIntensity: 0.95,
      roughness: 0.25,
      metalness: 0.3
    }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xfff8eb,
      emissive: new THREE.Color(0xfff5e0),
      emissiveIntensity: 1.8,
      roughness: 0.08
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0xf2140d,
      emissive: new THREE.Color(0xff2218),
      emissiveIntensity: 1.8,
      roughness: 0.08
    })
  };

  const sharedResources = { endShellGeo, midShellGeo, bogieGeo, gangwayGeo, mats };

  // Root outer group aligned EXACTLY with the Continuum Lagoon viaduct coordinate frame!
  const outerGroup = new THREE.Group();
  outerGroup.name = `Hero_${slot.id}`;
  outerGroup.position.set(viaduct.origin[0], viaduct.trackY ?? viaduct.origin[1], viaduct.origin[2]);
  outerGroup.rotation.y = viaduct.yaw;

  // Consist A (Primary Hero Showcase Consist) on South Lagoon Track (z = +9.3443), EASTBOUND (+X) into Emerald Valley Station!
  const consistA = buildL0Consist(sharedResources, 'L0_SCMaglev_SouthExpress');
  consistA.scale.setScalar(scaleApplied);
  consistA.rotation.y = 0; // Lead Aero-Long-Nose faces eastbound (+X) gliding straight into Emerald Valley Station!
  consistA.position.set(viaduct.showcaseS, 0, viaduct.southTrackOffsetZ);
  outerGroup.add(consistA);

  // Consist B (Opposing Express Consist) on North Track (z = -9.8893), WESTBOUND (-X) across open lagoon bridge!
  const consistB = buildL0Consist(sharedResources, 'L0_SCMaglev_NorthExpress');
  consistB.scale.setScalar(scaleApplied);
  consistB.rotation.y = Math.PI; // Lead Aero-Long-Nose faces westbound (-X) emerging from station across lagoon!
  consistB.position.set(viaduct.showcaseS, 0, viaduct.northTrackOffsetZ);
  consistB.userData.excludeFromBounds = true; // Keep primary bounds tightly focused on Hero Consist A
  outerGroup.add(consistB);

  harmonizeMaterials(outerGroup, sharedContext, {
    maxEmissive: 1.9,
    castShadow: true,
    receiveShadow: true
  });

  // Preserve crisp porcelain clearcoat envMapIntensity & keep all maglev meshes on Layer 0 for mirror-lagoon reflections
  mats.endBody.envMapIntensity = 1.25;
  mats.midBody.envMapIntensity = 1.25;
  outerGroup.traverse((obj) => {
    if (obj.isMesh || obj.isInstancedMesh) {
      obj.layers.set(0);
    }
  });

  // Compute exact world bounding box of Hero Consist A at its showcase lagoon-bridge pose (s = -72.0)
  outerGroup.updateMatrixWorld(true);
  const bounds = computeGroundedBox(consistA);

  // Deterministic 90.0s Cinema Master viaduct-to-station crossing parameters:
  // - Hero South-Track Consist A glides EASTBOUND (+X) with PERIOD_A = 30.0s:
  //     t = 34.5s -> sA = -72.0 (iconic open-lagoon arch bridge showcase)
  //     t = 37.7s -> sA = -46.1 (entering Emerald Valley Station west canopy edge!)
  //     t = 39.0s -> sA = -35.1 (gliding smoothly under the parametric glass gridshell!)
  //     t = 43.3s -> sA =  +0.0 (centered majestically inside Emerald Valley Station!)
  // - Opposing North-Track Consist B glides WESTBOUND (-X) with PERIOD_B = 37.0s:
  //     t = 0.0s  -> sB = -72.0 (establishing wide shot hero bridge crossing!)
  //     t = 37.0s -> sB = -72.0 (dramatic opposing cross during Act (c) viaduct parallax pass!)
  const S_WEST_END = -136.0;  // Deep inside West Basalt Cliff Tunnel
  const S_EAST_START = 110.0; // Deep inside East Basalt Mountain Tunnel
  const SPAN = S_EAST_START - S_WEST_END; // 246.0m
  const SHOWCASE_S = viaduct.showcaseS ?? -72.0;

  const PERIOD_A = 30.0;
  const SHOWCASE_T_A = 34.5;
  const U_AT_SHOWCASE_A = (SHOWCASE_S - S_WEST_END) / SPAN; // eastbound fraction at s = -72.0

  const PERIOD_B = 37.0;
  const U_AT_SHOWCASE_B = (S_EAST_START - SHOWCASE_S) / SPAN; // westbound fraction at s = -72.0

  const _worldPos = new THREE.Vector3();
  let showcaseOverrideS = null;

  // Scheduled station stop for consist A (world_layout.json -> viaductSpec.stationStop).
  // Arrival capped at t = 44.0s so the continuous Act 3 sweep (30s..46s) captures the L0 Maglev
  // gliding across the open lagoon viaduct (32s..38s), smoothly decelerating into Emerald Valley
  // Station (38s..44s), and dwelling poised at the platform (44s..54s).
  const stationStop = viaduct.stationStop || sharedContext?.layout?.viaductSpec?.stationStop || null;
  const CRUISE = SPAN / PERIOD_A; // m/s along the guideway
  function scheduledS(t) {
    const arriveAt = Math.min(stationStop.arriveAt ?? 44.0, 44.0);
    const departAt = stationStop.departAt ?? 54.0;
    const tau = Math.max(0.5, stationStop.brakeSeconds ?? 6.0);
    const stopS = stationStop.stopS ?? 0.0;
    const brakeDist = (CRUISE * tau) / 2;
    if (t < arriveAt - tau) return stopS - brakeDist - CRUISE * (arriveAt - tau - t);
    if (t < arriveAt) { const r = arriveAt - t; return stopS - (CRUISE * r * r) / (2 * tau); }
    if (t <= departAt) return stopS;
    const d = t - departAt;
    if (d < tau) return stopS + (CRUISE * d * d) / (2 * tau);
    return stopS + brakeDist + CRUISE * (d - tau);
  }

  function setShowcasePose(s = SHOWCASE_S) {
    showcaseOverrideS = s;
    consistA.visible = true;
    consistA.position.set(s, 0, viaduct.southTrackOffsetZ);
    outerGroup.updateMatrixWorld(true);
  }

  // 100% deterministic pure function of t (bit-identical for arbitrary jumps & 4-subframe motion blur)
  function update(t, _dt = 0.016, proximity = 0.0) {
    const ls = getSafeLightingState(sharedContext);
    const tw = THREE.MathUtils.clamp(ls.twilightFactor ?? 0.12, 0, 1);

    // Subtle magnetic levitation harmonic hover (~3mm world micro-float)
    const levA = Math.sin(t * 4.2) * 0.004;
    const levB = Math.sin(t * 4.2 + 2.1) * 0.004;

    if (showcaseOverrideS !== null) {
      consistA.position.set(showcaseOverrideS, levA, viaduct.southTrackOffsetZ);
      consistA.visible = true;
    } else {
      // Consist A (South Track, eastbound). With a station stop it runs one scheduled service:
      // out of the west tunnel, across the lagoon, braking into the platform, dwelling, then
      // accelerating away into the east tunnel. Without one it loops at constant speed.
      const sA = stationStop ? scheduledS(t) : S_WEST_END + (((((t - SHOWCASE_T_A) / PERIOD_A) + U_AT_SHOWCASE_A) % 1 + 1) % 1) * SPAN;
      consistA.position.set(sA, levA, viaduct.southTrackOffsetZ);
      consistA.visible = sA >= viaduct.minS - 16 && sA <= viaduct.maxS + 16;
    }

    // Consist B (North Track, westbound: S_EAST_START -> S_WEST_END, crossing s = -72.0 at t = 0s & t = 37s!)
    const uB = (((t / PERIOD_B) + U_AT_SHOWCASE_B) % 1 + 1) % 1;
    const sB = S_EAST_START - uB * SPAN;
    consistB.position.set(sB, levB, viaduct.northTrackOffsetZ);
    consistB.visible = sB >= viaduct.minS - 16 && sB <= viaduct.maxS + 16;

    // Warm interior porthole glow + crisp LED headlamps/taillamps + faint superconducting coil sheen
    const duskGain = THREE.MathUtils.lerp(0.65, 1.15, tw) * (1.0 + 0.14 * proximity);
    mats.windowGlass.emissiveIntensity = Math.min(0.62 * duskGain, 1.25);
    mats.headlight.emissiveIntensity = Math.min(1.65 + 0.2 * proximity, 1.85);
    mats.taillight.emissiveIntensity = Math.min(1.65 + 0.2 * proximity, 1.85);
    mats.scmGlow.emissiveIntensity = 0.72 + 0.25 * Math.sin(t * 6.0) * 0.5 + 0.2 * proximity;
  }

  function getWorldPosition(target = new THREE.Vector3()) {
    outerGroup.updateMatrixWorld(true);
    consistA.getWorldPosition(_worldPos);
    return target.copy(_worldPos);
  }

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
    getWorldPosition,
    setShowcasePose,
    update,
    dispose
  };
}
