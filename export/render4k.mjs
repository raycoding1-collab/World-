import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { once } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { generateSoundtrackWav, MASTER_DURATION_SEC } from './render_audio.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DEFAULT_MASTER_AUDIO = path.join(ROOT_DIR, 'audio', 'master_soundtrack.wav');
const FALLBACK_AUDIO = path.join(ROOT_DIR, 'export', 'soundtrack.wav');

// ---------------------------------------------------------------------------
// Chromium Auto-Detection
// ---------------------------------------------------------------------------

function resolveChromePath(explicitPath) {
  if (explicitPath) return explicitPath;
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/opt/pw-browsers/chromium'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '/usr/bin/google-chrome';
}

// ---------------------------------------------------------------------------
// CLI Argument Parsing
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  let explicitWidth = false;
  let explicitHeight = false;
  let explicitSubframes = false;
  let explicitCodec = false;
  let explicitPreset = false;
  let explicitCrf = false;
  let explicitQuality = false;
  let explicitWorkers = false;

  const opts = {
    width: 3840,
    height: 1608,
    fps: 24,
    start: 0,
    duration: MASTER_DURATION_SEC, // 90.0s = 2,160 frames @ 24 fps
    subframes: 4, // 4 sub-frames across 180° shutter averaged in linear HDR space
    codec: 'h265', // 10-bit libx265 yuv420p10le archival master
    preset: 'medium',
    crf: 14,
    preview: false,
    dualMaster: false,
    noAudio: false,
    workers: 1,
    out: path.join(ROOT_DIR, 'export', 'world_master_4k.mp4'),
    audio: DEFAULT_MASTER_AUDIO,
    url: null,
    chrome: null,
    quality: 'cinema4k',
    cut: null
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
      explicitSubframes = true;
      i++;
    } else if (arg === '--codec' && next) {
      opts.codec = String(next).toLowerCase();
      explicitCodec = true;
      i++;
    } else if (arg === '--preset' && next) {
      opts.preset = String(next);
      explicitPreset = true;
      i++;
    } else if (arg === '--crf' && next) {
      opts.crf = Number(next);
      explicitCrf = true;
      i++;
    } else if (arg === '--workers' && next) {
      opts.workers = Number(next);
      explicitWorkers = true;
      i++;
    } else if (arg === '--no-audio') {
      opts.noAudio = true;
    } else if (arg === '--preview') {
      opts.preview = true;
    } else if (arg === '--dual-master') {
      opts.dualMaster = true;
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
    } else if (arg === '--cut' && next) {
      opts.cut = String(next);
      i++;
    } else if (arg === '--quality' && next) {
      opts.quality = next;
      explicitQuality = true;
      i++;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`
Usage: node export/render4k.mjs [options]

Modes:
  --preview           Fast Pre-Flight Preview (1280x536 @ 24fps, 1 subframe, H.264 CRF 18,
                      BT.709 +faststart, 48kHz AAC 320k, full WebGL/console telemetry)
  --dual-master       Single-pass 4K Dual Master output (3840x1608 @ 24fps, 4 linear-HDR
                      180-deg shutter subframes) encoding BOTH:
                        1) <base>_hevc10.mp4 (10-bit libx265 yuv420p10le, CRF 14, slow, BT.709)
                        2) <base>_h264.mp4   (8-bit libx264 yuv420p, CRF 16, slow, BT.709)

Options:
  --width <px>        Frame width (default: 3840, or 1280 with --preview)
  --height <px>       Frame height (default: 1608, or 536 with --preview)
  --fps <n>           Framerate (default: 24)
  --start <sec>       Start timestamp in seconds (default: 0)
  --duration <sec>    Clip/master duration in seconds (default: 90)
  --subframes <n>     180-deg shutter linear-HDR subframes (default: 4, or 1 with --preview)
  --workers <n>       Parallel headless browser shard workers (default: 1, or auto-safe 2 in preview)
  --codec <name>      Video codec for single-output mode: h265 (default) or h264
  --preset <name>     Encoder preset (default: slow for --dual-master, medium otherwise)
  --crf <n>           CRF quality (default: 14 h265, 16 h264, 18 preview)
  --audio <path>      Input WAV path (default: audio/master_soundtrack.wav; falls back to
                      export/render_audio.mjs only if file does not exist)
  --no-audio          Video-only output (for segmented cloud/CI renders)
  --out <path>        Output video path (default: export/world_master_4k.mp4)
  --url <http://...>  Connect to existing server URL instead of spawning Vite
  --chrome <path>     Chromium executable path (auto-detected if omitted)
  --quality <preset>  Quality preset query param (default: cinema4k, or high with --preview)
  --cut <name>        Alternate cut query param, e.g. reels (9:16 shots, src/reels_cut.json)
`);
      process.exit(0);
    }
  }

  if (opts.preview) {
    if (!explicitWidth) opts.width = 1280;
    if (!explicitHeight) opts.height = 536;
    if (!explicitSubframes) opts.subframes = 1;
    if (!explicitCodec) opts.codec = 'h264';
    if (!explicitCrf) opts.crf = 18;
    if (!explicitPreset) opts.preset = 'medium';
    if (!explicitQuality) opts.quality = 'high';
  }

  if (opts.dualMaster) {
    if (!explicitPreset) opts.preset = 'slow';
  } else if (!explicitCrf && (opts.codec === 'h264' || opts.codec === 'libx264')) {
    opts.crf = 16;
  }

  // Enforce even dimensions for 4:2:0 chroma subsampling
  opts.width = Math.max(2, Math.round(opts.width / 2) * 2);
  opts.height = Math.max(2, Math.round(opts.height / 2) * 2);
  opts.fps = Math.max(1, Number(opts.fps) || 24);
  opts.start = Math.max(0, Number(opts.start) || 0);
  opts.duration = Math.max(1 / opts.fps, Number(opts.duration) || MASTER_DURATION_SEC);
  opts.subframes = Math.max(1, Math.floor(Number(opts.subframes) || 1));

  const totalFrames = Math.max(1, Math.round(opts.duration * opts.fps));
  const cpuCount = Math.max(1, os.cpus()?.length || 1);
  if (!explicitWorkers) {
    // Auto-safe parallel sharding for longer preview renders; single worker for tiny clips
    opts.workers = opts.preview && totalFrames >= 48 ? Math.min(2, cpuCount) : 1;
  }
  opts.workers = Math.max(1, Math.min(Math.floor(opts.workers) || 1, totalFrames));
  opts.chrome = resolveChromePath(opts.chrome);

  return opts;
}

