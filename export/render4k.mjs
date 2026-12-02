import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { generateSoundtrackWav, MASTER_DURATION_SEC } from './render_audio.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// CLI Argument Parsing
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  let explicitWidth = false;
  let explicitHeight = false;
  let explicitCrf = false;

  const opts = {
    width: 3840,
    height: 1608,
    fps: 24,
    start: 0,
    duration: MASTER_DURATION_SEC, // 90.0s = 2,160 frames @ 24 fps
    subframes: 4, // 4 sub-frames across 180° shutter averaged in linear HDR space
    codec: 'h265', // 10-bit libx265 yuv420p10le master
    preset: 'medium',
    crf: 14,
    preview: false,
    out: path.join(ROOT_DIR, 'export', 'world_master_4k.mp4'),
    audio: path.join(ROOT_DIR, 'export', 'soundtrack.wav'),
    url: null,
    chrome: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    quality: 'cinema4k'
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--width' && next) {
      opts.width = Number(next);
      explicitWidth = true;
      i++;
    } else if (arg === '--height' && next) {
      opts.height = Number(next);
      explicitHeight = true;
      i++;
    } else if (arg === '--fps' && next) {
      opts.fps = Number(next);
      i++;
    } else if (arg === '--start' && next) {
      opts.start = Number(next);
      i++;
    } else if (arg === '--duration' && next) {
      opts.duration = Number(next);
      i++;
    } else if (arg === '--subframes' && next) {
      opts.subframes = Number(next);
      i++;
    } else if (arg === '--codec' && next) {
      opts.codec = String(next).toLowerCase();
      i++;
    } else if (arg === '--preset' && next) {
      opts.preset = String(next);
      i++;
    } else if (arg === '--crf' && next) {
      opts.crf = Number(next);
      explicitCrf = true;
      i++;
    } else if (arg === '--no-audio') {
      // Video-only output (for parallel segment renders; the score is muxed once at the end)
      opts.noAudio = true;
    } else if (arg === '--preview') {
      opts.preview = true;
    } else if (arg === '--out' && next) {
      opts.out = path.resolve(process.cwd(), next);
      i++;
    } else if (arg === '--audio' && next) {
      opts.audio = path.resolve(process.cwd(), next);
      i++;
    } else if (arg === '--url' && next) {
      opts.url = next;
      i++;
    } else if (arg === '--chrome' && next) {
      opts.chrome = next;
      i++;
    } else if (arg === '--quality' && next) {
      opts.quality = next;
      i++;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`
Usage: node export/render4k.mjs [options]

Options:
  --width <px>        Frame width (default: 3840)
  --height <px>       Frame height (default: 1608, 2.39:1 cinema 4K)
  --fps <n>           Framerate (default: 24)
  --start <sec>       Start timestamp in seconds (default: 0)
  --duration <sec>    Clip/master duration in seconds (default: 90)
  --subframes <n>     180-deg shutter linear-HDR motion-blur subframes (default: 4; 1 disables)
  --codec <name>      Video codec: h265 (10-bit yuv420p10le, default) or h264
  --preset <name>     Encoder preset (default: medium)
  --crf <n>           CRF quality (default: 14 for h265, 16 for h264)
  --no-audio          Video-only output (parallel segment renders)
  --preview           Quick 2.39:1 preview preset (1280x536 unless --width/--height set)
  --out <path>        Output video path (default: export/world_master_4k.mp4)
  --audio <path>      Output 48kHz/24-bit WAV path (default: export/soundtrack.wav)
  --url <http://...>  Use existing server URL instead of spawning Vite
  --chrome <path>     Chromium executable path (default: /usr/bin/google-chrome)
  --quality <preset>  Quality preset query param (default: cinema4k)
`);
      process.exit(0);
    }
  }

  if (opts.preview) {
    if (!explicitWidth) opts.width = 1280;
    if (!explicitHeight) opts.height = 536;
  }

  if (!explicitCrf && opts.codec === 'h264') {
    opts.crf = 16;
  }

  // Enforce even dimensions for 4:2:0 chroma subsampling
  opts.width = Math.max(2, Math.round(opts.width / 2) * 2);
  opts.height = Math.max(2, Math.round(opts.height / 2) * 2);
  opts.fps = Math.max(1, Number(opts.fps) || 24);
  opts.start = Math.max(0, Number(opts.start) || 0);
  opts.duration = Math.max(1 / opts.fps, Number(opts.duration) || MASTER_DURATION_SEC);
  opts.subframes = Math.max(1, Math.floor(Number(opts.subframes) || 4));
  return opts;
}

