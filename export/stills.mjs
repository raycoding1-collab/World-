// Render deterministic stills (PNG) from the built app, same shutter as the film.
//   node export/stills.mjs --times 4,19,26 [--size 3840x1608] [--subframes 4] [--quality cinema4k]
//                          [--cut reels] [--prefix still] [--out export/stills] [--url http://127.0.0.1:4173/]
// Needs a server on --url serving dist/ (npx vite build && npx vite preview --port 4173).
// Capture uses gl.finish() + canvas.toDataURL (page.screenshot times out on SwiftShader).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const o = { times: [], size: '3840x1608', subframes: 4, fps: 24, quality: 'cinema4k', cut: null, prefix: 'still', out: 'export/stills', url: 'http://127.0.0.1:4173/' };
const a = process.argv.slice(2);
for (let i = 0; i < a.length; i += 2) {
  const k = a[i].replace(/^--/, '');
  o[k] = k === 'times' ? a[i + 1].split(',').map(Number) : ['subframes', 'fps'].includes(k) ? Number(a[i + 1]) : a[i + 1];
}
const [W, H] = o.size.split('x').map(Number);
fs.mkdirSync(o.out, { recursive: true });
const chrome = process.env.CHROME_PATH || ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: chrome, headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const q = `export=1&quality=${o.quality}${o.cut ? `&cut=${o.cut}` : ''}`;
  await page.goto(`${o.url}${o.url.includes('?') ? '&' : '?'}${q}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__WORLD_READY__ === true || window.__WORLD_ERROR__, null, { timeout: 900000 });
  const bootErr = await page.evaluate(() => window.__WORLD_ERROR__ || null);
  if (bootErr) throw new Error(bootErr);
  await page.evaluate(() => { window.__WORLD_DIRECTOR__?.setHudVisible?.(false); window.__WORLD_DIRECTOR__?.pause?.(); });
  for (const t of o.times) {
    const t0 = Date.now();
    const sub = Array.from({ length: Math.max(1, o.subframes) }, (_, k) => t + k * (0.5 / o.fps / Math.max(1, o.subframes)));
    const res = await page.evaluate((sub) => {
      window.__WORLD_RENDER_MOTION_BLUR_FRAME__(sub);
      const gl = window.__WORLD_APP__.renderer.getContext();
      gl.finish();
      return { png: window.__WORLD_APP__.renderer.domElement.toDataURL('image/png').split(',')[1], glErr: gl.getError() };
    }, sub);
    if (res.glErr) errors.push(`GL error ${res.glErr} at t=${t}`);
    const file = path.join(o.out, `${o.prefix}_t${t.toFixed(1).padStart(4, '0')}.png`);
    fs.writeFileSync(file, Buffer.from(res.png, 'base64'));
    console.log(`[stills] ${file} ${W}x${H} t=${t} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
} finally {
  await browser.close();
}
console.log(`[stills] errors: ${errors.length}`, errors.slice(0, 5));
if (errors.length) process.exit(1);