// ---------------------------------------------------------------------------
// Output Path Derivation (Single vs Dual Master)
// ---------------------------------------------------------------------------

function resolveOutputPaths(opts) {
  if (!opts.dualMaster) {
    return {
      primary: opts.out,
      telemetryPath: `${opts.out}.telemetry.json`,
      outputs: [{ label: opts.codec === 'h264' ? 'h264' : 'hevc10', path: opts.out }]
    };
  }
  const dir = path.dirname(opts.out);
  const ext = path.extname(opts.out) || '.mp4';
  const base = path.basename(opts.out, ext).replace(/_(hevc10|h264)$/i, '');
  const hevcPath = path.join(dir, `${base}_hevc10${ext}`);
  const h264Path = path.join(dir, `${base}_h264${ext}`);
  return {
    primary: hevcPath,
    hevcPath,
    h264Path,
    telemetryPath: `${opts.out}.telemetry.json`,
    outputs: [
      { label: 'archival_hevc10', path: hevcPath },
      { label: 'universal_h264', path: h264Path }
    ]
  };
}

// ---------------------------------------------------------------------------
// FFmpeg Master Argument Builders (BT.709 + Dual Master + 48kHz AAC 320k)
// ---------------------------------------------------------------------------

function buildVideoCodecArgs(kind, preset, crf) {
  if (kind === 'h264') {
    return [
      '-c:v', 'libx264',
      '-preset', preset,
      '-crf', String(crf),
      '-pix_fmt', 'yuv420p',
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-colorspace', 'bt709',
      '-color_range', 'tv'
    ];
  }
  return [
    '-c:v', 'libx265',
    '-preset', preset,
    '-crf', String(crf),
    '-pix_fmt', 'yuv420p10le',
    '-tag:v', 'hvc1',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
    '-colorspace', 'bt709',
    '-color_range', 'tv',
    '-x265-params', 'log-level=warning:colorprim=bt709:transfer=bt709:colormatrix=bt709'
  ];
}

