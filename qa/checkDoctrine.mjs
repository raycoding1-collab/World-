// Scale-doctrine checks for The Continuum Lagoon (see world_layout.json -> scaleDoctrine).
//
//  1. The L0 consist fits inside Emerald Valley station (shared scale group).
//  2. The bicycle and the bullet train never share a close-up: sampled across the whole
//     tour, if either one fills `closeUpFraction` of the frame height, the other must stay
//     under `otherReadableFraction` (or be off-screen).
//
// No pixels are rendered: the director poses the camera for each sample time and the
// heroes' world bounding boxes are projected through it, so a full tour scan takes seconds.
//
// Usage: node qa/checkDoctrine.mjs [--url http://127.0.0.1:5173] [--step 0.25] [--json out.json]
//        [--cut reels --size 540x960 --duration 44]  (9:16 Reels cut: own shots, portrait frame)
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const args = { url: 'http://127.0.0.1:5173', step: 0.25, json: null, cut: null, size: '1280x536', duration: null };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--url') args.url = process.argv[++i];
  else if (a === '--step') args.step = Number(process.argv[++i]);
  else if (a === '--json') args.json = process.argv[++i];
  else if (a === '--cut') args.cut = process.argv[++i];
  else if (a === '--size') args.size = process.argv[++i];
  else if (a === '--duration') args.duration = Number(process.argv[++i]);
}

const chromePath = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

let failed = false;
try {
  const [vw, vh] = args.size.split('x').map(Number);
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  const cutParam = args.cut ? `&cut=${encodeURIComponent(args.cut)}` : '';
  await page.goto(`${args.url}/?qa=1&quality=medium${cutParam}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__WORLD_READY__ || window.__WORLD_ERROR__, null, { timeout: 900000 });
  const worldError = await page.evaluate(() => window.__WORLD_ERROR__);
  if (worldError) throw new Error(`World failed to boot: ${worldError}`);

  const report = await page.evaluate(({ step, duration }) => {
    const { THREE, camera, assets, world, scene } = window.__WORLD_APP__;
    const dir = window.__WORLD_DIRECTOR__;
    const doctrine = world.layout.scaleDoctrine || {};
    const closeUp = doctrine.closeUpFraction ?? 0.15;
    const readable = doctrine.otherReadableFraction ?? 0.04;

    const byId = Object.fromEntries(assets.map((a) => [a.id, a]));
    const pelican = byId['pelican-cruiser'].group;
    const trains = [];
    byId['l0-scmaglev'].group.traverse((o) => { if (/^L0_SCMaglev_[A-Za-z]+Express$/.test(o.name)) trains.push(o); });

    // --- 1. Consist fits the station -------------------------------------------------
    const spec = world.layout.viaductSpec;
    const stationLen = spec.stationEastEdgeS - spec.stationWestEdgeS;
    scene.updateMatrixWorld(true);
    const trainBox = new THREE.Box3().setFromObject(trains[0]);
    const trainSize = trainBox.getSize(new THREE.Vector3());
    const trainLen = Math.max(trainSize.x, trainSize.z);
    const fits = trainLen <= stationLen;

    // --- 2. Close-up exclusivity across the tour -------------------------------------
    // Robust size-on-screen: an object's true height divided by the frame height at its depth.
    // (Projecting box corners breaks when an object sits beside the camera, because points
    // near the camera plane project to huge coordinates.) Long things are split into chunks.
    const box = new THREE.Box3();
    const ctr = new THREE.Vector3();
    const size = new THREE.Vector3();
    function screenHeight(obj) {
      if (!obj.visible) return 0;
      box.setFromObject(obj);
      if (box.isEmpty()) return 0;
      box.getCenter(ctr);
      box.getSize(size);
      const radius = size.length() / 2;
      ctr.applyMatrix4(camera.matrixWorldInverse);
      const depth = -ctr.z;
      if (depth < -radius) return 0; // fully behind the camera
      if (ctr.length() < radius) return 1; // camera inside the object's bounds
      const d = Math.max(depth, camera.near);
      const halfH = d * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const halfW = halfH * camera.aspect;
      // Off-screen if the bounding sphere lies entirely outside the view frustum's sides.
      if (Math.abs(ctr.x) - radius > halfW || Math.abs(ctr.y) - radius > halfH) return 0;
      return Math.min(1, size.y / (2 * halfH));
    }
    const chunks = (group) => {
      const cars = [];
      group.traverse((o) => { if (o !== group && /_Car\d+/.test(o.name) && !/_Car\d+/.test(o.parent?.name || '')) cars.push(o); });
      return cars.length ? cars : [group];
    };
    const trainChunks = trains.flatMap(chunks);

    const violations = [];
    let maxBoth = { t: 0, pel: 0, train: 0 };
    const T = duration || dir.TOUR_DURATION;
    for (let t = 0; t <= T + 1e-6; t += step) {
      dir.setTime(t);
      // setTime moves heroes without refreshing world matrices (the renderer normally does).
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      const pel = screenHeight(pelican);
      const train = Math.max(...trainChunks.map(screenHeight));
      if (Math.min(pel, train) > Math.min(maxBoth.pel, maxBoth.train)) maxBoth = { t: +t.toFixed(2), pel: +pel.toFixed(3), train: +train.toFixed(3) };
      if ((pel >= closeUp && train >= readable) || (train >= closeUp && pel >= readable)) {
        const c = (o) => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).toArray().map((x) => +x.toFixed(1));
        violations.push({ t: +t.toFixed(2), pelican: +pel.toFixed(3), train: +train.toFixed(3), cam: camera.position.toArray().map((x) => +x.toFixed(1)), pelAt: c(pelican), trainsAt: trains.map(c) });
      }
    }
    return { trainChunks: trainChunks.length, stationLen, trainLen, fits, closeUp, readable, violations, maxBoth, samples: Math.floor(T / step) + 1 };
  }, { step: args.step, duration: args.duration });

  console.log(`[doctrine] Train ${report.trainLen.toFixed(1)} m vs station ${report.stationLen.toFixed(1)} m: ${report.fits ? 'fits' : 'DOES NOT FIT'}`);
  console.log(`[doctrine] Close-up exclusivity over ${report.samples} samples (${report.trainChunks} train cars): ${report.violations.length} violation(s)`);
  for (const vio of report.violations.slice(0, 20)) console.log(`   t=${vio.t}s  pelican=${(vio.pelican * 100).toFixed(1)}%  train=${(vio.train * 100).toFixed(1)}%  cam=${vio.cam} pelican@${vio.pelAt} trains@${JSON.stringify(vio.trainsAt)}`);
  console.log(`[doctrine] Largest frame where both appear: t=${report.maxBoth.t}s pelican=${(report.maxBoth.pel * 100).toFixed(1)}% train=${(report.maxBoth.train * 100).toFixed(1)}%`);
  if (args.json) fs.writeFileSync(args.json, JSON.stringify(report, null, 2));
  failed = !report.fits || report.violations.length > 0;
} catch (err) {
  console.error('[doctrine] ERROR', err);
  failed = true;
} finally {
  await browser.close();
}
console.log(failed ? '[doctrine] FAILED' : '[doctrine] PASSED');
process.exitCode = failed ? 1 : 0;