// ---------------------------------------------------------------------------
// FFmpeg Master Argument Builder (10-bit H.265 BT.709 + 48kHz Audio)
// ---------------------------------------------------------------------------

function buildFfmpegArgs(opts) {
  const isMov = opts.out.toLowerCase().endsWith('.mov');
  const useH264 = opts.codec === 'h264' || opts.codec === 'libx264';

  const videoArgs = useH264
    ? [
        '-c:v', 'libx264',
        '-preset', opts.preset,
        '-crf', String(opts.crf),
        '-pix_fmt', 'yuv420p',
        '-color_primaries', 'bt709',
        '-color_trc', 'bt709',
        '-colorspace', 'bt709',
        '-color_range', 'tv'
      ]
    : [
        '-c:v', 'libx265',
        '-preset', opts.preset,
        '-crf', String(opts.crf),
        '-pix_fmt', 'yuv420p10le',
        '-tag:v', 'hvc1',
        '-color_primaries', 'bt709',
        '-color_trc', 'bt709',
        '-colorspace', 'bt709',
        '-color_range', 'tv',
        '-x265-params', 'log-level=warning:colorprim=bt709:transfer=bt709:colormatrix=bt709'
      ];

  const audioArgs = opts.noAudio
    ? ['-an']
    : isMov
      ? ['-c:a', 'pcm_s24le', '-ar', '48000']
      : ['-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-movflags', '+faststart'];

  return [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'png',
    '-framerate', String(opts.fps),
    '-i', 'pipe:0',
    ...(opts.noAudio ? [] : ['-i', opts.audio]),
    ...videoArgs,
    ...audioArgs,
    ...(opts.noAudio ? [] : ['-shortest']),
    opts.out
  ];
}

