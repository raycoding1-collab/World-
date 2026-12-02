#!/usr/bin/env node
/**
 * Blind Full-Resolution Visual QA + 24fps Motion Stability Harness for The Continuum Lagoon.
 * Usage:
 *   node qa/verify.mjs --pass 2
 *   node qa/verify.mjs --pass 2 --stills-only
 *   node qa/verify.mjs --pass 2 --clip 1 --start-frame 0 --end-frame 96 --encode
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

const HERO_CAPTURE_TIMES = {
  'orszaghaz-parliament': 28.0,
  'yuzakura-sakura': 72.0,
  'pelican-cruiser': 20.0,
  'sensoji-temple': 64.5,
  'emerald-valley-station': 49.0,
  'roma-aeterna-colosseum': 79.0,
  'l0-scmaglev': 39.0,
};

const CLIP_SPECS = {
  1: {
    id: 1,
    name: 'clip_viaduct_crossing.mp4',
    prefix: 'clip_viaduct',
    startT: 36.0,
    durationS: 4.0,
    fps: 24,
  },
  2: {
    id: 2,
    name: 'clip_pelican_tracking.mp4',
    prefix: 'clip_pelican',
    startT: 18.0,
    durationS: 4.0,
    fps: 24,
  },
  3: {
    id: 3,
    name: 'clip_parliament_sweep.mp4',
    prefix: 'clip_parliament',
    startT: 26.0,
    durationS: 3.0,
    fps: 24,
  },
};

function parseArgs(argv) {
  const args = {
    pass: 2,
    mode: 'dev',
    skipClips: false,
    cropsOnly: false,
    skipExisting: false,
    clipKeyframesOnly: false,
    clip: null,
    startFrame: 0,
    endFrame: null,
    encode: false,
    clipWidth: 640,
    clipHeight: 268,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pass' && argv[i + 1]) {
      args.pass = Number(argv[++i]);
    } else if (a === '--mode' && argv[i + 1]) {
      args.mode = argv[++i];
    } else if (a === '--skip-clips' || a === '--stills-only') {
      args.skipClips = true;
    } else if (a === '--crops-only') {
      args.cropsOnly = true;
      args.skipClips = true;
    } else if (a === '--skip-existing') {
      args.skipExisting = true;
    } else if (a === '--clip-keyframes-only') {
      args.clipKeyframesOnly = true;
    } else if (a === '--clip' && argv[i + 1]) {
      args.clip = Number(argv[++i]);
    } else if (a === '--start-frame' && argv[i + 1]) {
      args.startFrame = Number(argv[++i]);
    } else if (a === '--end-frame' && argv[i + 1]) {
      args.endFrame = Number(argv[++i]);
    } else if (a === '--encode') {
      args.encode = true;
    } else if (a === '--clip-width' && argv[i + 1]) {
      args.clipWidth = Number(argv[++i]);
    } else if (a === '--clip-height' && argv[i + 1]) {
      args.clipHeight = Number(argv[++i]);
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
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          setTimeout(attempt, 200);
        }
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

function startViteServer(port, mode = 'dev') {
  const viteBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'vite');
  const viteArgs =
    mode === 'preview'
      ? ['preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1']
      : ['--port', String(port), '--strictPort', '--host', '127.0.0.1'];

  const proc = spawn(viteBin, viteArgs, {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  let stderrLog = '';
  proc.stderr.on('data', (chunk) => {
    stderrLog += chunk.toString();
  });

  return { proc, getStderr: () => stderrLog };
}

function cropImage1to1(inputPngPath, outputPngPath, width, height, anchorY = 'center') {
  const py = `
import sys
from PIL import Image
src, dst, tw, th, anchor_y = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
im = Image.open(src)
W, H = im.size
tw = min(tw, W)
th = min(th, H)
left = (W - tw) // 2
if anchor_y == 'top':
    top = max(0, min(H - th, int(H * 0.04)))
else:
    top = (H - th) // 2
crop = im.crop((left, top, left + tw, top + th))
crop.save(dst, format='PNG')
`;
  execFileSync('python3', ['-c', py, inputPngPath, outputPngPath, String(width), String(height), anchorY], {
    stdio: 'pipe',
  });
}

function measurePngLuminance(pngPath) {
  const py = `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
px = list(im.getdata())
n = len(px)
avg_luma = sum(0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in px) / max(1, n)
max_rgb = max(max(r, g, b) for r, g, b in px)
print(json.dumps({"avgLuma": round(avg_luma, 3), "maxRgb": int(max_rgb)}))
`;
  const out = execFileSync('python3', ['-c', py, pngPath], { encoding: 'utf8' });
  return JSON.parse(out.trim());
}

async function setDeterministicTime(page, timeSec, { ensureTourMode = false } = {}) {
  return page.evaluate(
    ({ t, tour }) => {
      const d = window.__WORLD_DIRECTOR__;
      if (tour && d?.setMode) d.setMode('tour');
      if (d?.pause) d.pause();
      if (typeof window.__setFrameTime === 'function') {
        window.__setFrameTime(t);
        return { via: '__setFrameTime' };
      }
      if (d?.setTime) {
        d.setTime(t);
        return { via: 'director.setTime' };
      }
      return { via: 'none' };
    },
    { t: timeSec, tour: ensureTourMode }
  );
}

async function renderAndCaptureCanvas(page, outPath, { renderPasses = 1 } = {}) {
  const res = await page.evaluate((n) => {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      if (typeof window.__WORLD_RENDER_FRAME__ === 'function') {
        window.__WORLD_RENDER_FRAME__();
      }
    }
    const renderer = window.__WORLD_APP__?.renderer;
    const gl = renderer?.getContext?.();
    if (gl) gl.finish();
    const canvas = renderer.domElement;
    const dataUrl = canvas.toDataURL('image/png');
    return {
      b64: dataUrl.slice('data:image/png;base64,'.length),
      width: canvas.width,
      height: canvas.height,
      ms: Math.round(performance.now() - t0),
    };
  }, renderPasses);
  fs.writeFileSync(outPath, Buffer.from(res.b64, 'base64'));
  return { width: res.width, height: res.height, ms: res.ms };
}

async function checkWebGLError(page, label, webglErrors) {
  const err = await page.evaluate(() => {
    try {
      const renderer = window.__WORLD_APP__?.renderer;
      const gl = renderer?.getContext?.();
      if (!gl) return { code: -1, name: 'NO_GL_CONTEXT' };
      const code = gl.getError();
      if (code === 0) return null;
      const names = {
        1280: 'INVALID_ENUM',
        1281: 'INVALID_VALUE',
        1282: 'INVALID_OPERATION',
        1285: 'OUT_OF_MEMORY',
        1286: 'INVALID_FRAMEBUFFER_OPERATION',
        37442: 'CONTEXT_LOST_WEBGL',
      };
      return { code, name: names[code] || `GL_ERROR_${code}` };
    } catch (e) {
      return { code: -2, name: String(e) };
    }
  });
  if (err) {
    webglErrors.push({ label, ...err });
  }
}

async function renderClipRange(
  page,
  passDir,
  spec,
  { startFrame = 0, endFrame = null, encode = true, setFrameTimeRenders = false }
) {
  const totalFrames = Math.round(spec.durationS * spec.fps);
  const clampedStart = Math.max(0, startFrame);
  const clampedEnd = Math.min(totalFrames, endFrame == null ? totalFrames : endFrame);
  const tmpFramesDir = path.join(passDir, `_tmp_${spec.prefix}_frames`);
  const keyframeDir = path.join(passDir, 'clip_frames');
  fs.mkdirSync(tmpFramesDir, { recursive: true });
  fs.mkdirSync(keyframeDir, { recursive: true });

  const keyframeMap = new Map([
    [0, 'f00'],
    [30, 'f30'],
    [60, 'f60'],
    [totalFrames - 1, 'fLast'],
  ]);
  const cameraTrace = [];
  const tStart = Date.now();

  await page.evaluate(() => {
    const dir = window.__WORLD_DIRECTOR__;
    if (dir?.setMode) dir.setMode('tour');
    if (dir?.pause) dir.pause();
  });

  for (let i = clampedStart; i < clampedEnd; i++) {
    const t = spec.startT + i / spec.fps;
    const frameFile = path.join(tmpFramesDir, `f${String(i).padStart(3, '0')}.png`);
    const frameRes = await page.evaluate(
      ({ timeSec, skipExplicitRender }) => {
        const dir = window.__WORLD_DIRECTOR__;
        if (dir?.setMode) dir.setMode('tour');
        if (dir?.pause) dir.pause();
        if (typeof window.__setFrameTime === 'function') {
          window.__setFrameTime(timeSec);
        } else if (dir?.setTime) {
          dir.setTime(timeSec);
        }
        if (!skipExplicitRender && typeof window.__WORLD_RENDER_FRAME__ === 'function') {
          window.__WORLD_RENDER_FRAME__();
        }
        const renderer = window.__WORLD_APP__?.renderer;
        const gl = renderer?.getContext?.();
        if (gl) gl.finish();
        const dataUrl = renderer.domElement.toDataURL('image/png');
        const cam = window.__WORLD_APP__?.camera;
        return {
          b64: dataUrl.slice('data:image/png;base64,'.length),
          t: Number(timeSec.toFixed(4)),
          pos: cam
            ? [Number(cam.position.x.toFixed(2)), Number(cam.position.y.toFixed(2)), Number(cam.position.z.toFixed(2))]
            : null,
          fov: cam ? Number(cam.fov.toFixed(2)) : null,
        };
      },
      { timeSec: t, skipExplicitRender: setFrameTimeRenders }
    );

    const pngBuf = Buffer.from(frameRes.b64, 'base64');
    fs.writeFileSync(frameFile, pngBuf);

    if (keyframeMap.has(i)) {
      const tag = keyframeMap.get(i);
      const kfPath = path.join(keyframeDir, `${spec.prefix}_${tag}.png`);
      fs.writeFileSync(kfPath, pngBuf);
      cameraTrace.push({
        frame: i,
        tag,
        file: `clip_frames/${spec.prefix}_${tag}.png`,
        t: frameRes.t,
        pos: frameRes.pos,
        fov: frameRes.fov,
      });
    }
    if ((i - clampedStart + 1) % 16 === 0 || i === clampedEnd - 1) {
      const sec = ((Date.now() - tStart) / 1000).toFixed(1);
      console.log(`    ${spec.name}: rendered frame ${i + 1}/${totalFrames} (${sec}s elapsed)`);
    }
  }

  let encoded = false;
  if (encode) {
    const missing = [];
    for (let i = 0; i < totalFrames; i++) {
      if (!fs.existsSync(path.join(tmpFramesDir, `f${String(i).padStart(3, '0')}.png`))) {
        missing.push(i);
      }
    }
    if (missing.length > 0) {
      throw new Error(`Cannot encode ${spec.name}: missing ${missing.length} frames (first: ${missing[0]})`);
    }

    const outMp4 = path.join(passDir, spec.name);
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-framerate',
        String(spec.fps),
        '-i',
        path.join(tmpFramesDir, 'f%03d.png'),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '20',
        '-movflags',
        '+faststart',
        outMp4,
      ],
      { stdio: 'pipe' }
    );
    fs.rmSync(tmpFramesDir, { recursive: true, force: true });
    encoded = true;
    console.log(`  Encoded ${spec.name} (${totalFrames} frames @ ${spec.fps}fps) cleanly!`);
  }

  return {
    name: spec.name,
    prefix: spec.prefix,
    totalFrames,
    fps: spec.fps,
    startT: spec.startT,
    endT: Number((spec.startT + (totalFrames - 1) / spec.fps).toFixed(4)),
    renderedRange: [clampedStart, clampedEnd],
    encoded,
    keyframes: cameraTrace,
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const passDir = path.join(ROOT_DIR, 'qa', `pass_${args.pass}`);
  const cropsDir = path.join(passDir, 'crops');
  const clipFramesDir = path.join(passDir, 'clip_frames');
  fs.mkdirSync(passDir, { recursive: true });
  fs.mkdirSync(cropsDir, { recursive: true });
  fs.mkdirSync(clipFramesDir, { recursive: true });

  const layout = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'world_layout.json'), 'utf8'));
  const heroById = Object.fromEntries(layout.heroes.map((h) => [h.id, h]));

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[QA Pass ${args.pass}] Starting Vite (${args.mode}) on ${baseUrl}...`);

  const server = startViteServer(port, args.mode);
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
          try {
            if (!server.proc.killed) server.proc.kill('SIGKILL');
          } catch {}
        }, 1500).unref();
      }
    } catch {}
  };

  process.on('SIGINT', async () => {
    await cleanup();
    process.exit(130);
  });
  process.on('SIGTERM', async () => {
    await cleanup();
    process.exit(143);
  });

  const consoleErrors = [];
  const consoleWarnings = [];
  const consoleWarningCounts = {};
  const pageErrors = [];
  const httpErrors = [];
  const webglErrors = [];
  let worldError = null;

  const metaPath = path.join(passDir, 'capture_meta.json');
  let captureMeta = {
    pass: args.pass,
    timestamp: new Date().toISOString(),
    viewport: { width: 1280, height: 536 },
    clipResolution: { width: args.clipWidth, height: args.clipHeight },
    hooks: null,
    hudCheck: null,
    captures: [],
    crops: [],
    motionBlurTest: null,
    fadeCheck: [],
    clips: [],
  };
  if (args.clip && fs.existsSync(metaPath)) {
    try {
      captureMeta = { ...captureMeta, ...JSON.parse(fs.readFileSync(metaPath, 'utf8')) };
    } catch {}
  }

  try {
    await waitForHttp(baseUrl, 25000);
    console.log(`[QA Pass ${args.pass}] Vite ready. Launching headless Chrome (SwiftShader WebGL)...`);

    browser = await chromium.launch({
      executablePath: '/usr/bin/google-chrome',
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-dev-shm-usage',
      ],
    });

    const initialViewport =
      args.clip || args.clipKeyframesOnly
        ? { width: args.clipWidth, height: args.clipHeight }
        : { width: 1280, height: 536 };

    const context = await browser.newContext({
      viewport: initialViewport,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      const type = msg.type();
      const text = msg.text();
      if (type === 'error') {
        consoleErrors.push({ text, location: msg.location() });
      } else if (type === 'warning' && /GL_INVALID|WebGL: |too many errors/.test(text)) {
        // Chrome reports rejected WebGL draws as console *warnings*; they are real errors
        // (the draw is skipped), so count them as errors and fail the pass.
        consoleErrors.push({ text, location: msg.location(), source: 'webgl-warning' });
      } else if (type === 'warning') {
        consoleWarningCounts[text] = (consoleWarningCounts[text] || 0) + 1;
        if (consoleWarnings.length < 40) {
          consoleWarnings.push({ text, location: msg.location() });
        }
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push({ message: err.message, stack: err.stack });
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        httpErrors.push({ status: res.status(), url: res.url() });
      }
    });
    page.on('requestfailed', (req) => {
      httpErrors.push({ status: 'FAILED', url: req.url(), reason: req.failure()?.errorText || 'unknown' });
    });

    const targetUrl = `${baseUrl}/?qa=1&quality=high`;
    console.log(`[QA Pass ${args.pass}] Navigating to ${targetUrl}...`);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    await page.waitForFunction(
      () => window.__WORLD_READY__ === true || Boolean(window.__WORLD_ERROR__),
      null,
      { timeout: 120000 }
    );

    worldError = await page.evaluate(() => window.__WORLD_ERROR__ || null);
    if (worldError) {
      throw new Error(`__WORLD_ERROR__ was set: ${JSON.stringify(worldError)}`);
    }

    console.log(`[QA Pass ${args.pass}] Warming up SwiftShader shaders & freezing RAF...`);
    const initCheck = await page.evaluate(() => {
      const t0 = performance.now();
      window.__QA_ORIG_RAF__ = window.requestAnimationFrame;
      window.requestAnimationFrame = () => 0;

      const d = window.__WORLD_DIRECTOR__;
      if (d?.pause) d.pause();
      if (d?.setHudVisible) d.setHudVisible(false);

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
          visibleOverlays.push({
            tag: el.tagName,
            id: el.id,
            className: el.className,
            text: el.textContent.trim().slice(0, 60),
          });
        }
      }

      if (typeof window.__setFrameTime === 'function') {
        window.__setFrameTime(0.0);
      }
      if (typeof window.__WORLD_RENDER_FRAME__ === 'function') {
        window.__WORLD_RENDER_FRAME__();
      }
      const renderer = window.__WORLD_APP__?.renderer;
      const gl = renderer?.getContext?.();
      if (gl) gl.finish();
      const firstFrameData = renderer?.domElement ? renderer.domElement.toDataURL('image/png') : '';

      // Detect whether __setFrameTime(t) renders to canvas on its own
      let setFrameTimeRenders = false;
      if (typeof window.__setFrameTime === 'function' && renderer?.domElement) {
        if (d?.setMode) d.setMode('tour');
        window.__setFrameTime(22.0);
        if (gl) gl.finish();
        const afterSetTimeData = renderer.domElement.toDataURL('image/png');
        setFrameTimeRenders = afterSetTimeData !== firstFrameData;
      }

      return {
        warmupMs: Math.round(performance.now() - t0),
        visibleOverlays,
        hooks: {
          hasSetFrameTime: typeof window.__setFrameTime === 'function',
          hasRenderFrame: typeof window.__WORLD_RENDER_FRAME__ === 'function',
          hasRenderMotionBlurFrame: typeof window.__WORLD_RENDER_MOTION_BLUR_FRAME__ === 'function',
          setFrameTimeRenders,
        },
        canvasSize: [renderer?.domElement?.width || 0, renderer?.domElement?.height || 0],
      };
    });

    const setFrameTimeRenders = initCheck.hooks.setFrameTimeRenders;
    if (!args.clip) {
      captureMeta.hudCheck = {
        warmupMs: initCheck.warmupMs,
        visibleOverlays: initCheck.visibleOverlays,
        canvasSize: initCheck.canvasSize,
      };
      captureMeta.hooks = initCheck.hooks;
    }
    console.log(
      `[QA Pass ${args.pass}] Warm-up done in ${initCheck.warmupMs} ms (canvas=${initCheck.canvasSize.join('x')}, overlays=${initCheck.visibleOverlays.length}, hooks=${JSON.stringify(initCheck.hooks)}).`
    );
    await checkWebGLError(page, 'after_init', webglErrors);

    async function getHeroLiveInfo(heroId) {
      return page.evaluate((id) => {
        const app = window.__WORLD_APP__;
        const THREE = app?.THREE;
        if (!THREE || !app?.scene) return null;
        let obj = null;
        if (app.assets) {
          if (typeof app.assets.getHero === 'function') obj = app.assets.getHero(id);
          else if (app.assets.heroes && app.assets.heroes[id]) obj = app.assets.heroes[id];
          else if (app.assets.byId && app.assets.byId.get) obj = app.assets.byId.get(id);
          else if (app.assets[id]) obj = app.assets[id];
        }
        if (obj && obj.group) obj = obj.group;
        if (obj && obj.root) obj = obj.root;
        if (!obj || !obj.isObject3D) {
          app.scene.traverse((child) => {
            if (!obj && (child.name === id || child.userData?.heroId === id || child.userData?.id === id)) {
              obj = child;
            }
          });
        }
        if (!obj || !obj.isObject3D) return null;
        obj.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(obj);
        if (box.isEmpty()) return null;
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        return {
          min: [Number(box.min.x.toFixed(2)), Number(box.min.y.toFixed(2)), Number(box.min.z.toFixed(2))],
          max: [Number(box.max.x.toFixed(2)), Number(box.max.y.toFixed(2)), Number(box.max.z.toFixed(2))],
          center: [Number(center.x.toFixed(2)), Number(center.y.toFixed(2)), Number(center.z.toFixed(2))],
          size: [Number(size.x.toFixed(2)), Number(size.y.toFixed(2)), Number(size.z.toFixed(2))],
        };
      }, heroId);
    }

    if (!args.clip && !args.clipKeyframesOnly) {
      let pelicanOffset = [0, 0];
      if (!args.cropsOnly) {
        // 1. Establishing Wide Shot (t = 0.0)
        console.log(`[QA Pass ${args.pass}] Capturing 00_establishing_wide.png...`);
        await setDeterministicTime(page, 0.0);
        await page.evaluate((est) => {
          window.__WORLD_DIRECTOR__.setCamera(est.position, est.target, est.fov, 'default');
        }, layout.establishingCamera);
        const estPath = path.join(passDir, '00_establishing_wide.png');
        const estCap = await renderAndCaptureCanvas(page, estPath);
        console.log(`  00_establishing_wide.png (${estCap.width}x${estCap.height}, ${estCap.ms}ms)`);
        await checkWebGLError(page, '00_establishing_wide', webglErrors);
        captureMeta.captures.push({
          file: '00_establishing_wide.png',
          camera: layout.establishingCamera,
          mood: 'default',
          t: 0.0,
          ...estCap,
        });

        // 2. Hero Close-Ups (01..07)
      for (let idx = 0; idx < layout.heroes.length; idx++) {
        const hero = layout.heroes[idx];
        const num = String(idx + 1).padStart(2, '0');
        const heroFile = `${num}_hero_${hero.id}.png`;
        const tourT = HERO_CAPTURE_TIMES[hero.id] ?? 0.0;

        await setDeterministicTime(page, tourT);
        const liveBox = await getHeroLiveInfo(hero.id);

        let camPos = [...hero.heroCameraAnchor.position];
        let camTarget = [...hero.heroCameraAnchor.target];

        if (hero.id === 'pelican-cruiser' && liveBox) {
          const planned = hero.position;
          const dx = liveBox.center[0] - planned.x;
          const dz = liveBox.center[2] - planned.z;
          if (Math.hypot(dx, dz) > 0.4) {
            pelicanOffset = [dx, dz];
            camPos = [camPos[0] + dx, camPos[1], camPos[2] + dz];
            camTarget = [camTarget[0] + dx, camTarget[1], camTarget[2] + dz];
          }
        }

        await page.evaluate(
          ({ pos, target, fov, id }) => {
            window.__WORLD_DIRECTOR__.setCamera(pos, target, fov, id);
          },
          { pos: camPos, target: camTarget, fov: hero.heroCameraAnchor.fov, id: hero.id }
        );

        const outPath = path.join(passDir, heroFile);
        const heroCap = await renderAndCaptureCanvas(page, outPath);
        console.log(`  ${heroFile} (t=${tourT}, ${heroCap.width}x${heroCap.height}, ${heroCap.ms}ms)`);
        await checkWebGLError(page, heroFile, webglErrors);
        captureMeta.captures.push({
          file: heroFile,
          heroId: hero.id,
          t: tourT,
          camera: { position: camPos, target: camTarget, fov: hero.heroCameraAnchor.fov },
          liveBox,
          ...heroCap,
        });
      }

      // 3. Two Pure Tour Mid-Transition Captures
      const transitions = [
        { file: 'transition_01_parliament_water.png', t: 22.0 },
        { file: 'transition_02_pagoda_sakura.png', t: 50.0 },
      ];
      for (const tr of transitions) {
        await setDeterministicTime(page, tr.t, { ensureTourMode: true });
        const camInfo = await page.evaluate(() => {
          const d = window.__WORLD_DIRECTOR__;
          const cam = window.__WORLD_APP__?.camera;
          return cam
            ? {
                position: [Number(cam.position.x.toFixed(2)), Number(cam.position.y.toFixed(2)), Number(cam.position.z.toFixed(2))],
                fov: Number(cam.fov.toFixed(2)),
                state: d?.getState ? d.getState() : null,
              }
            : null;
        });
        const trCap = await renderAndCaptureCanvas(page, path.join(passDir, tr.file), {
          renderPasses: setFrameTimeRenders ? 0 : 1,
        });
        console.log(`  ${tr.file} (t=${tr.t}s, ${trCap.width}x${trCap.height}, ${trCap.ms}ms)`);
        await checkWebGLError(page, tr.file, webglErrors);
        captureMeta.captures.push({ file: tr.file, t: tr.t, tourCamera: camInfo, ...trCap });
      }

      // 4. Motion Blur Test Frame (180-deg shutter 4-subframe HDR accumulator at t = 35.5)
      console.log(`[QA Pass ${args.pass}] Capturing motion_blur_test_viaduct.png (4-subframe HDR accumulator at t=35.5)...`);
      const subframes = [35.5, 35.5 + 0.5 / 96, 35.5 + 1.0 / 96, 35.5 + 1.5 / 96];
      const mbRes = await page.evaluate((times) => {
        const t0 = performance.now();
        const d = window.__WORLD_DIRECTOR__;
        if (d?.setMode) d.setMode('tour');
        if (d?.pause) d.pause();
        const hasFn = typeof window.__WORLD_RENDER_MOTION_BLUR_FRAME__ === 'function';
        if (hasFn) {
          window.__WORLD_RENDER_MOTION_BLUR_FRAME__(times);
        } else {
          if (typeof window.__setFrameTime === 'function') window.__setFrameTime(times[0]);
          if (typeof window.__WORLD_RENDER_FRAME__ === 'function') window.__WORLD_RENDER_FRAME__();
        }
        const renderer = window.__WORLD_APP__?.renderer;
        const gl = renderer?.getContext?.();
        if (gl) gl.finish();
        const canvas = renderer.domElement;
        const dataUrl = canvas.toDataURL('image/png');
        const cam = window.__WORLD_APP__?.camera;
        return {
          usedMotionBlurFn: hasFn,
          b64: dataUrl.slice('data:image/png;base64,'.length),
          width: canvas.width,
          height: canvas.height,
          ms: Math.round(performance.now() - t0),
          camPos: cam
            ? [Number(cam.position.x.toFixed(2)), Number(cam.position.y.toFixed(2)), Number(cam.position.z.toFixed(2))]
            : null,
        };
      }, subframes);
      const mbPath = path.join(passDir, 'motion_blur_test_viaduct.png');
      fs.writeFileSync(mbPath, Buffer.from(mbRes.b64, 'base64'));
      console.log(
        `  motion_blur_test_viaduct.png (usedFn=${mbRes.usedMotionBlurFn}, ${mbRes.width}x${mbRes.height}, ${mbRes.ms}ms)`
      );
      await checkWebGLError(page, 'motion_blur_test_viaduct', webglErrors);
      captureMeta.motionBlurTest = {
        file: 'motion_blur_test_viaduct.png',
        subframes,
        usedMotionBlurFn: mbRes.usedMotionBlurFn,
        width: mbRes.width,
        height: mbRes.height,
        ms: mbRes.ms,
        camPos: mbRes.camPos,
      };

      // 5. Fade-to-Black Check (t = 86.0 reference, 88.75 mid-fade, 90.0 full fade)
      console.log(`[QA Pass ${args.pass}] Verifying end-of-tour fade-to-black (t=86.0, 88.75, 90.0)...`);
      for (const fadeT of [86.0, 88.75, 90.0]) {
        await setDeterministicTime(page, fadeT, { ensureTourMode: true });
        const tmpCanvasPng = path.join(passDir, `_tmp_fade_canvas_${fadeT}.png`);
        const tmpPagePng = path.join(passDir, `_tmp_fade_page_${fadeT}.png`);
        await renderAndCaptureCanvas(page, tmpCanvasPng, { renderPasses: setFrameTimeRenders ? 0 : 1 });
        await page.screenshot({ path: tmpPagePng, type: 'png' });
        const canvasLuma = measurePngLuminance(tmpCanvasPng);
        const pageLuma = measurePngLuminance(tmpPagePng);
        fs.unlinkSync(tmpCanvasPng);
        fs.unlinkSync(tmpPagePng);
        await checkWebGLError(page, `fade_t_${fadeT}`, webglErrors);
        captureMeta.fadeCheck.push({
          t: fadeT,
          canvasAvgLuma: canvasLuma.avgLuma,
          canvasMaxRgb: canvasLuma.maxRgb,
          pageAvgLuma: pageLuma.avgLuma,
          pageMaxRgb: pageLuma.maxRgb,
        });
          console.log(
            `  fade t=${fadeT}s: canvasAvgLuma=${canvasLuma.avgLuma} (max=${canvasLuma.maxRgb}), pageAvgLuma=${pageLuma.avgLuma} (max=${pageLuma.maxRgb})`
          );
        }
      } else {
        await setDeterministicTime(page, 0.0);
        const pelBox = await getHeroLiveInfo('pelican-cruiser');
        if (pelBox) {
          const planned = heroById['pelican-cruiser'].position;
          const dx = pelBox.center[0] - planned.x;
          const dz = pelBox.center[2] - planned.z;
          if (Math.hypot(dx, dz) > 0.4) pelicanOffset = [dx, dz];
        }
      }

      // 6. Automated 1:1 Detail Crops (640x420 centered from 1280x536 captures)
      console.log(`[QA Pass ${args.pass}] Capturing 7 mandated 1:1 detail crops (640x420)...`);
      const pelSeam = heroById['pelican-cruiser'].seamCropCamera;
      const cropSpecs = [
        {
          file: 'crop_a_parliament_reflection.png',
          heroId: 'orszaghaz-parliament',
          t: 22.0,
          camera: { position: [-24.0, 6.2, -10.0], target: [-48.0, 8.5, -52.0], fov: 42 },
          mood: 'orszaghaz-parliament',
        },
        {
          file: 'crop_b_pagoda_shoreline.png',
          heroId: 'sensoji-temple',
          t: 48.0,
          camera: heroById['sensoji-temple'].seamCropCamera,
          mood: 'sensoji-temple',
        },
        {
          file: 'crop_c_sakura_bridge_pond.png',
          heroId: 'yuzakura-sakura',
          t: 55.0,
          camera: { position: [-42.0, 4.8, 43.0], target: [-56.0, 2.0, 35.0], fov: 34 },
          mood: 'yuzakura-sakura',
        },
        {
          file: 'crop_d_viaduct_station_dock.png',
          heroId: 'l0-scmaglev',
          t: 37.5,
          camera: { position: [14.0, 11.5, -18.0], target: [32.0, 9.0, -58.0], fov: 34 },
          mood: 'l0-scmaglev',
        },
        {
          file: 'crop_e_pelican_tires.png',
          heroId: 'pelican-cruiser',
          t: 0.0,
          camera: {
            position: [pelSeam.position[0] + pelicanOffset[0], pelSeam.position[1], pelSeam.position[2] + pelicanOffset[1]],
            target: [pelSeam.target[0] + pelicanOffset[0], pelSeam.target[1], pelSeam.target[2] + pelicanOffset[1]],
            fov: pelSeam.fov,
          },
          mood: 'pelican-cruiser',
        },
        {
          file: 'crop_f_colosseum_seawall.png',
          heroId: 'roma-aeterna-colosseum',
          t: 66.0,
          camera: heroById['roma-aeterna-colosseum'].seamCropCamera,
          mood: 'roma-aeterna-colosseum',
        },
        {
          file: 'crop_g_emerald_station_dock.png',
          heroId: 'emerald-valley-station',
          t: 40.0,
          camera: heroById['emerald-valley-station'].seamCropCamera,
          mood: 'emerald-valley-station',
        },
      ];

      for (const cs of cropSpecs) {
        const outCrop = path.join(cropsDir, cs.file);
        if (args.skipExisting && fs.existsSync(outCrop)) {
          console.log(`  crops/${cs.file} (skipped existing)`);
          continue;
        }
        await setDeterministicTime(page, cs.t);
        await page.evaluate(
          ({ pos, target, fov, mood }) => {
            window.__WORLD_DIRECTOR__.setCamera(pos, target, fov, mood);
          },
          { pos: cs.camera.position, target: cs.camera.target, fov: cs.camera.fov, mood: cs.mood }
        );
        const tmpFull = path.join(cropsDir, `_tmp_${cs.file}`);
        const cap = await renderAndCaptureCanvas(page, tmpFull);
        cropImage1to1(tmpFull, outCrop, 640, 420, 'center');
        fs.unlinkSync(tmpFull);
        console.log(`  crops/${cs.file} (640x420 1:1 crop from 1280x536, t=${cs.t}, ${cap.ms}ms)`);
        await checkWebGLError(page, cs.file, webglErrors);
        captureMeta.crops.push({
          file: `crops/${cs.file}`,
          heroId: cs.heroId,
          t: cs.t,
          cropSize: [640, 420],
          camera: cs.camera,
          mood: cs.mood,
          ms: cap.ms,
        });
      }
      fs.writeFileSync(metaPath, JSON.stringify(captureMeta, null, 2));
    }

    // 7. 24fps Motion Stability Preview MP4s (at 640x268 exact 2.39:1)
    if (args.clipKeyframesOnly) {
      console.log(
        `[QA Pass ${args.pass}] Capturing 4 keyframes per clip (12 frames total) at ${args.clipWidth}x${args.clipHeight}...`
      );
      for (const spec of [CLIP_SPECS[1], CLIP_SPECS[2], CLIP_SPECS[3]]) {
        const totalF = Math.round(spec.durationS * spec.fps);
        const kfList = [
          [0, 'f00'],
          [30, 'f30'],
          [60, 'f60'],
          [totalF - 1, 'fLast'],
        ];
        const trace = [];
        for (const [idx, tag] of kfList) {
          const t = spec.startT + idx / spec.fps;
          const frameRes = await page.evaluate(
            ({ timeSec, skipExplicitRender }) => {
              const dir = window.__WORLD_DIRECTOR__;
              if (dir?.setMode) dir.setMode('tour');
              if (dir?.pause) dir.pause();
              if (typeof window.__setFrameTime === 'function') {
                window.__setFrameTime(timeSec);
              } else if (dir?.setTime) {
                dir.setTime(timeSec);
              }
              if (!skipExplicitRender && typeof window.__WORLD_RENDER_FRAME__ === 'function') {
                window.__WORLD_RENDER_FRAME__();
              }
              const renderer = window.__WORLD_APP__?.renderer;
              const gl = renderer?.getContext?.();
              if (gl) gl.finish();
              const dataUrl = renderer.domElement.toDataURL('image/png');
              const cam = window.__WORLD_APP__?.camera;
              return {
                b64: dataUrl.slice('data:image/png;base64,'.length),
                t: Number(timeSec.toFixed(4)),
                pos: cam
                  ? [Number(cam.position.x.toFixed(2)), Number(cam.position.y.toFixed(2)), Number(cam.position.z.toFixed(2))]
                  : null,
                fov: cam ? Number(cam.fov.toFixed(2)) : null,
              };
            },
            { timeSec: t, skipExplicitRender: setFrameTimeRenders }
          );
          const outFile = path.join(clipFramesDir, `${spec.prefix}_${tag}.png`);
          fs.writeFileSync(outFile, Buffer.from(frameRes.b64, 'base64'));
          trace.push({ frame: idx, tag, file: `clip_frames/${spec.prefix}_${tag}.png`, t: frameRes.t, pos: frameRes.pos, fov: frameRes.fov });
          console.log(`  clip_frames/${spec.prefix}_${tag}.png (t=${frameRes.t}s)`);
        }
        await checkWebGLError(page, `clip_kf_${spec.prefix}`, webglErrors);
        captureMeta.clips.push({
          name: spec.name,
          prefix: spec.prefix,
          totalFrames: totalF,
          fps: spec.fps,
          startT: spec.startT,
          encoded: false,
          keyframes: trace,
        });
      }
    } else if (args.clip) {
      const spec = CLIP_SPECS[args.clip];
      if (!spec) throw new Error(`Invalid --clip ${args.clip}; expected 1, 2, or 3`);
      const totalF = Math.round(spec.durationS * spec.fps);
      const endF = args.endFrame == null ? totalF : args.endFrame;
      console.log(
        `[QA Pass ${args.pass}] Recording ${spec.name} frames [${args.startFrame}..${endF}) at ${args.clipWidth}x${args.clipHeight}...`
      );
      const clipRes = await renderClipRange(page, passDir, spec, {
        startFrame: args.startFrame,
        endFrame: endF,
        encode: args.encode,
        setFrameTimeRenders,
      });
      await checkWebGLError(page, `clip_${args.clip}_${args.startFrame}_${endF}`, webglErrors);
      const existingIdx = captureMeta.clips.findIndex((c) => c.name === spec.name);
      if (existingIdx >= 0) {
        captureMeta.clips[existingIdx] = {
          ...captureMeta.clips[existingIdx],
          ...clipRes,
          keyframes: [...(captureMeta.clips[existingIdx].keyframes || []), ...clipRes.keyframes],
        };
      } else {
        captureMeta.clips.push(clipRes);
      }
    } else if (!args.skipClips) {
      console.log(
        `[QA Pass ${args.pass}] Resizing viewport to ${args.clipWidth}x${args.clipHeight} for 3x 24fps motion stability clips...`
      );
      await page.setViewportSize({ width: args.clipWidth, height: args.clipHeight });
      await page.evaluate(async () => {
        window.dispatchEvent(new Event('resize'));
        await new Promise((r) => setTimeout(r, 150));
      });
      for (const spec of [CLIP_SPECS[1], CLIP_SPECS[2], CLIP_SPECS[3]]) {
        const totalF = Math.round(spec.durationS * spec.fps);
        console.log(
          `[QA Pass ${args.pass}] Recording ${spec.name} (${totalF} frames @ ${spec.fps}fps, t=${spec.startT}..${spec.startT + spec.durationS}s)...`
        );
        const clipRes = await renderClipRange(page, passDir, spec, {
          startFrame: 0,
          endFrame: totalF,
          encode: true,
          setFrameTimeRenders,
        });
        captureMeta.clips.push(clipRes);
        await checkWebGLError(page, spec.name, webglErrors);
      }
    }

    const totalConsoleWarnings = Object.values(consoleWarningCounts).reduce((a, b) => a + b, 0);
    const errorsPayload = {
      pass: args.pass,
      timestamp: new Date().toISOString(),
      totalErrors: consoleErrors.length + pageErrors.length + webglErrors.length + (worldError ? 1 : 0),
      consoleErrorCount: consoleErrors.length,
      pageErrorCount: pageErrors.length,
      webglErrorCount: webglErrors.length,
      httpErrorCount: httpErrors.length,
      consoleWarningCount: totalConsoleWarnings,
      consoleWarningCounts,
      worldError,
      consoleErrors,
      pageErrors,
      webglErrors,
      httpErrors,
      consoleWarnings,
    };
    fs.writeFileSync(path.join(passDir, 'errors.json'), JSON.stringify(errorsPayload, null, 2));
    fs.writeFileSync(metaPath, JSON.stringify(captureMeta, null, 2));

    console.log(`[QA Pass ${args.pass}] DONE!`);
    console.log(`  Output dir: ${passDir}`);
    console.log(
      `  Total errors: ${errorsPayload.totalErrors} (console=${consoleErrors.length}, page=${pageErrors.length}, webgl=${webglErrors.length}, http=${httpErrors.length}, warnings=${totalConsoleWarnings})`
    );
    if (errorsPayload.totalErrors > 0 || httpErrors.length > 0) {
      console.log(`[QA Pass ${args.pass}] FAILED: errors present (see errors.json)`);
      process.exitCode = 1;
    }
  } catch (err) {
    const totalConsoleWarnings = Object.values(consoleWarningCounts).reduce((a, b) => a + b, 0);
    const errorsPayload = {
      pass: args.pass,
      timestamp: new Date().toISOString(),
      fatalError: err.message,
      stack: err.stack,
      totalErrors: consoleErrors.length + pageErrors.length + webglErrors.length + 1,
      consoleWarningCount: totalConsoleWarnings,
      consoleWarningCounts,
      worldError,
      consoleErrors,
      pageErrors,
      webglErrors,
      httpErrors,
      consoleWarnings,
    };
    fs.writeFileSync(path.join(passDir, 'errors.json'), JSON.stringify(errorsPayload, null, 2));
    console.error(`[QA Pass ${args.pass}] FAILED:`, err);
    process.exitCode = 1;
  } finally {
    await cleanup();
  }
}

main();
