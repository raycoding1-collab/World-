#!/usr/bin/env node
/**
 * Stage A — Mandatory Pre-Flight Visual, Seam, 24fps Motion & Audio Gate
 * Strictly scoped to qa/* (does not touch src/, audio/, or export/).
 *
 * Usage:
 *   node qa/preflight.mjs
 *   node qa/preflight.mjs --skip-clips
 *   node qa/preflight.mjs --only-clips
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'qa', 'preflight');
const FRAMES_DIR = path.join(OUT_DIR, 'frames');
const CROPS_DIR = path.join(OUT_DIR, 'crops');
const CROPS_FULL_DIR = path.join(OUT_DIR, 'crops_full');

function parseArgs(argv) {
  const args = {
    skipDoctrine: false,
    skipFrames: false,
    skipStills: false,
    skipClips: false,
    skipAudioAudit: false,
    clipIndex: null,
    workers: 2,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--skip-doctrine') args.skipDoctrine = true;
    else if (a === '--skip-frames') args.skipFrames = true;
    else if (a === '--skip-stills') args.skipStills = true;
    else if (a === '--skip-clips') args.skipClips = true;
    else if (a === '--skip-audio-audit') args.skipAudioAudit = true;
    else if (a === '--only-clips') {
      args.skipDoctrine = true;
      args.skipStills = true;
      args.skipAudioAudit = true;
    } else if (a === '--clip' && argv[i + 1]) {
      args.clipIndex = Number(argv[++i]);
      args.skipDoctrine = true;
      args.skipStills = true;
      args.skipAudioAudit = true;
    } else if (a === '--workers' && argv[i + 1]) {
      args.workers = Number(argv[++i]);
    }
  }
  return args;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function waitForHttp(url, timeoutMs = 25000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out waiting for ${url}`));
        return;
      }
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) resolve();
        else setTimeout(attempt, 200);
      });
      req.on('error', () => setTimeout(attempt, 200));
      req.setTimeout(2000, () => {
        req.destroy();
        setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

function startVitePreview(port) {
  const viteBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'vite');
  const proc = spawn(viteBin, ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });
  let stderr = '';
  let stdout = '';
  proc.stdout.on('data', (c) => { stdout += c.toString(); });
  proc.stderr.on('data', (c) => { stderr += c.toString(); });
  return { proc, getStderr: () => stderr, getStdout: () => stdout };
}

function runCommandAsync(cmd, args, cwd = ROOT_DIR) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (c) => {
      const s = c.toString();
      stdout += s;
      process.stdout.write(s);
    });
    proc.stderr.on('data', (c) => {
      const s = c.toString();
      stderr += s;
      process.stderr.write(s);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

// Station-local (s, d, worldY) -> world [x, y, z] matching world_layout.json viaductSpec/emerald-valley-station
function st(s, d, y) {
  const ox = 72.0;
  const oz = -44.0;
  const yaw = -0.48;
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  return [
    Number((ox + s * c + d * sn).toFixed(4)),
    Number(y.toFixed(4)),
    Number((oz - s * sn + d * c).toFixed(4)),
  ];
}

function cropCenter1to1(inputPngPath, outputPngPath, width = 640, height = 420) {
  const py = `
import sys
from PIL import Image
src, dst, tw, th = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
im = Image.open(src)
W, H = im.size
tw = min(tw, W)
th = min(th, H)
left = (W - tw) // 2
top = (H - th) // 2
im.crop((left, top, left + tw, top + th)).save(dst, format='PNG')
`;
  execFileSync('python3', ['-c', py, inputPngPath, outputPngPath, String(width), String(height)], { stdio: 'pipe' });
}

function measurePngLuminance(pngPath) {
  const py = `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
px = list(im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata())
n = len(px)
avg_luma = sum(0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in px) / max(1, n)
max_rgb = max(max(r, g, b) for r, g, b in px)
min_rgb = min(min(r, g, b) for r, g, b in px)
print(json.dumps({"avgLuma": round(avg_luma, 3), "maxRgb": int(max_rgb), "minRgb": int(min_rgb)}))
`;
  const out = execFileSync('python3', ['-c', py, pngPath], { encoding: 'utf8' });
  return JSON.parse(out.trim());
}

function probeMedia(filePath) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { encoding: 'utf8' }
  );
  return JSON.parse(out);
}

function measureEbuR128(wavPath) {
  const proc = spawn('ffmpeg', ['-hide_banner', '-i', wavPath, '-af', 'ebur128=peak=true', '-f', 'null', '-'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let stderr = '';
    proc.stderr.on('data', (c) => { stderr += c.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg ebur128 exited with code ${code}: ${stderr}`));
        return;
      }
      const summaryIdx = stderr.lastIndexOf('Summary:');
      const summaryText = summaryIdx >= 0 ? stderr.slice(summaryIdx).trim() : stderr.slice(-1500).trim();
      const grab = (re) => {
        const m = summaryText.match(re);
        return m ? Number(m[1]) : null;
      };
      resolve({
        integratedLUFS: grab(/I:\s*([-\d.]+)\s*LUFS/),
        thresholdLUFS: grab(/Threshold:\s*([-\d.]+)\s*LUFS/),
        lraLU: grab(/LRA:\s*([-\d.]+)\s*LU/),
        lraLowLUFS: grab(/LRA low:\s*([-\d.]+)\s*LUFS/),
        lraHighLUFS: grab(/LRA high:\s*([-\d.]+)\s*LUFS/),
        truePeakDBFS: grab(/Peak:\s*([-\d.]+)\s*dBFS/),
        rawSummary: summaryText,
      });
    });
  });
}

async function main() {
  const args = parseArgs(process.argv);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(FRAMES_DIR, { recursive: true });
  fs.mkdirSync(CROPS_DIR, { recursive: true });
  fs.mkdirSync(CROPS_FULL_DIR, { recursive: true });

  const telemetryPath = path.join(OUT_DIR, 'telemetry.json');
  let telemetry = fs.existsSync(telemetryPath)
    ? JSON.parse(fs.readFileSync(telemetryPath, 'utf8'))
    : {
        timestamp: new Date().toISOString(),
        viewport: { width: 1280, height: 536 },
        query: '?export=1&quality=high',
      };
  telemetry.timestamp = new Date().toISOString();

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[Preflight] Starting vite preview on ${baseUrl}...`);
  const server = startVitePreview(port);

  let browser = null;
  const cleanup = async () => {
    try {
      if (browser) {
        await browser.close();
        browser = null;
      }
    } catch {}
    try {
      if (server.proc && !server.proc.killed) {
        server.proc.kill('SIGTERM');
        setTimeout(() => {
          try { if (!server.proc.killed) server.proc.kill('SIGKILL'); } catch {}
        }, 1500).unref();
      }
    } catch {}
  };

  process.on('SIGINT', async () => { await cleanup(); process.exit(130); });
  process.on('SIGTERM', async () => { await cleanup(); process.exit(143); });

  try {
    await waitForHttp(baseUrl, 25000);
    console.log(`[Preflight] Vite preview ready at ${baseUrl}`);

    // STEP 1.2: Run checkDoctrine.mjs
    if (!args.skipDoctrine) {
      console.log(`[Preflight] Running qa/checkDoctrine.mjs --url ${baseUrl} --step 0.25 ...`);
      const doctrineJsonPath = path.join(OUT_DIR, 'doctrine.json');
      const docRes = await runCommandAsync('node', [
        'qa/checkDoctrine.mjs',
        '--url',
        baseUrl,
        '--step',
        '0.25',
        '--json',
        doctrineJsonPath,
      ]);
      const doctrineReport = fs.existsSync(doctrineJsonPath)
        ? JSON.parse(fs.readFileSync(doctrineJsonPath, 'utf8'))
        : null;
      telemetry.doctrine = {
        exitCode: docRes.code,
        passed: docRes.code === 0 && doctrineReport && doctrineReport.fits && doctrineReport.violations.length === 0,
        report: doctrineReport,
      };
      console.log(`[Preflight] Doctrine exitCode=${docRes.code}, violations=${doctrineReport?.violations?.length ?? 'N/A'}`);
    }

    // STEP 1.3 - 1.6: Launch Chrome at 1280x536 loading /?export=1&quality=high
    if (!args.skipStills) {
      const consoleErrors = [];
      const pageErrors = [];
      const webglConsoleIssues = [];
      // ANGLE/SwiftShader driver performance hints (e.g. "GPU stall due to ReadPixels", emitted by the
      // mandated gl.finish() + canvas.toDataURL capture). Logged for the record, not counted as errors.
      const webglPerfNotes = [];
      const webglGetErrors = [];
      const httpErrors = [];
      const consoleWarnings = [];
      const hudCounts = [];

      console.log('[Preflight] Launching /usr/bin/google-chrome (SwiftShader WebGL) at 1280x536...');
      browser = await chromium.launch({
        executablePath: '/usr/bin/google-chrome',
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--enable-webgl',
          '--ignore-gpu-blocklist',
          '--disable-dev-shm-usage',
        ],
      });

      const context = await browser.newContext({
        viewport: { width: 1280, height: 536 },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();

      page.on('console', (msg) => {
        const type = msg.type();
        const text = msg.text();
        if (type === 'error') {
          consoleErrors.push({ text, location: msg.location() });
        }
        if (type !== 'error' && /GL Driver Message \([^)]*\bPerformance\b/i.test(text)) {
          webglPerfNotes.push({ type, text });
        } else if (/GL_INVALID|WebGL|THREE\.WebGL|too many errors/i.test(text)) {
          webglConsoleIssues.push({ type, text, location: msg.location() });
        } else if (type === 'warning') {
          if (consoleWarnings.length < 50) consoleWarnings.push({ text, location: msg.location() });
        }
      });
      page.on('pageerror', (err) => {
        pageErrors.push({ message: err.message, stack: err.stack });
      });
      page.on('response', (res) => {
        if (res.status() >= 400) httpErrors.push({ status: res.status(), url: res.url() });
      });
      page.on('requestfailed', (req) => {
        httpErrors.push({ status: 'FAILED', url: req.url(), reason: req.failure()?.errorText || 'unknown' });
      });

      const targetUrl = `${baseUrl}/?export=1&quality=high`;
      console.log(`[Preflight] Loading ${targetUrl} ...`);
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForFunction(() => window.__WORLD_READY__ === true || Boolean(window.__WORLD_ERROR__), null, {
        timeout: 180000,
      });
      const worldError = await page.evaluate(() => window.__WORLD_ERROR__ || null);
      if (worldError) throw new Error(`__WORLD_ERROR__: ${JSON.stringify(worldError)}`);

      const initInfo = await page.evaluate(() => {
        window.__QA_ORIG_RAF__ = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;
        const d = window.__WORLD_DIRECTOR__;
        if (d?.setMode) d.setMode('tour');
        if (d?.pause) d.pause();
        const renderer = window.__WORLD_APP__?.renderer;
        const hudNodes = document.querySelectorAll('.cl-hud-root').length;
        const visibleOverlays = [];
        for (const el of document.querySelectorAll('body *')) {
          if (el.tagName === 'CANVAS' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (
            cs.display !== 'none' &&
            cs.visibility !== 'hidden' &&
            parseFloat(cs.opacity) > 0.01 &&
            r.width > 1 &&
            r.height > 1 &&
            el.children.length === 0 &&
            el.textContent.trim().length > 0
          ) {
            visibleOverlays.push({ tag: el.tagName, id: el.id, className: el.className, text: el.textContent.trim().slice(0, 60) });
          }
        }
        return {
          hudNodes,
          visibleOverlays,
          canvasSize: [renderer?.domElement?.width || 0, renderer?.domElement?.height || 0],
          tourDuration: d?.TOUR_DURATION ?? null,
          hooks: {
            hasSetFrameTime: typeof window.__setFrameTime === 'function',
            hasRenderFrame: typeof window.__WORLD_RENDER_FRAME__ === 'function',
            hasRenderMotionBlur: typeof window.__WORLD_RENDER_MOTION_BLUR_FRAME__ === 'function',
          },
        };
      });
      console.log(`[Preflight] Ready! canvas=${initInfo.canvasSize.join('x')}, hudNodes=${initInfo.hudNodes}, overlays=${initInfo.visibleOverlays.length}`);

      async function checkFrameTelemetry(label) {
        const res = await page.evaluate(() => {
          const renderer = window.__WORLD_APP__?.renderer;
          const gl = renderer?.getContext?.();
          const code = gl ? gl.getError() : -1;
          const hudCount = document.querySelectorAll('.cl-hud-root').length;
          return { glCode: code, hudCount };
        });
        hudCounts.push({ label, hudCount: res.hudCount });
        if (res.glCode !== 0) {
          webglGetErrors.push({ label, code: res.glCode });
        }
      }

      async function captureFilmFrame(t, outPath, label) {
        const res = await page.evaluate((timeSec) => {
          const t0 = performance.now();
          const d = window.__WORLD_DIRECTOR__;
          if (d?.setMode) d.setMode('tour');
          if (d?.pause) d.pause();
          window.__setFrameTime(timeSec);
          window.__WORLD_RENDER_FRAME__();
          const renderer = window.__WORLD_APP__?.renderer;
          const gl = renderer?.getContext?.();
          if (gl) gl.finish();
          const canvas = renderer.domElement;
          const dataUrl = canvas.toDataURL('image/png');
          const cam = window.__WORLD_APP__?.camera;
          return {
            b64: dataUrl.slice('data:image/png;base64,'.length),
            width: canvas.width,
            height: canvas.height,
            ms: Math.round(performance.now() - t0),
            camPos: cam ? [Number(cam.position.x.toFixed(2)), Number(cam.position.y.toFixed(2)), Number(cam.position.z.toFixed(2))] : null,
            fov: cam ? Number(cam.fov.toFixed(2)) : null,
          };
        }, t);
        fs.writeFileSync(outPath, Buffer.from(res.b64, 'base64'));
        await checkFrameTelemetry(label);
        return { width: res.width, height: res.height, ms: res.ms, camPos: res.camPos, fov: res.fov };
      }

      async function captureCustomCameraAtFilmTime(t, camPos, camTarget, fov, outPath, label) {
        const res = await page.evaluate(
          ({ timeSec, pos, target, fovVal }) => {
            const t0 = performance.now();
            const d = window.__WORLD_DIRECTOR__;
            if (d?.setMode) d.setMode('tour');
            if (d?.pause) d.pause();
            // Advance world animations & continuous time-of-day arc to exact t
            window.__setFrameTime(timeSec);
            // Override camera directly without altering continuous time-of-day lighting
            const cam = window.__WORLD_APP__?.camera;
            if (cam) {
              cam.position.set(pos[0], pos[1], pos[2]);
              cam.fov = fovVal;
              cam.lookAt(target[0], target[1], target[2]);
              cam.updateProjectionMatrix();
              cam.updateMatrixWorld(true);
            }
            window.__WORLD_RENDER_FRAME__();
            const renderer = window.__WORLD_APP__?.renderer;
            const gl = renderer?.getContext?.();
            if (gl) gl.finish();
            const canvas = renderer.domElement;
            const dataUrl = canvas.toDataURL('image/png');
            const actualPos = cam
              ? [Number(cam.position.x.toFixed(3)), Number(cam.position.y.toFixed(3)), Number(cam.position.z.toFixed(3))]
              : null;
            return {
              b64: dataUrl.slice('data:image/png;base64,'.length),
              width: canvas.width,
              height: canvas.height,
              ms: Math.round(performance.now() - t0),
              actualPos,
              actualFov: cam ? Number(cam.fov.toFixed(2)) : null,
            };
          },
          { timeSec: t, pos: camPos, target: camTarget, fovVal: fov }
        );
        fs.writeFileSync(outPath, Buffer.from(res.b64, 'base64'));
        await checkFrameTelemetry(label);
        return {
          width: res.width,
          height: res.height,
          ms: res.ms,
          requestedPos: camPos,
          actualPos: res.actualPos,
          requestedTarget: camTarget,
          actualFov: res.actualFov,
        };
      }

      // STEP 1.5a: Capture 12 Full-Res 1280x536 Single-Take Film Frames
      const filmFrameSpecs = [
        { file: '01_t03.0_act1_golden_establishing.png', t: 3.0, desc: 'Act 1 Golden Establishing' },
        { file: '02_t11.0_act1_descent.png', t: 11.0, desc: 'Act 1 Descent' },
        { file: '03_t20.0_act2_pelican_promenade.png', t: 20.0, desc: 'Act 2 Pelican Promenade + Parliament' },
        { file: '04_t26.0_act2_parliament.png', t: 26.0, desc: 'Act 2 Pelican Promenade + Parliament (26s)' },
        { file: '05_t34.0_act3_viaduct_parallax.png', t: 34.0, desc: 'Act 3 Viaduct Parallax' },
        { file: '06_t39.0_act3_station_approach.png', t: 39.0, desc: 'Act 3 Maglev Entering Station' },
        { file: '07_t43.0_act3_station_interior.png', t: 43.0, desc: 'Act 3 Parametric Station Interior Sweep' },
        { file: '08_t53.0_act4_sunset_pagoda.png', t: 53.0, desc: 'Act 4 Coral Sunset Senso-ji Pagoda' },
        { file: '09_t64.0_act5_dusk_sakura.png', t: 64.0, desc: 'Act 5 Violet Dusk Weeping Sakura + Fireflies' },
        { file: '10_t71.0_act5_colosseum.png', t: 71.0, desc: 'Act 5 Voxel Colosseum' },
        { file: '11_t80.0_act6_bluehour_lanterns.png', t: 80.0, desc: 'Act 6 Blue-Hour Floating Lanterns + Parliament + Station + Birds' },
        { file: '12_t86.0_act6_finale.png', t: 86.0, desc: 'Act 6 Blue-Hour Finale' },
      ];

      console.log('[Preflight] Capturing 12 full-res 1280x536 film frames...');
      const capturedFrames = [];
      for (const spec of filmFrameSpecs) {
        const outPath = path.join(FRAMES_DIR, spec.file);
        if (args.skipFrames && fs.existsSync(outPath)) {
          const luma = measurePngLuminance(outPath);
          console.log(`  frames/${spec.file} (reusing existing, luma=${luma.avgLuma})`);
          capturedFrames.push({ ...spec, width: 1280, height: 536, reused: true, luma });
          continue;
        }
        const cap = await captureFilmFrame(spec.t, outPath, spec.file);
        const luma = measurePngLuminance(outPath);
        console.log(`  frames/${spec.file} (t=${spec.t}s, ${cap.width}x${cap.height}, ${cap.ms}ms, luma=${luma.avgLuma}, cam=${JSON.stringify(cap.camPos)})`);
        capturedFrames.push({ ...spec, ...cap, luma });
      }

      // STEP 1.5b: Verify fade luminance at t = 0.0, 0.75, 88.75, 90.0
      console.log('[Preflight] Verifying fade luminance at t=0.0, 0.75, 88.75, 90.0...');
      const fadeChecks = [];
      for (const fadeT of [0.0, 0.75, 88.75, 90.0]) {
        const tmpCanvas = path.join(OUT_DIR, `_tmp_fade_canvas_${fadeT}.png`);
        const tmpPage = path.join(OUT_DIR, `_tmp_fade_page_${fadeT}.png`);
        const cap = await captureFilmFrame(fadeT, tmpCanvas, `fade_${fadeT}`);
        await page.screenshot({ path: tmpPage, type: 'png' });
        const canvasLuma = measurePngLuminance(tmpCanvas);
        const pageLuma = measurePngLuminance(tmpPage);
        fs.unlinkSync(tmpCanvas);
        fs.unlinkSync(tmpPage);
        fadeChecks.push({ t: fadeT, canvasLuma, pageLuma, ms: cap.ms });
        console.log(
          `  fade t=${fadeT}s: canvasAvgLuma=${canvasLuma.avgLuma} (max=${canvasLuma.maxRgb}), pageAvgLuma=${pageLuma.avgLuma} (max=${pageLuma.maxRgb})`
        );
      }

      // STEP 1.6: Capture ALL 7 Targeted 1:1 Full-Res Seam Crops (640x420 center from 1280x536, plus full-res context)
      console.log('[Preflight] Capturing 7 targeted 1:1 full-res seam crops...');

      // First query live pelican position at t = 20.0s for crop (e2)
      const pelicanPosAt20 = await page.evaluate(() => {
        const d = window.__WORLD_DIRECTOR__;
        if (d?.setMode) d.setMode('tour');
        if (d?.pause) d.pause();
        window.__setFrameTime(20.0);
        const app = window.__WORLD_APP__;
        const THREE = app?.THREE;
        app.scene.updateMatrixWorld(true);
        let pelObj = null;
        if (Array.isArray(app.assets)) {
          const found = app.assets.find((a) => a.id === 'pelican-cruiser');
          if (found) pelObj = found.group || found.root || found;
        }
        if (!pelObj) {
          app.scene.traverse((c) => {
            if (!pelObj && (c.name === 'pelican-cruiser' || c.userData?.heroId === 'pelican-cruiser' || c.userData?.id === 'pelican-cruiser')) {
              pelObj = c;
            }
          });
        }
        if (!pelObj || !THREE) return null;
        pelObj.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(pelObj);
        const ctr = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        return {
          center: [Number(ctr.x.toFixed(3)), Number(ctr.y.toFixed(3)), Number(ctr.z.toFixed(3))],
          min: [Number(box.min.x.toFixed(3)), Number(box.min.y.toFixed(3)), Number(box.min.z.toFixed(3))],
          max: [Number(box.max.x.toFixed(3)), Number(box.max.y.toFixed(3)), Number(box.max.z.toFixed(3))],
          size: [Number(size.x.toFixed(3)), Number(size.y.toFixed(3)), Number(size.z.toFixed(3))],
        };
      });
      console.log(`  Live Pelican at t=20.0s: ${JSON.stringify(pelicanPosAt20)}`);

      const px = pelicanPosAt20 ? pelicanPosAt20.center[0] : 0.0;
      const pz = pelicanPosAt20 ? pelicanPosAt20.center[2] : 6.4;

      const cropSpecs = [
        {
          file: 'crop_a_parliament_seawall.png',
          t: 25.0,
          mode: 'custom',
          pos: [-18, 5.2, -16],
          target: [-48, 4.0, -52],
          fov: 36,
          desc: 'Parliament vertical stone seawall dropping into mirror lagoon',
        },
        {
          file: 'crop_b_bluehour_lanterns_station.png',
          t: 82.0,
          mode: 'film',
          desc: 'Blue-hour natural film frame at t=82s: Parliament facade + floating candle-core lanterns + 2800K Station',
        },
        {
          file: 'crop_c1_station_underdeck.png',
          t: 49.5,
          mode: 'custom',
          pos: st(-6, 36, 5.4),
          target: st(4, -2, 8.2),
          fov: 42,
          desc: 'Low front plaza under Emerald Valley Station (zero stubs, zero poke-throughs, dark obsidian pool)',
        },
        {
          file: 'crop_c2_station_staircase.png',
          t: 49.0,
          mode: 'custom',
          pos: st(-18, 13.5, 11.2),
          target: st(8, 10.5, 11.4),
          fov: 38,
          desc: 'Platform concourse close-up on overpass staircase (readable lit treads, not #000)',
        },
        {
          file: 'crop_d_station_fascia_shore.png',
          t: 41.5,
          mode: 'custom',
          pos: st(-56, 32, 12.0),
          target: st(-24, 14, 9.0),
          fov: 36,
          desc: 'Station upper platform edge fascia + right shoreline (zero zebra striping, zero speckled strip)',
        },
        {
          file: 'crop_e1_colosseum_clearance.png',
          t: 70.0,
          mode: 'custom',
          pos: [14, 14.5, 86],
          target: [4, 7.5, 62],
          fov: 32,
          desc: 'Colosseum-to-Marble-Temple alley (zero voxel clipping/overlap)',
        },
        {
          file: 'crop_e2_pelican_tires.png',
          t: 20.0,
          mode: 'custom',
          pos: [Number((px + 2.2).toFixed(3)), 2.1, Number((pz + 2.4).toFixed(3))],
          target: [px, 1.85, pz],
          fov: 32,
          desc: 'Pelican tire contact on curved stone promenade + oversized scale preserved',
        },
      ];

      const capturedCrops = [];
      for (const spec of cropSpecs) {
        const fullPath = path.join(CROPS_FULL_DIR, spec.file);
        const cropPath = path.join(CROPS_DIR, spec.file);
        let cap;
        if (spec.mode === 'film') {
          cap = await captureFilmFrame(spec.t, fullPath, spec.file);
        } else {
          cap = await captureCustomCameraAtFilmTime(spec.t, spec.pos, spec.target, spec.fov, fullPath, spec.file);
        }
        cropCenter1to1(fullPath, cropPath, 640, 420);
        const luma = measurePngLuminance(cropPath);
        console.log(`  crops/${spec.file} (640x420 from 1280x536, t=${spec.t}s, ${cap.ms}ms, luma=${luma.avgLuma})`);
        capturedCrops.push({ ...spec, ...cap, cropSize: [640, 420], luma });
      }

      const maxHudCount = Math.max(initInfo.hudNodes, ...hudCounts.map((h) => h.hudCount));
      telemetry.initInfo = initInfo;
      telemetry.pelicanPosAt20 = pelicanPosAt20;
      telemetry.frames = capturedFrames;
      telemetry.fadeChecks = fadeChecks;
      telemetry.crops = capturedCrops;
      telemetry.errors = {
        totalErrors:
          consoleErrors.length +
          pageErrors.length +
          webglConsoleIssues.length +
          webglGetErrors.length +
          httpErrors.length,
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
        webglConsoleIssueCount: webglConsoleIssues.length,
        webglPerfNoteCount: webglPerfNotes.length,
        webglGetErrorCount: webglGetErrors.length,
        httpErrorCount: httpErrors.length,
        maxHudNodeCount: maxHudCount,
        visibleOverlayCount: initInfo.visibleOverlays.length,
        consoleWarningCount: consoleWarnings.length,
        consoleErrors,
        pageErrors,
        webglConsoleIssues,
        webglPerfNotes,
        webglGetErrors,
        httpErrors,
        consoleWarnings,
      };
      telemetry.hudCounts = hudCounts;

      await browser.close();
      browser = null;
      fs.writeFileSync(telemetryPath, JSON.stringify(telemetry, null, 2));
      console.log(
        `[Preflight] Stills + Crops DONE! totalErrors=${telemetry.errors.totalErrors} (driver perf notes, not errors: ${telemetry.errors.webglPerfNoteCount}), maxHudNodes=${maxHudCount}`
      );
    }

    // STEP 1.7: Render 3 Muxed 24 fps Motion Preview Clips via export/render4k.mjs --preview --workers 2
    if (!args.skipClips) {
      const clipSpecs = [
        {
          name: 'preview_act2_pelican.mp4',
          start: 20.5,
          duration: 2.5,
          desc: 'Act 2 Pelican tracking + Parliament seawall + bicycle foley',
        },
        {
          name: 'preview_act3_station.mp4',
          start: 37.5,
          duration: 3.0,
          desc: 'Act 3 L0 Maglev entering Parametric Station + interior timber canopy sweep + Doppler/station audio',
        },
        {
          name: 'preview_act6_lanterns.mp4',
          start: 81.0,
          duration: 2.5,
          desc: 'Act 6 Blue-hour floating lanterns + balanced Parliament + glowing station canopy + soaring birds + finale swell',
        },
        {
          // Appended last so the existing --clip 1..3 indices keep their meaning.
          name: 'preview_act3_overpass.mp4',
          start: 42.0,
          duration: 3.0,
          desc: 'Act 3 centre-aisle pass under the station footbridge deck (k=17..18 reroute) + station chime',
        },
      ];

      const selectedClips =
        args.clipIndex != null ? [clipSpecs[args.clipIndex - 1]].filter(Boolean) : clipSpecs;
      const existingClips = Array.isArray(telemetry.clips) ? telemetry.clips : [];
      const clipMap = new Map(existingClips.map((c) => [c.name, c]));

      for (const cs of selectedClips) {
        const outMp4 = path.join(OUT_DIR, cs.name);
        console.log(
          `[Preflight] Rendering muxed 24fps clip ${cs.name} (start=${cs.start}s, duration=${cs.duration}s, workers=${args.workers})...`
        );
        const t0 = Date.now();
        const res = await runCommandAsync('node', [
          'export/render4k.mjs',
          '--preview',
          '--workers',
          String(args.workers),
          '--url',
          baseUrl,
          '--start',
          String(cs.start),
          '--duration',
          String(cs.duration),
          '--out',
          outMp4,
        ]);
        const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(1));
        const exists = fs.existsSync(outMp4);
        const probe = exists ? probeMedia(outMp4) : null;
        clipMap.set(cs.name, {
          ...cs,
          outPath: outMp4,
          exitCode: res.code,
          elapsedSec,
          exists,
          fileSizeBytes: exists ? fs.statSync(outMp4).size : 0,
          probe,
        });
        console.log(`[Preflight] Finished ${cs.name} (exit=${res.code}, ${elapsedSec}s)`);
        if (res.code !== 0) {
          throw new Error(`render4k.mjs failed on ${cs.name} with exit code ${res.code}`);
        }
      }
      telemetry.clips = clipSpecs.map((c) => clipMap.get(c.name)).filter(Boolean);
      fs.writeFileSync(telemetryPath, JSON.stringify(telemetry, null, 2));
    }

    // STEP 1.8: Audio EBU R128 + ffprobe audit
    if (!args.skipAudioAudit) {
      const wavPath = path.join(ROOT_DIR, 'audio', 'master_soundtrack.wav');
      console.log('[Preflight] Running ffmpeg EBU R128 + ffprobe audit on audio/master_soundtrack.wav...');
      const wavProbe = probeMedia(wavPath);
      const ebu = await measureEbuR128(wavPath);
      telemetry.audioAudit = {
        wavPath,
        fileSizeBytes: fs.statSync(wavPath).size,
        probe: wavProbe,
        ebur128: ebu,
      };
      console.log(
        `[Preflight] Audio EBU R128: I=${ebu.integratedLUFS} LUFS, LRA=${ebu.lraLU} LU, TruePeak=${ebu.truePeakDBFS} dBFS`
      );
      fs.writeFileSync(telemetryPath, JSON.stringify(telemetry, null, 2));
    }

    console.log(`[Preflight] ALL STEPS COMPLETE! Telemetry written to ${telemetryPath}`);
  } finally {
    await cleanup();
  }
}

main().catch((err) => {
  console.error('[Preflight] FATAL:', err);
  process.exit(1);
});