// ---------------------------------------------------------------------------
// Local Vite Server Launcher (ephemeral free port)
// ---------------------------------------------------------------------------

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 5173;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHttpReady(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch (_) {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Vite server at ${url}`);
}

async function startViteServer() {
  const port = await findFreePort();
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const usePreview = fs.existsSync(path.join(ROOT_DIR, 'dist', 'index.html'));
  const args = usePreview
    ? [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort']
    : [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'];

  const proc = spawn(process.execPath, args, {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const stderrLines = [];
  proc.stderr.on('data', (chunk) => {
    stderrLines.push(chunk.toString());
    if (stderrLines.length > 20) stderrLines.shift();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForHttpReady(baseUrl, 30000);
  } catch (err) {
    proc.kill('SIGTERM');
    throw new Error(`${err.message}\n${stderrLines.join('')}`);
  }

  return { proc, baseUrl, mode: usePreview ? 'preview' : 'dev' };
}

// ---------------------------------------------------------------------------
// Main 4K Master Render Pipeline
// ---------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const totalFrames = Math.max(1, Math.round(opts.duration * opts.fps));
  const shutterLabel =
    opts.subframes > 1 ? `180° shutter (${opts.subframes} linear-HDR subframes)` : 'single-subframe';

  console.log(
    `[render4k] Starting master export: ${opts.width}x${opts.height} @ ${opts.fps}fps, ` +
      `start=${opts.start}s, duration=${opts.duration}s (${totalFrames} frames), ${shutterLabel}, ` +
      `codec=${opts.codec} crf=${opts.crf}`
  );

  // 1. Synthesize deterministic 48kHz / 24-bit stereo WAV master strictly normalized to -1.5 dBFS
  if (!opts.noAudio) {
    console.log(`[render4k] Synthesizing 48kHz/24-bit stereo WAV master -> ${opts.audio}`);
    const audioInfo = generateSoundtrackWav(opts.audio, opts.duration, 48000, opts.start);
    console.log(
      `[render4k] Soundtrack ready (${audioInfo.durationSec}s @ ${audioInfo.sampleRate}Hz ` +
        `${audioInfo.bitDepth}-bit ${audioInfo.codec}, peak ${audioInfo.peakDbfs} dBFS)`
    );
  }

  let serverHandle = null;
  let browser = null;
  let ffmpegProc = null;

  const cleanup = async () => {
    if (ffmpegProc && !ffmpegProc.killed) {
      try {
        ffmpegProc.stdin?.end();
      } catch (_) {}
      try {
        ffmpegProc.kill('SIGTERM');
      } catch (_) {}
    }
    if (browser) {
      try {
        await browser.close();
      } catch (_) {}
      browser = null;
    }
    if (serverHandle?.proc && !serverHandle.proc.killed) {
      try {
        serverHandle.proc.kill('SIGTERM');
      } catch (_) {}
      serverHandle = null;
    }
  };

  const onSignal = async (sig) => {
    console.error(`\n[render4k] Received ${sig}, shutting down cleanly...`);
    await cleanup();
    process.exit(130);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    // 2. Start or connect to Vite server
    let baseUrl = opts.url;
    if (!baseUrl) {
      serverHandle = await startViteServer();
      baseUrl = serverHandle.baseUrl;
      console.log(`[render4k] Vite ${serverHandle.mode} server listening on ${baseUrl}`);
    } else {
      console.log(`[render4k] Connecting to existing server at ${baseUrl}`);
    }

    // 3. Launch headless Chromium with WebGL SwiftShader/ANGLE
    browser = await chromium.launch({
      executablePath: opts.chrome,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-dev-shm-usage'
      ]
    });

    const context = await browser.newContext({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 1
    });
    const page = await context.newPage();

    const pageErrors = [];
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
      console.error(`[render4k][pageerror] ${err.message}`);
    });

    const sep = baseUrl.includes('?') ? '&' : '?';
    const targetUrl = `${baseUrl}${sep}export=1&quality=${encodeURIComponent(opts.quality)}`;
    console.log(`[render4k] Loading ${targetUrl}`);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Wait for world bootstrap readiness
    await page.waitForFunction(() => window.__WORLD_READY__ === true, { timeout: 60000 });
    const capabilities = await page.evaluate(() => ({
      hasDirector: Boolean(window.__WORLD_DIRECTOR__),
      hasSetFrameTime: typeof window.__setFrameTime === 'function',
      hasMotionBlurHook:
        typeof window.__WORLD_RENDER_MOTION_BLUR_FRAME__ === 'function' ||
        typeof window.__WORLD_APP__?.world?.renderMotionBlurFrame === 'function'
    }));

    if (!capabilities.hasDirector) {
      throw new Error('window.__WORLD_DIRECTOR__ was not registered by the application.');
    }

    if (opts.subframes > 1 && !capabilities.hasMotionBlurHook) {
      console.warn(
        '[render4k] WARNING: window.__WORLD_RENDER_MOTION_BLUR_FRAME__ not found; ' +
          'falling back to single-subframe deterministic render.'
      );
    }

    // Lock HUD hidden and pause automatic rAF clock for 100% deterministic stepping
    await page.evaluate(() => {
      window.__WORLD_DIRECTOR__.setHudVisible(false);
      window.__WORLD_DIRECTOR__.pause();
    });

    // 4. Spawn ffmpeg reading raw PNG stream via stdin + muxing 48kHz/24-bit WAV master
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    const ffmpegArgs = buildFfmpegArgs(opts);
    ffmpegProc = spawn('ffmpeg', ffmpegArgs, {
      stdio: ['pipe', 'ignore', 'pipe']
    });

    const ffmpegLog = [];
    ffmpegProc.stderr.on('data', (chunk) => {
      ffmpegLog.push(chunk.toString());
      if (ffmpegLog.length > 40) ffmpegLog.shift();
    });

    const ffmpegExitPromise = new Promise((resolve, reject) => {
      ffmpegProc.on('error', reject);
      ffmpegProc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}\n${ffmpegLog.join('')}`));
      });
    });

    // 5. Step exact deterministic frames (with 180° shutter 4-subframe linear HDR motion blur)
    const tStart = Date.now();
    const shutterStep = 0.5 / opts.fps / opts.subframes;

    for (let frame = 0; frame < totalFrames; frame++) {
      const t0 = opts.start + frame / opts.fps;
      const subTimes =
        opts.subframes > 1
          ? Array.from({ length: opts.subframes }, (_, k) => t0 + k * shutterStep)
          : null;

      await page.evaluate(
        ({ time, subFrameTimes }) =>
          new Promise((resolve) => {
            requestAnimationFrame(() => {
              const setT =
                typeof window.__setFrameTime === 'function'
                  ? window.__setFrameTime
                  : (t) => window.__WORLD_DIRECTOR__.setTime(t);

              if (subFrameTimes && subFrameTimes.length > 1) {
                if (typeof window.__WORLD_RENDER_MOTION_BLUR_FRAME__ === 'function') {
                  window.__WORLD_RENDER_MOTION_BLUR_FRAME__(subFrameTimes);
                } else if (typeof window.__WORLD_APP__?.world?.renderMotionBlurFrame === 'function') {
                  window.__WORLD_APP__.world.renderMotionBlurFrame(subFrameTimes, setT);
                } else {
                  setT(time);
                  if (typeof window.__WORLD_RENDER_FRAME__ === 'function') {
                    window.__WORLD_RENDER_FRAME__();
                  }
                }
              } else {
                setT(time);
                if (typeof window.__WORLD_RENDER_FRAME__ === 'function') {
                  window.__WORLD_RENDER_FRAME__();
                }
              }
              resolve();
            });
          }),
        { time: t0, subFrameTimes: subTimes }
      );

      const pngBuffer = await page.screenshot({ type: 'png' });
      const canContinue = ffmpegProc.stdin.write(pngBuffer);
      if (!canContinue) {
        await once(ffmpegProc.stdin, 'drain');
      }

      if ((frame + 1) % opts.fps === 0 || frame === totalFrames - 1) {
        const elapsedSec = (Date.now() - tStart) / 1000;
        const pct = (((frame + 1) / totalFrames) * 100).toFixed(1);
        const rate = (frame + 1) / Math.max(elapsedSec, 0.001);
        const etaSec = (totalFrames - frame - 1) / Math.max(rate, 0.001);
        console.log(
          `[render4k] Frame ${frame + 1}/${totalFrames} (${pct}%) | t=${t0.toFixed(2)}s | ` +
            `${rate.toFixed(2)} fps | ETA ${etaSec.toFixed(1)}s`
        );
      }
    }

    // Close ffmpeg stdin and await final mux
    ffmpegProc.stdin.end();
    await ffmpegExitPromise;
    ffmpegProc = null;

    const totalSec = ((Date.now() - tStart) / 1000).toFixed(1);
    const stat = fs.statSync(opts.out);
    const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
    console.log(
      `[render4k] Master showcase exported -> ${opts.out} (${sizeMb} MB) in ${totalSec}s ` +
        `(page errors: ${pageErrors.length})`
    );
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    await cleanup();
  }
}

main().catch((err) => {
  console.error(`[render4k] FAILED: ${err?.stack || err}`);
  process.exit(1);
});
