# HANDOFF: Continuum Lagoon masterwork pass

**Plan:** `MASTERWORK_PROMPT.md`.
**Branch:** `ccr-ae8747c7-406ip2`, started from `main` @ `f61e3a9`.
**Last update:** Phases 1–2 done; Phase 5 mostly done (time-of-day arc, mountains, sky, shorelines).

## Status

| Phase | State |
|---|---|
| 1. Correctness and speed | ✅ Done. 0 GL errors (QA pass 3: 0 errors). Sakura cost cut about 60%. |
| 2. Diorama scale doctrine | ✅ Done. `scaleDoctrine` is in `world_layout.json`, and `qa/checkDoctrine.mjs` passes on the current tour. |
| 5. Time-of-day arc and environment | 🟡 Mostly done. Arc, ridged mountains, clouds and shorelines are in. Still open: trees, birds, fireflies, water ripples. |
| 6. Film re-cut | Pending. |
| 3–4. Layout and hero fidelity | Pending. |
| 7–8. Sound and renders | Pending. The render farm needs the user's OK. |

## What changed and why

- **GL errors.** three r0.187 removed `PCFSoftShadowMap`. Shaders compiled for it declare `sampler2D` while the shadow map is a comparison depth texture, so about 250 draws per frame were rejected with `GL_INVALID_OPERATION`. Fixed by using `PCFShadowMap` in `src/config.js`.
- **Sakura speed and look.**
  - 180k tiny (about 4 cm) blossom cards aliased into a sparkly "fairy light" look and took about 60% of frame time. Blossoms are now fewer and larger: density 0.18 with flower scale 1.9 (`high`), and 0.22 with 1.8 (`cinema4k`).
  - The bark mesh has a `lod` option (`barkMesh.js`); 0.6 cuts it from 769k to about 360k triangles.
- **Tuning hook.** For experiments, set `window.__WORLD_TUNE__ = { sakura: { density, flowerScale, barkLod } }` before load. It's dev-only.
- **Boot timings.** `window.__WORLD_BOOT_TIMINGS__` records the duration of each boot stage.
- **QA hardening.** Chrome reports rejected WebGL draws as console *warnings*; `qa/verify.mjs` now counts them as errors and exits non-zero on any error.

## Measured performance (headless SwiftShader, 4 CPUs, no GPU)

- The work is **geometry-bound**, not pixel-bound: 4× the pixels costs only 1.4× the time. Before the sakura change, the heroes accounted for about 5.3 s of a 6 s frame at 640×360.
- Frame time at 1280×720 is about 7–10 s after the sakura change.
- In-page boot is about 13–15 s, and the first frame (shader compile) is about 9 s of that. Headless Chrome adds about 30 s before the harness can talk to the page, because the software GPU process is still finishing that first frame. Real GPUs are far faster.
- Remaining heavy items: the Parliament (1.47M triangles, but cheap in practice), the station (about 0.9 s), and the reflection pass (about 25% of the frame).

## How to verify

```bash
npm ci
npx vite --host 127.0.0.1 --port 5173 &                  # dev server for ad-hoc checks
node qa/checkDoctrine.mjs --url http://127.0.0.1:5173     # scale doctrine (seconds, no rendering)
npx vite build && node qa/verify.mjs --pass N --stills-only --mode preview   # full stills QA (~10 min)
```

**Important:** run `verify.mjs` with `--mode preview`, which serves the built `dist/`. In dev mode, editing any file during the run makes Vite reload the page and kills the run. Without `--stills-only`, it also renders video clips, which takes hours on SwiftShader.

## Phase 5 changes

- **Time-of-day arc.** `world_layout.json -> timeOfDayArc` sets one sun for the whole tour, from late golden hour to blue hour. Hero moods now apply only in explore mode. In `lighting.js`, the key light's direction is clamped to at least 2.5° above the horizon, while the sky and water use the true sun position.
- **Mountains.** `erodedRidged2D` plus slope and height colouring replace the smooth-fBM rings.
- **Clouds.** Cloud UVs spanned less than one noise cell, so no clouds ever appeared. The new `uCloudScale` (default 9) fixes it.
- **Shorelines.** The basalt texture base was near-black, which created the black bands. It's now mid-grey, with the cliff rock lightened and the wet tint softened.

## Known issues / next steps

- The station's roof gardens read as black patches at sunset (Phase 4).
- Generic low-poly trees; no birds, fireflies or water ripples yet (rest of Phase 5).
- The maglev loops through the station without stopping; it should arrive, dwell and depart (Phase 3/6).
- The Colosseum and the temple overlap on their roundel (Phase 3).
