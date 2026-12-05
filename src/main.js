import * as THREE from 'three';
import { CAMERA_DEFAULTS, RENDERER_CONFIG, WORLD_LAYOUT } from './config.js';
import { createWorld } from './world/index.js';
import { initAllAssets } from './adapters/index.js';
import { repairDegenerateNormals } from './adapters/utils.js';
import { createDirector } from './director.js';
import { createAudioEngine } from './audio.js';
import { createUI } from './ui.js';

const BOOT_T0 = performance.now();
const bootTimings = (window.__WORLD_BOOT_TIMINGS__ ||= {});
bootTimings.beforeMain = Math.round(BOOT_T0); // navigation start -> main.js evaluation (module top-level work)
function markBoot(label, since) {
  bootTimings[label] = Math.round(performance.now() - since);
  return performance.now();
}

async function bootstrap() {
  const params = new URLSearchParams(window.location.search);
  const isQA = params.get('qa') === '1';
  const isExport = params.get('export') === '1';
  const isDeterministic = isQA || isExport;
  const quality = params.get('quality') || (isExport ? 'cinema4k' : 'high');

  const container = document.getElementById('app') || document.body;
  const width = window.innerWidth || 1280;
  const height = window.innerHeight || 720;

  const renderer = new THREE.WebGLRenderer({
    antialias: RENDERER_CONFIG.antialias,
    powerPreference: RENDERER_CONFIG.powerPreference,
    preserveDrawingBuffer: isDeterministic
  });
  renderer.setPixelRatio(
    isDeterministic ? 1 : Math.min(window.devicePixelRatio || 1, RENDERER_CONFIG.maxPixelRatio)
  );
  renderer.setSize(width, height, false);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    CAMERA_DEFAULTS.fov,
    width / Math.max(1, height),
    CAMERA_DEFAULTS.near,
    CAMERA_DEFAULTS.far
  );
  // Layer 0 = sky, mountains, terrain, seawalls, viaduct & hero architecture (reflected in mirror lagoon).
  // Layer 1 = shoreline grass/reeds, mist wisps, falling sakura petals & incense smoke (main view only).
  camera.layers.enable(1);

  // 1. Unified grounded world, HDR PMREM lighting rig, mirror lagoon & linear-HDR post pipeline
  let tMark = performance.now();
  const world = createWorld(renderer, scene, camera, {
    quality,
    width,
    height
  });

  // 2. Curated & normalized GitHub 3D hero creations
  const sharedContext = {
    scene,
    renderer,
    camera,
    world,
    layout: WORLD_LAYOUT,
    getGroundHeight: world.getGroundHeight,
    getSharedLightingState: world.getSharedLightingState,
    quality
  };
  tMark = markBoot('world', tMark);
  const assets = await initAllAssets(sharedContext);
  // Zero-length vertex normals shade as NaN (black squares in the planar water reflection).
  const repairedNormals = repairDegenerateNormals(scene);
  if (repairedNormals) console.info(`[world] repaired ${repairedNormals} degenerate vertex normals`);
  tMark = markBoot('heroes', tMark);

  // 3. C2-continuous cinematic tour & interactive explorer director
  const director = createDirector({
    camera,
    renderer,
    domElement: renderer.domElement,
    world,
    assets,
    layout: WORLD_LAYOUT
  });

  // 4. Adaptive procedural Web Audio soundscape
  const audio = createAudioEngine({ layout: WORLD_LAYOUT });

  // 5. Minimal toggleable cinema HUD (hidden automatically in QA / export mode)
  const ui = createUI({
    container,
    director,
    audio,
    layout: WORLD_LAYOUT
  });
  if (isDeterministic) {
    ui.setVisible(false);
  }

  // Ensure director's global QA/export hook can also toggle HUD cleanly
  if (window.__WORLD_DIRECTOR__) {
    const prevSetHud = window.__WORLD_DIRECTOR__.setHudVisible;
    window.__WORLD_DIRECTOR__.setHudVisible = (visible) => {
      ui.setVisible(Boolean(visible));
      if (typeof prevSetHud === 'function') prevSetHud(Boolean(visible));
    };
  }

  // Strict deterministic frame clock & linear-space 180° shutter motion-blur hooks
  function setFrameTime(t) {
    director.setTime(t);
  }
  window.__setFrameTime = setFrameTime;

  // Synchronous deterministic render helper for QA & 4K export
  function renderFrame() {
    world.composer.render();
  }
  function renderMotionBlurFrame(subframeTimes) {
    if (
      Array.isArray(subframeTimes) &&
      subframeTimes.length > 1 &&
      typeof world.renderMotionBlurFrame === 'function'
    ) {
      world.renderMotionBlurFrame(subframeTimes, setFrameTime);
    } else {
      if (Array.isArray(subframeTimes) && subframeTimes.length > 0) {
        setFrameTime(subframeTimes[0]);
      }
      world.composer.render();
    }
  }
  window.__WORLD_RENDER_FRAME__ = renderFrame;
  window.__WORLD_RENDER_MOTION_BLUR_FRAME__ = renderMotionBlurFrame;
  window.__WORLD_APP__ = {
    THREE,
    renderer,
    scene,
    camera,
    world,
    assets,
    director,
    audio,
    ui
  };

  // Resize listener
  function handleResize() {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    renderer.setPixelRatio(
      isDeterministic ? 1 : Math.min(window.devicePixelRatio || 1, RENDERER_CONFIG.maxPixelRatio)
    );
    world.resize(w, h);
    if (typeof director.resize === 'function') director.resize(w, h);
  }
  window.addEventListener('resize', handleResize);

  tMark = markBoot('director+audio+ui', tMark);
  // Initialize exact frame 0
  director.setTime(0);
  renderFrame();
  tMark = markBoot('firstFrame', tMark);
  bootTimings.total = Math.round(performance.now() - BOOT_T0);

  if (isDeterministic) {
    director.pause();
  }

  // Mark ready after initial shader compile & first render
  window.__WORLD_READY__ = true;

  let rafId = 0;
  let lastNow = performance.now();

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    if (!isDeterministic) {
      director.update(dt);
      const state = director.getState();
      audio.update(dt, state);
      ui.update(state);
      renderFrame();
    }
  }

  if (!isDeterministic) {
    rafId = requestAnimationFrame(tick);
  }

  window.addEventListener('beforeunload', () => {
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('resize', handleResize);
    ui.dispose();
    audio.dispose();
    director.dispose();
    for (const asset of assets) {
      if (asset && typeof asset.dispose === 'function') asset.dispose();
    }
    world.dispose();
    renderer.dispose();
  });
}

bootstrap().catch((err) => {
  console.error('[World Continuum] Fatal bootstrap error:', err);
  window.__WORLD_ERROR__ = String(err?.stack || err);
});
