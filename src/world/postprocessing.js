import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { POST_CONFIG, RENDERER_CONFIG } from '../config.js';
import { PostGradeShader } from '../shaders/postGradeShader.js';

/**
 * Pass 0 of EffectComposer: renders the half-resolution linear-HDR planar water reflection
 * immediately before RenderPass on every composer.render() call (live, QA, and 4K export).
 */
class PlanarReflectionPass extends Pass {
  constructor(waterReflection, scene, camera) {
    super();
    this.waterReflection = waterReflection;
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
  }

  render(renderer) {
    if (this.waterReflection) {
      this.waterReflection.render(renderer, this.scene, this.camera);
    }
  }
}

/**
 * Internal blit pass used strictly during linear-HDR multi-subframe 180° shutter motion blur.
 * Copies the accumulated linear HalfFloat HDR texture into EffectComposer's readBuffer
 * so UnrealBloomPass -> OutputPass (ACES) -> PostGradeShader execute ONCE on the blurred HDR frame.
 */
class AccumBlitPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.enabled = false;
    this.material = new THREE.ShaderMaterial({
      name: 'LinearHDRAccumBlitMat',
      uniforms: {
        tAccum: { value: null }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tAccum;
        void main() {
          gl_FragColor = texture2D(tAccum, vUv);
        }
      `,
      depthTest: false,
      depthWrite: false
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  render(renderer, writeBuffer, readBuffer) {
    const prevRT = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clear();
    this.fsQuad.render(renderer);
    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevRT);
  }

  dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

export function createPostProcessing(renderer, scene, camera, options = {}) {
  const width = options.width || (typeof window !== 'undefined' ? window.innerWidth : 1920);
  const height = options.height || (typeof window !== 'undefined' ? window.innerHeight : 1080);
  const waterReflection = options.waterReflection || null;
  const pixelRatio = Math.min(
    renderer.getPixelRatio ? renderer.getPixelRatio() : 1,
    RENDERER_CONFIG.maxPixelRatio
  );

  // Ensure linear HDR HalfFloat render target so UnrealBloomPass threshold (>1.45) works faithfully
  const isWebGL2 = renderer.capabilities && renderer.capabilities.isWebGL2;
  const requestedSamples = options.msaaSamples ?? POST_CONFIG.msaaSamples;
  const maxSamples = isWebGL2 ? Math.min(requestedSamples, renderer.capabilities.maxSamples || 4) : 0;

  const rtW = Math.max(1, Math.floor(width * pixelRatio));
  const rtH = Math.max(1, Math.floor(height * pixelRatio));

  const renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    samples: maxSamples
  });
  renderTarget.texture.name = 'ContinuumHDRTarget';

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  // 0. Half-resolution linear-HDR planar water reflection pass (auto-fresh every frame!)
  const reflectionPass = new PlanarReflectionPass(waterReflection, scene, camera);
  composer.addPass(reflectionPass);

  // 1. Scene linear HDR render pass
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // 1b. Optional linear-HDR motion-blur accumulator blit pass (enabled only during renderMotionBlurFrame)
  const accumBlitPass = new AccumBlitPass();
  composer.addPass(accumBlitPass);

  // 2. Restrained HDR bloom (strictly > 1.45 linear — sun disc, lantern fireboxes, warm bollards)
  // 1c. Firefly guard: a single sub-pixel specular sample can overflow the half-float HDR
  // buffer to Inf (or produce NaN), which bloom then smears across the whole frame (a fully
  // white frame at some resolutions). Replace non-finite values and cap extreme HDR before bloom.
  const fireflyClampPass = new ShaderPass({
    name: 'FireflyClampShader',
    uniforms: { tDiffuse: { value: null }, uMaxHdr: { value: 64.0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uMaxHdr;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        // NaN fails self-equality; Inf is caught by the clamp.
        if (c.r != c.r || c.g != c.g || c.b != c.b) c.rgb = vec3(0.0);
        c.rgb = clamp(c.rgb, vec3(0.0), vec3(uMaxHdr));
        gl_FragColor = c;
      }
    `
  });
  composer.addPass(fireflyClampPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    POST_CONFIG.bloom.strength,
    POST_CONFIG.bloom.radius,
    POST_CONFIG.bloom.threshold
  );
  composer.addPass(bloomPass);

  // 3. Single ACESFilmic tone mapping + linear -> sRGB conversion (zero double tone-mapping!)
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // 4. Display-space cinema finish: 2.4% monochrome film grain + subtle optical vignette + uFade
  const gradePass = new ShaderPass(PostGradeShader);
  gradePass.uniforms.uResolution.value.set(rtW, rtH);
  gradePass.uniforms.uGrainStrength.value = POST_CONFIG.grade.grainStrength;
  gradePass.uniforms.uVignetteStrength.value = POST_CONFIG.grade.vignetteStrength;
  gradePass.uniforms.uVignetteSoftness.value = POST_CONFIG.grade.vignetteSoftness;
  gradePass.uniforms.uContrast.value = POST_CONFIG.grade.contrast;
  gradePass.uniforms.uSaturation.value = POST_CONFIG.grade.saturation;
  gradePass.uniforms.uShadowLift.value = POST_CONFIG.grade.shadowLift;
  gradePass.uniforms.uFade.value = 0.0;
  composer.addPass(gradePass);

  // Lazy-allocated linear-HDR motion blur subframe & accumulation buffers
  let subframeRT = null;
  let accumRT = null;
  let accumMat = null;
  let accumQuad = null;

  function ensureMotionBlurBuffers() {
    const targetW = composer.renderTarget1.width;
    const targetH = composer.renderTarget1.height;

    if (!subframeRT) {
      subframeRT = new THREE.WebGLRenderTarget(targetW, targetH, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        samples: maxSamples
      });
      subframeRT.texture.name = 'MotionBlurSubframeHDR';
    } else if (subframeRT.width !== targetW || subframeRT.height !== targetH) {
      subframeRT.setSize(targetW, targetH);
    }

    if (!accumRT) {
      accumRT = new THREE.WebGLRenderTarget(targetW, targetH, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
        samples: 0
      });
      accumRT.texture.name = 'MotionBlurAccumHDR';
    } else if (accumRT.width !== targetW || accumRT.height !== targetH) {
      accumRT.setSize(targetW, targetH);
    }

    if (!accumQuad) {
      accumMat = new THREE.ShaderMaterial({
        name: 'LinearHDRSubframeAccumMat',
        uniforms: {
          tSubframe: { value: null },
          uWeight: { value: 0.25 }
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          varying vec2 vUv;
          uniform sampler2D tSubframe;
          uniform float uWeight;
          void main() {
            vec4 c = texture2D(tSubframe, vUv);
            gl_FragColor = vec4(c.rgb * uWeight, c.a * uWeight);
          }
        `,
        transparent: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        depthTest: false,
        depthWrite: false
      });
      accumQuad = new FullScreenQuad(accumMat);
    }
  }

  /**
   * True linear-HDR 180-degree shutter multi-subframe motion blur!
   * For each subframe timestamp in `subframeTimes`, invokes `applyTimeFn(tSub)`, renders
   * planar water reflection + linear HDR scene into a HalfFloat target, accumulates weighted
   * (1/N) sum in linear HDR space, and runs UnrealBloomPass -> OutputPass (ACES) -> PostGradeShader ONCE.
   */
  function renderMotionBlurFrame(subframeTimes, applyTimeFn) {
    if (!Array.isArray(subframeTimes) || subframeTimes.length <= 1) {
      if (Array.isArray(subframeTimes) && subframeTimes.length === 1 && typeof applyTimeFn === 'function') {
        applyTimeFn(subframeTimes[0]);
      }
      composer.render();
      return;
    }

    ensureMotionBlurBuffers();

    const n = subframeTimes.length;
    const weight = 1.0 / n;
    accumMat.uniforms.uWeight.value = weight;

    const prevRT = renderer.getRenderTarget();
    const prevTM = renderer.toneMapping;
    const prevAutoClear = renderer.autoClear;
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    // Clear linear HDR accumulator to pure 0
    renderer.setRenderTarget(accumRT);
    renderer.setClearColor(0x000000, 0.0);
    renderer.clear(true, false, false);
    renderer.setClearColor(prevClearColor, prevClearAlpha);

    for (let k = 0; k < n; k++) {
      if (typeof applyTimeFn === 'function') {
        applyTimeFn(subframeTimes[k]);
      }

      // 1. Fresh planar lagoon reflection for this exact subframe camera
      if (waterReflection) {
        waterReflection.render(renderer, scene, camera);
      }

      // 2. Render linear HDR scene into MSAA HalfFloat subframe buffer (zero tone-mapping)
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.autoClear = true;
      renderer.setRenderTarget(subframeRT);
      renderer.clear(true, true, true);
      renderer.render(scene, camera);

      // 3. Additively accumulate (1/N) * linearHDR into accumRT
      accumMat.uniforms.tSubframe.value = subframeRT.texture;
      renderer.autoClear = false;
      renderer.setRenderTarget(accumRT);
      accumQuad.render(renderer);
    }

    // Restore renderer state before single post-processing pass
    renderer.toneMapping = prevTM;
    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevRT);

    // Feed linear HDR accumulated buffer through UnrealBloom -> OutputPass (ACES) -> PostGradeShader ONCE
    accumBlitPass.material.uniforms.tAccum.value = accumRT.texture;
    reflectionPass.enabled = false;
    renderPass.enabled = false;
    accumBlitPass.enabled = true;

    composer.render();

    accumBlitPass.enabled = false;
    renderPass.enabled = true;
    reflectionPass.enabled = true;
  }

  function setBloomStrength(strength) {
    bloomPass.strength = THREE.MathUtils.clamp(strength, 0.0, 0.65);
  }

  function setFade(value) {
    gradePass.uniforms.uFade.value = THREE.MathUtils.clamp(Number(value) || 0.0, 0.0, 1.0);
  }

  function update(t) {
    gradePass.uniforms.uTime.value = t;
  }

  function resize(w, h) {
    const pr = Math.min(
      renderer.getPixelRatio ? renderer.getPixelRatio() : 1,
      RENDERER_CONFIG.maxPixelRatio
    );
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
    gradePass.uniforms.uResolution.value.set(w * pr, h * pr);
    if (waterReflection) {
      waterReflection.resize(w, h);
    }
    if (subframeRT) {
      subframeRT.setSize(composer.renderTarget1.width, composer.renderTarget1.height);
    }
    if (accumRT) {
      accumRT.setSize(composer.renderTarget1.width, composer.renderTarget1.height);
    }
  }

  function dispose() {
    composer.dispose();
    renderTarget.dispose();
    bloomPass.dispose();
    outputPass.dispose();
    accumBlitPass.dispose();
    if (gradePass.material) gradePass.material.dispose();
    if (subframeRT) subframeRT.dispose();
    if (accumRT) accumRT.dispose();
    if (accumMat) accumMat.dispose();
    if (accumQuad) accumQuad.dispose();
  }

  return {
    composer,
    reflectionPass,
    renderPass,
    bloomPass,
    outputPass,
    gradePass,
    setBloomStrength,
    setFade,
    renderMotionBlurFrame,
    update,
    resize,
    dispose
  };
}