function buildAudioOutputArgs(outPath, noAudio) {
  if (noAudio) return ['-an'];
  const isMov = outPath.toLowerCase().endsWith('.mov');
  return isMov
    ? ['-c:a', 'pcm_s24le', '-ar', '48000', '-shortest']
    : ['-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-movflags', '+faststart', '-shortest'];
}

function buildInputArgs(opts, videoInputMode, concatListPath, resolvedAudio) {
  const args = ['-y'];
  if (videoInputMode === 'pipe') {
    args.push('-f', 'image2pipe', '-vcodec', 'png', '-framerate', String(opts.fps), '-i', 'pipe:0');
  } else {
    args.push('-f', 'concat', '-safe', '0', '-i', concatListPath);
  }

  if (!opts.noAudio && resolvedAudio) {
    // If slicing a pre-existing full-length WAV, seek sample-accurately to opts.start
    if (resolvedAudio.needsTrim && (opts.start > 0 || opts.duration < MASTER_DURATION_SEC - 1e-3)) {
      args.push('-ss', String(opts.start), '-t', String(opts.duration));
    }
    args.push('-i', resolvedAudio.path);
  }
  return args;
}

function buildFinalFfmpegArgs(opts, outPaths, resolvedAudio, videoInputMode = 'pipe', concatListPath = null) {
  const args = buildInputArgs(opts, videoInputMode, concatListPath, resolvedAudio);
  const hasAudio = !opts.noAudio && Boolean(resolvedAudio);
  const mapArgs = hasAudio ? ['-map', '0:v:0', '-map', '1:a:0'] : ['-map', '0:v:0'];

  if (opts.dualMaster) {
    // Single FFmpeg invocation encoding BOTH 10-bit H.265 Archival & 8-bit H.264 Universal masters
    args.push(
      ...mapArgs,
      '-r', String(opts.fps),
      ...buildVideoCodecArgs('h265', opts.preset || 'slow', 14),
      ...buildAudioOutputArgs(outPaths.hevcPath, !hasAudio),
      outPaths.hevcPath,

      ...mapArgs,
      '-r', String(opts.fps),
      ...buildVideoCodecArgs('h264', opts.preset || 'slow', 16),
      ...buildAudioOutputArgs(outPaths.h264Path, !hasAudio),
      outPaths.h264Path
    );
    return args;
  }

  const useH264 = opts.codec === 'h264' || opts.codec === 'libx264';
  args.push(
    ...mapArgs,
    '-r', String(opts.fps),
    ...buildVideoCodecArgs(useH264 ? 'h264' : 'h265', opts.preset, opts.crf),
    ...buildAudioOutputArgs(outPaths.primary, !hasAudio),
    ...(opts.noAudio && !outPaths.primary.toLowerCase().endsWith('.mov') ? ['-movflags', '+faststart'] : []),
    outPaths.primary
  );
  return args;
}

// ---------------------------------------------------------------------------
// FFprobe Verification Helper (duration, 24.000 fps, stream sync, 0 drops)
// ---------------------------------------------------------------------------

