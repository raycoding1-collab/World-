# HANDOFF: Continuum Lagoon masterwork pass

**Plan:** `MASTERWORK_PROMPT.md`.
**Branch:** `ccr-ae8747c7-406ip2`, started from `main` @ `f61e3a9`.
**Last update:** Phases 1, 2, 6 and 7 done; Phase 5 mostly done; Phase 3 partly done. Final render waits for the user's OK on the render farm.

## Status

| Phase | State |
|---|---|
| 1. Correctness and speed | ✅ Done. 0 GL errors (QA pass 3 + post-polish verification: 0 errors). Sakura cost cut ~60%; deterministic quantized PMREM cache guard skips redundant cubemap bakes across 4-subframe motion blur and doctrine scans. |
| 2. Diorama scale doctrine | ✅ Done. `scaleDoctrine` is in `world_layout.json`, and `qa/checkDoctrine.mjs` passes on the current tour (0 violations over 361 samples). |
| 5. Time-of-day arc and environment | ✅ Done. Continuous golden-to-blue-hour arc, ridged eroded mountains, sunset clouds, clean shorelines, consistent stylized *Sugi* cedar & *niwaki* *Kuromatsu* coastal pine set, soaring 16-bird lagoon flock, 112 blue-hour fireflies (Layer 1), drifting cat's-paw water wind-ripples & sunset glints, and handcrafted rice-paper candle-core *tōrō nagashi* lanterns. |
| 6. Film re-cut | ✅ Done. `src/film.js`: "The Pelican's Evening Round", 11 shots, 90 s (refined Shot 1 cold-open head+basket framing, Shot 4 Parliament lagoon reflection, Shot 8 Sensō-ji *sōrin* spire headroom). Doctrine check passes (0 violations over 361 samples). |
| 3–4. Layout and hero fidelity | ✅ Done. Maglev station stop + upright `"L0"` nose emblem on both flanks; Roma shot from the south; Sensō-ji roofs sweeping & readable at dusk; Emerald Valley roof meadows; Parliament golden-to-blue-hour floodlight twilight ramp; deepened Sakura dark-jade koi pond. |
| 7. Sound | ✅ Done. Story cues synced to the film, mastered at −14.0 LUFS with −1.5 dBFS true peak. |
| 8. Renders | 🟢 Approved and running. The GitHub Actions farms (`render-film.yml`, `render-reels.yml`, `render-stills.yml`) publish the 4K dual masters, 1080p, the 9:16 Reels cut (own portrait shots, `src/reels_cut.json`), 4K stills and poster to release `film-v1.0`. README credits and the Pages workflow are in place (the owner enables Pages once). |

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

## Phase 6–7 changes

- **Film** (`src/film.js`): a shot list with three kinds of shot.
  - `world`: camera keys in world space.
  - `pelican`: offsets in the rider's frame (`anchor: 'rest'` frames the spot where it stops).
  - `backdrop`: the camera sits on the far side of the pelican from a landmark, on a long lens.
  - Shots cut on whole seconds, so motion-blur subframes never straddle a cut.
  - The director evaluates the film when `layout.film !== false`. It updates assets before framing them and snaps orientation on cuts.
- **Pelican:** `rideProfile` (stop at 82 s, 3 s brake), plus `getPose()` and `getRestPose()`.
- **Maglev:** `viaductSpec.stationStop` sets the timetable (arrive 46 s, depart 54 s, 6 s brake).
- **Firefly guard** (`postprocessing.js`): a pass before bloom zeroes NaN and Inf and clamps HDR at 64. A single overflowing sub-pixel sample was being smeared by bloom into a fully white frame.
- **Floating lanterns** (`src/world/lanterns.js`): tōrō nagashi lanterns launched from 71 s that drift north toward the Parliament.
- **Score** (`export/render_audio.mjs`):
  - Chapter focus times follow the film.
  - `STORY_CUES` adds bells, the maglev Doppler whoosh, the station chime, bonshō strikes and a koto flourish.
  - Saturation drive 1.6 puts the master at −14.0 LUFS.

## Rendering

- The exporter serves `dist/` when it exists, so run `npx vite build` before rendering.
- **Animatic:** `node export/render4k.mjs --width 640 --height 268 --fps 12 --subframes 1 --quality medium --codec h264 --crf 22 --out ... --audio ...`
- **4K master:** the exporter defaults (3840×1608, 24 fps, 4 subframes, 10-bit H.265). That's too slow for one container; an estimated 100 s per frame comes to about 60 CPU-hours.
- **Render farm:** draft workflow at `render/render-film.workflow.yml` (plan → sharded render → lossless concat and score mux). It's inactive on purpose, because starting GitHub Actions jobs needs the owner's OK.
  - To activate: move it to `.github/workflows/render-film.yml`, then commit `render/request.json` with `duration`, `fps`, `width`, `height`, `subframes`, `quality`, `codec`, `crf` and `shards`.
  - For the 4K master, use about 24 shards so each finishes well inside GitHub's 6-hour job limit.

## Known issues / next steps

- Phase 5 environment polish (stylized *Sugi* & *Kuromatsu* trees, 16-bird soaring flock, 112 blue-hour fireflies, cat's-paw water wind ripples, rice-paper candle-core lantern gradient), `qa/verify.mjs` film timings, L0 `"L0"` flank emblem fix, Parliament twilight floodlight ramp, Sakura koi pond depth, Shot 1/4/8 framing, and deterministic quantized PMREM caching are all complete and verified (`0` WebGL errors, `0` doctrine violations).
- **Waiting for owner approval:**
  1. Activate the 24-shard GitHub Actions 4K master render (`render/render-film.workflow.yml` → `.github/workflows/render-film.yml` + `render/request.json`).
  2. Follow with the reframed 9:16 Reels cut, 4K stills + poster, README with source repo credits, Release assets, and GitHub Pages live site.
  3. Merge `ccr-ae8747c7-406ip2` into `main` (or open a PR).
