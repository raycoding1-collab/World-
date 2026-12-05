import * as THREE from 'three';

// Tōrō nagashi: paper lanterns set afloat on the lagoon for the film's blue-hour finale.
//
// Lanterns are launched one after another from the bridge crown (near where the pelican
// brakes to a stop) and drift slowly north across the mirror lagoon toward the Parliament,
// bobbing gently. Each lantern's position is a pure function of time, so renders are
// deterministic for any frame. Paths that would cross land are discarded at build time.
// They live on layer 0, so the planar reflection doubles every flame in the water.

function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function createFloatingLanterns({
  count = 72,
  waterY = 0.0,
  getGroundHeight = () => -10,
  launchStart = 71.0,
  launchSpread = 12.0,
  origin = new THREE.Vector2(4.0, 4.5),
  originSpread = 14.0,
  driftSpeed = [0.55, 1.05],
  heading = [-0.62, -1.0] // mostly north (-z), leaning west toward the Parliament
} = {}) {
  const group = new THREE.Group();
  group.name = 'ToroNagashiLanterns';

  // Paper body (glowing) and wooden float base as two instanced meshes sharing transforms.
  const paperGeo = new THREE.BoxGeometry(0.46, 0.5, 0.46);
  paperGeo.translate(0, 0.33, 0);
  const capGeo = new THREE.BoxGeometry(0.4, 0.03, 0.4);
  capGeo.translate(0, 0.595, 0);
  const baseGeo = new THREE.BoxGeometry(0.62, 0.09, 0.62);
  baseGeo.translate(0, 0.045, 0);
  const woodGeo = mergeBoxes([capGeo, baseGeo]);

  // Handcrafted rice-paper candle-core texture: warm molten-amber flame heart fading softly near wood rims
  let paperMap = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 0, 64);
    bg.addColorStop(0.0, '#784624');
    bg.addColorStop(0.16, '#c87532');
    bg.addColorStop(0.54, '#ffd996');
    bg.addColorStop(0.84, '#d97a2c');
    bg.addColorStop(1.0, '#6e3d1e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 64, 64);
    // Warm radial candle heart in lower-center of each lantern face
    const rg = ctx.createRadialGradient(32, 38, 3, 32, 36, 28);
    rg.addColorStop(0.0, 'rgba(255, 246, 212, 0.92)');
    rg.addColorStop(0.45, 'rgba(255, 178, 86, 0.45)');
    rg.addColorStop(1.0, 'rgba(120, 58, 22, 0.0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 64, 64);
    // Subtle dark cedar corner ribs along left/right edges
    ctx.fillStyle = 'rgba(54, 34, 20, 0.72)';
    ctx.fillRect(0, 0, 3, 64);
    ctx.fillRect(61, 0, 3, 64);
    paperMap = new THREE.CanvasTexture(c);
    paperMap.colorSpace = THREE.SRGBColorSpace;
  }

  const paperMat = new THREE.MeshStandardMaterial({
    name: 'ToroPaperMat',
    color: '#ffe0b2',
    map: paperMap,
    emissive: new THREE.Color('#ff8426'),
    emissiveMap: paperMap,
    emissiveIntensity: 0.0,
    roughness: 0.88,
    metalness: 0.0
  });
  const woodMat = new THREE.MeshStandardMaterial({ name: 'ToroWoodMat', color: '#3a2a1e', roughness: 0.8 });

  const dir = new THREE.Vector2(heading[0], heading[1]).normalize();
  const lanterns = [];
  for (let i = 0; i < count * 3 && lanterns.length < count; i++) {
    const a = hash(i * 3.1) * Math.PI * 2;
    const r = Math.sqrt(hash(i * 7.7)) * originSpread;
    const sx = origin.x + Math.cos(a) * r;
    const sz = origin.y + Math.sin(a) * r * 0.45;
    const speed = THREE.MathUtils.lerp(driftSpeed[0], driftSpeed[1], hash(i * 1.9));
    const spreadAngle = (hash(i * 5.3) - 0.5) * 0.7;
    const d = dir.clone().rotateAround(new THREE.Vector2(), spreadAngle);
    const t0 = launchStart + hash(i * 2.7) * launchSpread;
    const travel = speed * 40.0; // farthest it can drift within the film
    // Reject paths that touch land anywhere along their course.
    let wet = true;
    for (let k = 0; k <= 8 && wet; k++) {
      const px = sx + d.x * travel * (k / 8);
      const pz = sz + d.y * travel * (k / 8);
      if (getGroundHeight(px, pz) > waterY - 0.25) wet = false;
    }
    if (!wet) continue;
    lanterns.push({ sx, sz, dx: d.x, dz: d.y, speed, t0, phase: hash(i * 9.1) * 6.28, yaw: hash(i * 4.4) * 6.28, scale: 0.62 + 0.22 * hash(i * 8.8) });
  }

  const n = lanterns.length;
  const paper = new THREE.InstancedMesh(paperGeo, paperMat, n);
  const wood = new THREE.InstancedMesh(woodGeo, woodMat, n);
  paper.name = 'ToroNagashiPaper';
  wood.name = 'ToroNagashiWood';
  for (const m of [paper, wood]) {
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.layers.set(0);
    group.add(m);
  }

  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler();
  const P = new THREE.Vector3();
  const S = new THREE.Vector3();
  const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

  function update(t, twilight = 1.0) {
    let anyVisible = false;
    for (let i = 0; i < n; i++) {
      const L = lanterns[i];
      const age = t - L.t0;
      if (age < 0) {
        paper.setMatrixAt(i, HIDDEN);
        wood.setMatrixAt(i, HIDDEN);
        continue;
      }
      anyVisible = true;
      // Ease out of the launch, then drift at a steady pace.
      const dist = L.speed * (age - 1.2 * (1 - Math.exp(-age / 1.2)));
      P.set(L.sx + L.dx * dist, waterY + 0.02 + Math.sin(t * 1.7 + L.phase) * 0.035, L.sz + L.dz * dist);
      E.set(Math.sin(t * 1.3 + L.phase) * 0.05, L.yaw + age * 0.05, Math.cos(t * 1.1 + L.phase) * 0.05);
      Q.setFromEuler(E);
      // Lanterns rise gently out of the water as they are set down.
      const appear = Math.min(1, age / 0.8);
      S.setScalar(L.scale * appear);
      M.compose(P, Q, S);
      paper.setMatrixAt(i, M);
      wood.setMatrixAt(i, M);
    }
    paper.instanceMatrix.needsUpdate = true;
    wood.instanceMatrix.needsUpdate = true;
    group.visible = anyVisible;
    // Glow strengthens as the light fades (above the bloom threshold at blue hour).
    // Deep orange emissive at moderate strength reads as candle-lit paper (stronger values
    // tone-map to white and the lanterns look like sugar cubes).
    paperMat.emissiveIntensity = THREE.MathUtils.lerp(0.35, 1.25, THREE.MathUtils.clamp(twilight, 0, 1));
  }

  update(0, 0);

  function dispose() {
    paperGeo.dispose();
    capGeo.dispose();
    baseGeo.dispose();
    woodGeo.dispose();
    if (paperMap) paperMap.dispose();
    paperMat.dispose();
    woodMat.dispose();
  }

  return { group, update, dispose, count: n };
}

function mergeBoxes(geos) {
  const pos = [];
  const nrm = [];
  const idx = [];
  let base = 0;
  for (const g of geos) {
    const p = g.attributes.position.array;
    const q = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { pos.push(p[i]); nrm.push(q[i]); }
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base);
    base += p.length / 3;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setIndex(idx);
  return out;
}