function probeOutputVideo(videoPath, expectedFrames, expectedFps, expectedDuration, expectAudio) {
  const raw = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', videoPath],
    { encoding: 'utf8' }
  );
  const data = JSON.parse(raw);
  const streams = data.streams || [];
  const vStream = streams.find((s) => s.codec_type === 'video');
  const aStream = streams.find((s) => s.codec_type === 'audio');
  if (!vStream) {
    throw new Error(`ffprobe found no video stream in ${videoPath}`);
  }

  const parseRate = (rateStr) => {
    if (!rateStr) return 0;
    const [num, den] = String(rateStr).split('/').map(Number);
    return den ? num / den : Number(num) || 0;
  };

  const avgFps = parseRate(vStream.avg_frame_rate);
  const rFps = parseRate(vStream.r_frame_rate);
  const nbFrames = Number(vStream.nb_frames || 0);
  const vDuration = Number(vStream.duration || data.format?.duration || 0);
  const aDuration = aStream ? Number(aStream.duration || 0) : null;
  const droppedFrames = nbFrames > 0 ? Math.max(0, expectedFrames - nbFrames) : 0;
  const syncDeltaSec = aDuration !== null ? Math.abs(vDuration - aDuration) : 0;

  const fpsOk = Math.abs(avgFps - expectedFps) < 0.02;
  const framesOk = nbFrames === 0 ? Math.abs(vDuration - expectedDuration) < 0.12 : nbFrames === expectedFrames;
  const audioOk = !expectAudio || (Boolean(aStream) && syncDeltaSec <= 0.15);
  const stat = fs.statSync(videoPath);

  return {
    file: videoPath,
    sizeBytes: stat.size,
    sizeMb: +(stat.size / (1024 * 1024)).toFixed(2),
    width: Number(vStream.width),
    height: Number(vStream.height),
    codec: vStream.codec_name,
    pixFmt: vStream.pix_fmt,
    colorSpace: vStream.color_space || null,
    colorTransfer: vStream.color_transfer || null,
    colorPrimaries: vStream.color_primaries || null,
    avgFrameRate: vStream.avg_frame_rate,
    rFrameRate: vStream.r_frame_rate,
    avgFps: +avgFps.toFixed(3),
    rFps: +rFps.toFixed(3),
    nbFrames,
    expectedFrames,
    droppedFrames,
    durationSec: +vDuration.toFixed(3),
    audioCodec: aStream?.codec_name || null,
    audioSampleRate: aStream ? Number(aStream.sample_rate) : null,
    audioDurationSec: aDuration !== null ? +aDuration.toFixed(3) : null,
    avSyncDeltaSec: +syncDeltaSec.toFixed(4),
    verified: Boolean(fpsOk && framesOk && audioOk && droppedFrames === 0)
  };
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
// FFmpeg Subprocess Spawner
// ---------------------------------------------------------------------------

function spawnFfmpeg(args) {
  const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  const stderrLog = [];
  proc.stderr.on('data', (chunk) => {
    stderrLog.push(chunk.toString());
    if (stderrLog.length > 60) stderrLog.shift();
  });
  const exitPromise = new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}\n${stderrLog.join('')}`));
    });
  });
  return { proc, exitPromise, getLog: () => stderrLog.join('') };
}

// ---------------------------------------------------------------------------
// Browser Worker: Renders Contiguous Frame Shard & Audits Every Frame
// ---------------------------------------------------------------------------

async function runBrowserWorker({
  workerId,
  baseUrl,
  opts,
  frameStart,
  frameEnd,
  totalFrames,
  onFramePng,
  onProgress
}) {
  const browser = await chromium.launch({
    executablePath: opts.chrome,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--disable-dev-shm-usage'
    ]
  });

  const pageErrors = [];
  const consoleErrors = [];
  const webglErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 1
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => {
      const msg = err?.message || String(err);
      pageErrors.push({ workerId, message: msg });
      console.error(`[render4k][w${workerId}][pageerror] ${msg}`);
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        consoleErrors.push({ workerId, message: text });
        console.error(`[render4k][w${workerId}][console.error] ${text}`);
      }
    });

    const sep = baseUrl.includes('?') ? '&' : '?';
    const cutParam = opts.cut ? `&cut=${encodeURIComponent(opts.cut)}` : '';
    const targetUrl = `${baseUrl}${sep}export=1&quality=${encodeURIComponent(opts.quality)}${cutParam}`;
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(
      () => window.__WORLD_READY__ === true || Boolean(window.__WORLD_ERROR__),
      null,
      { timeout: 600000 }
    );

    const bootErr = await page.evaluate(() => window.__WORLD_ERROR__ || null);
    if (bootErr) {
      throw new Error(`World bootstrap failed in worker ${workerId}: ${bootErr}`);
    }

    const capabilities = await page.evaluate(() => {
      const hudNodes = document.querySelectorAll('.cl-hud-root').length;
      return {
        hasDirector: Boolean(window.__WORLD_DIRECTOR__),
        hasSetFrameTime: typeof window.__setFrameTime === 'function',
        hasMotionBlurHook:
          typeof window.__WORLD_RENDER_MOTION_BLUR_FRAME__ === 'function' ||
          typeof window.__WORLD_APP__?.world?.renderMotionBlurFrame === 'function',
        hudNodes
      };
    });

    if (!capabilities.hasDirector) {
      throw new Error('window.__WORLD_DIRECTOR__ was not registered by the application.');
    }
    if (capabilities.hudNodes > 0) {
      console.warn(`[render4k][w${workerId}] Found ${capabilities.hudNodes} HUD DOM nodes; forcing hidden.`);
    }
    if (opts.subframes > 1 && !capabilities.hasMotionBlurHook && workerId === 0) {
      console.warn(
        '[render4k] WARNING: window.__WORLD_RENDER_MOTION_BLUR_FRAME__ not found; ' +
          'falling back to single-subframe deterministic render.'
      );
    }

    // Lock HUD hidden and pause automatic rAF clock for 100% deterministic stepping
    await page.evaluate(() => {
      window.__WORLD_DIRECTOR__.setHudVisible(false);
      window.__WORLD_DIRECTOR__.pause();
      // Clear any pre-render GL status flags before frame stepping
      const gl = window.__WORLD_APP__?.renderer?.getContext?.();
      if (gl) {
        while (gl.getError() !== gl.NO_ERROR) {}
      }
    });

    const shutterStep = 0.5 / opts.fps / opts.subframes;

    for (let frame = frameStart; frame < frameEnd; frame++) {
      const t0 = opts.start + frame / opts.fps;
      const subTimes =
        opts.subframes > 1
          ? Array.from({ length: opts.subframes }, (_, k) => t0 + k * shutterStep)
          : null;

      const frameResult = await page.evaluate(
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

              const renderer = window.__WORLD_APP__?.renderer;
              const gl = renderer?.getContext?.();
              if (!gl) {
                resolve({ glCode: -1, b64: null });
                return;
              }
              gl.finish();
              const glCode = gl.getError();
              const canvas = renderer.domElement;
              const dataUrl = canvas ? canvas.toDataURL('image/png') : null;
              const b64 = dataUrl ? dataUrl.slice('data:image/png;base64,'.length) : null;
              resolve({ glCode, b64 });
            });
          }),
        { time: t0, subFrameTimes: subTimes }
      );

      if (frameResult.glCode !== 0) {
        const entry = { workerId, frame, time: +t0.toFixed(4), glErrorCode: frameResult.glCode };
        webglErrors.push(entry);
        console.error(
          `[render4k][w${workerId}][webgl-error] frame=${frame} t=${t0.toFixed(3)}s glError=${frameResult.glCode}`
        );
      }

      const pngBuffer = frameResult.b64
        ? Buffer.from(frameResult.b64, 'base64')
        : await page.screenshot({ type: 'png', timeout: 120000 });
      await onFramePng(pngBuffer, frame, t0);
      if (onProgress) onProgress(frame, t0, totalFrames);
    }

    return {
      workerId,
      framesRendered: frameEnd - frameStart,
      pageErrors,
      consoleErrors,
      webglErrors,
      hudNodes: capabilities.hudNodes
    };
  } finally {
    try {
      await browser.close();
    } catch (_) {}
  }
}

// ---------------------------------------------------------------------------
// Resolve Audio Source (prefer audio/master_soundtrack.wav; fallback to synth)
// ---------------------------------------------------------------------------

function resolveAudioInput(opts) {
  if (opts.noAudio) {
    return null;
  }

  if (fs.existsSync(opts.audio)) {
    const stat = fs.statSync(opts.audio);
    console.log(
      `[render4k] Using master soundtrack -> ${opts.audio} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`
    );
    return {
      path: opts.audio,
      source: 'existing_master_wav',
      needsTrim: true
    };
  }

  const synthTarget = opts.audio === DEFAULT_MASTER_AUDIO ? FALLBACK_AUDIO : opts.audio;
  console.warn(
    `[render4k] Master soundtrack not found at ${opts.audio}; falling back to export/render_audio.mjs -> ${synthTarget}`
  );
  const audioInfo = generateSoundtrackWav(synthTarget, opts.duration, 48000, opts.start);
  console.log(
    `[render4k] Fallback soundtrack synthesized (${audioInfo.durationSec}s @ ${audioInfo.sampleRate}Hz ` +
      `${audioInfo.bitDepth}-bit ${audioInfo.codec}, peak ${audioInfo.peakDbfs} dBFS)`
  );
  return {
    path: synthTarget,
    source: 'fallback_render_audio_mjs',
    needsTrim: false
  };
}

// ---------------------------------------------------------------------------
// Main 4K Dual-Master & Fast Preview Export Pipeline
// ---------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outPaths = resolveOutputPaths(opts);
  const totalFrames = Math.max(1, Math.round(opts.duration * opts.fps));
  const modeLabel = opts.dualMaster ? 'DUAL-MASTER-4K' : opts.preview ? 'PREVIEW' : 'SINGLE-MASTER';
  const shutterLabel =
    opts.subframes > 1 ? `180° shutter (${opts.subframes} linear-HDR subframes)` : 'single-subframe';

  console.log(
    `[render4k] Starting ${modeLabel} export: ${opts.width}x${opts.height} @ ${opts.fps}fps, ` +
      `start=${opts.start}s, duration=${opts.duration}s (${totalFrames} frames), ${shutterLabel}, ` +
      `workers=${opts.workers}, quality=${opts.quality}`
  );

  // 1. Resolve audio master (audio/master_soundtrack.wav with fallback)
  const resolvedAudio = resolveAudioInput(opts);

  let serverHandle = null;
  const activeFfmpegProcs = new Set();
  let shardDir = null;

  const cleanup = async () => {
    for (const proc of activeFfmpegProcs) {
      if (proc && !proc.killed) {
        try {
          proc.stdin?.end();
        } catch (_) {}
        try {
          proc.kill('SIGTERM');
        } catch (_) {}
      }
    }
    activeFfmpegProcs.clear();

    if (serverHandle?.proc && !serverHandle.proc.killed) {
      try {
        serverHandle.proc.kill('SIGTERM');
      } catch (_) {}
      serverHandle = null;
    }

    if (shardDir && fs.existsSync(shardDir)) {
      try {
        fs.rmSync(shardDir, { recursive: true, force: true });
      } catch (_) {}
    }
  };

  const onSignal = async (sig) => {
    console.error(`\n[render4k] Received ${sig}, shutting down cleanly...`);
    await cleanup();
    process.exit(130);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  const tStart = Date.now();
  let completedFrames = 0;

  const reportProgress = (_frame, t0) => {
    completedFrames++;
    if (completedFrames % opts.fps === 0 || completedFrames === totalFrames) {
      const elapsedSec = (Date.now() - tStart) / 1000;
      const pct = ((completedFrames / totalFrames) * 100).toFixed(1);
      const rate = completedFrames / Math.max(elapsedSec, 0.001);
      const etaSec = (totalFrames - completedFrames) / Math.max(rate, 0.001);
      console.log(
        `[render4k] Frame ${completedFrames}/${totalFrames} (${pct}%) | t=${t0.toFixed(2)}s | ` +
          `${rate.toFixed(2)} fps | ETA ${etaSec.toFixed(1)}s`
      );
    }
  };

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

    for (const o of outPaths.outputs) {
      fs.mkdirSync(path.dirname(o.path), { recursive: true });
    }

    let workerReports = [];

    if (opts.workers === 1) {
      // Single-worker streaming path: pipe PNG frames directly to FFmpeg (ZERO temp shard files!)
      const ffmpegArgs = buildFinalFfmpegArgs(opts, outPaths, resolvedAudio, 'pipe', null);
      const ff = spawnFfmpeg(ffmpegArgs);
      activeFfmpegProcs.add(ff.proc);

      const report = await runBrowserWorker({
        workerId: 0,
        baseUrl,
        opts,
        frameStart: 0,
        frameEnd: totalFrames,
        totalFrames,
        onFramePng: async (pngBuffer) => {
          const ok = ff.proc.stdin.write(pngBuffer);
          if (!ok) await once(ff.proc.stdin, 'drain');
        },
        onProgress: reportProgress
      });
      workerReports.push(report);

      ff.proc.stdin.end();
      await ff.exitPromise;
      activeFfmpegProcs.delete(ff.proc);
    } else {
      // Multi-worker parallel sharding: each browser renders a contiguous frame slice into
      // a bit-exact lossless PNG .mkv shard (-c:v copy, zero transcode overhead), then one
      // final FFmpeg concat+encode+mux pass builds the output(s)!
      shardDir = fs.mkdtempSync(path.join(path.dirname(outPaths.primary), '.render4k-shards-'));
      const basePerWorker = Math.floor(totalFrames / opts.workers);
      const remainder = totalFrames % opts.workers;

      const shardTasks = [];
      let cursor = 0;
      for (let w = 0; w < opts.workers; w++) {
        const count = basePerWorker + (w < remainder ? 1 : 0);
        const startF = cursor;
        const endF = cursor + count;
        cursor = endF;
        const shardPath = path.join(shardDir, `shard_${String(w).padStart(2, '0')}.mkv`);
        shardTasks.push({ workerId: w, startF, endF, shardPath });
      }

      console.log(
        `[render4k] Launching ${opts.workers} parallel Chromium workers: ` +
          shardTasks.map((s) => `w${s.workerId}[${s.startF}..${s.endF - 1}]`).join(', ')
      );

      workerReports = await Promise.all(
        shardTasks.map(async (shard) => {
          const shardFfmpeg = spawnFfmpeg([
            '-y',
            '-f', 'image2pipe',
            '-vcodec', 'png',
            '-framerate', String(opts.fps),
            '-i', 'pipe:0',
            '-c:v', 'copy',
            shard.shardPath
          ]);
          activeFfmpegProcs.add(shardFfmpeg.proc);

          const report = await runBrowserWorker({
            workerId: shard.workerId,
            baseUrl,
            opts,
            frameStart: shard.startF,
            frameEnd: shard.endF,
            totalFrames,
            onFramePng: async (pngBuffer) => {
              const ok = shardFfmpeg.proc.stdin.write(pngBuffer);
              if (!ok) await once(shardFfmpeg.proc.stdin, 'drain');
            },
            onProgress: reportProgress
          });

          shardFfmpeg.proc.stdin.end();
          await shardFfmpeg.exitPromise;
          activeFfmpegProcs.delete(shardFfmpeg.proc);
          return report;
        })
      );

      // Write FFmpeg concat demuxer list and run single final encode+mux pass
      const concatListPath = path.join(shardDir, 'shards.txt');
      const concatBody = shardTasks
        .map((s) => `file '${s.shardPath.replace(/'/g, "'\\''")}'`)
        .join('\n');
      fs.writeFileSync(concatListPath, `${concatBody}\n`, 'utf8');

      console.log(`[render4k] Concatenating ${shardTasks.length} lossless shards -> final encode & mux...`);
      const finalArgs = buildFinalFfmpegArgs(opts, outPaths, resolvedAudio, 'concat', concatListPath);
      const finalFf = spawnFfmpeg(finalArgs);
      activeFfmpegProcs.add(finalFf.proc);
      finalFf.proc.stdin.end();
      await finalFf.exitPromise;
      activeFfmpegProcs.delete(finalFf.proc);
    }

    // 3. Verify every output file with ffprobe (duration, 24.000 fps, stream sync, 0 dropped frames)
    const probes = outPaths.outputs.map((o) => {
      const p = probeOutputVideo(o.path, totalFrames, opts.fps, opts.duration, !opts.noAudio);
      return { label: o.label, ...p };
    });

    const elapsedSec = +((Date.now() - tStart) / 1000).toFixed(2);
    const pageErrors = workerReports.flatMap((r) => r.pageErrors);
    const consoleErrors = workerReports.flatMap((r) => r.consoleErrors);
    const webglErrors = workerReports.flatMap((r) => r.webglErrors);
    const hudNodes = workerReports.reduce((acc, r) => acc + (r.hudNodes || 0), 0);
    const totalErrorCount = pageErrors.length + consoleErrors.length + webglErrors.length;
    const allProbesVerified = probes.every((p) => p.verified);

    // 4. Write deterministic telemetry sidecar JSON
    const telemetry = {
      mode: modeLabel,
      timestamp: new Date().toISOString(),
      config: {
        width: opts.width,
        height: opts.height,
        fps: opts.fps,
        startSec: opts.start,
        durationSec: opts.duration,
        totalFrames,
        subframes: opts.subframes,
        workers: opts.workers,
        quality: opts.quality,
        dualMaster: opts.dualMaster,
        noAudio: opts.noAudio,
        audioPath: resolvedAudio?.path || null,
        audioSource: resolvedAudio?.source || 'none'
      },
      timing: {
        elapsedSec,
        avgRenderFps: +(totalFrames / Math.max(elapsedSec, 0.001)).toFixed(2)
      },
      errors: {
        pageErrorCount: pageErrors.length,
        consoleErrorCount: consoleErrors.length,
        webglErrorCount: webglErrors.length,
        totalErrorCount,
        hudDomNodesDetected: hudNodes,
        pageErrors: pageErrors.slice(0, 20),
        consoleErrors: consoleErrors.slice(0, 20),
        webglErrors: webglErrors.slice(0, 20)
      },
      outputs: probes,
      passed: totalErrorCount === 0 && allProbesVerified && hudNodes === 0
    };

    fs.writeFileSync(outPaths.telemetryPath, JSON.stringify(telemetry, null, 2), 'utf8');

    for (const p of probes) {
      console.log(
        `[render4k] Output [${p.label}] -> ${p.file} (${p.sizeMb} MB) | ` +
          `${p.width}x${p.height} ${p.codec}/${p.pixFmt} @ ${p.avgFps}fps | ` +
          `frames=${p.nbFrames}/${p.expectedFrames} (dropped=${p.droppedFrames}) | ` +
          `dur=${p.durationSec}s | audio=${p.audioCodec || 'none'}@${p.audioSampleRate || 0}Hz | ` +
          `ffprobe=${p.verified ? 'OK' : 'FAILED'}`
      );
    }
    console.log(
      `[render4k] Telemetry -> ${outPaths.telemetryPath} | elapsed=${elapsedSec}s | ` +
        `errors: page=${pageErrors.length}, console=${consoleErrors.length}, webgl=${webglErrors.length}, hudNodes=${hudNodes}`
    );

    if (totalErrorCount > 0) {
      throw new Error(
        `Render failed telemetry gate: ${totalErrorCount} runtime error(s) ` +
          `(page=${pageErrors.length}, console=${consoleErrors.length}, webgl=${webglErrors.length}). ` +
          `See ${outPaths.telemetryPath}`
      );
    }
    if (!allProbesVerified) {
      throw new Error(`Render failed ffprobe stream verification. See ${outPaths.telemetryPath}`);
    }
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
