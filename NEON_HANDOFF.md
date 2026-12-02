# Handoff to Neon: The Continuum Lagoon

## Where the work is

- **Branch:** `ccr-ae8747c7-406ip2`. 21 commits on top of `main` @ `f61e3a9` (your last push). 25 files changed. **Nothing is merged into `main`.**
- **To get it:** `git fetch origin ccr-ae8747c7-406ip2 && git checkout ccr-ae8747c7-406ip2`. Or merge it into `main` if the owner approves.
- **More detail:** `HANDOFF.md` has the technical notes. `MASTERWORK_PROMPT.md` is the full plan with the owner's decisions.

## The owner's decisions (follow these)

1. **Scale: keep the Miniatur-Wunderland diorama.** The pelican stays oversized; each landmark only has to be consistent with its own props. **The bicycle and the bullet train must never share a close-up.** The rules are in `world_layout.json → scaleDoctrine`, enforced by `qa/checkDoctrine.mjs`.
2. **Story: "The Pelican's Evening Round"**, a 90-second film moving from golden hour to blue hour.
3. **Final render:** a parallel render on GitHub Actions. It's drafted but **not active**; the owner has to approve starting it.

## What changed, by area

### 1. Bugs fixed

- **About 250 rejected draw calls per frame** (`src/config.js`).
  - **Cause:** three r0.187 removed `PCFSoftShadowMap`. Shaders compiled for it declare `sampler2D`, while the shadow map is a comparison depth texture, so draws failed with `GL_INVALID_OPERATION`.
  - **Fix:** use `PCFShadowMap`. **Don't switch back to PCFSoft.**
- **Fully white frames** (`src/world/postprocessing.js`).
  - **Cause:** one sub-pixel specular sample overflowed the half-float HDR buffer, and bloom smeared it across the frame.
  - **Fix:** a new `FireflyClampShader` pass before bloom zeroes NaN and Inf and caps HDR at 64. **Keep it.**
- **No clouds ever rendered** (`src/shaders/skyShader.js`).
  - **Cause:** cloud UVs spanned less than one noise cell.
  - **Fix:** a new `uCloudScale` uniform, default 9.
- **Black bands along every shoreline** (`src/world/environment.js`).
  - **Cause:** a near-black basalt texture multiplied by a dark colour and the wet tint.
  - **Fix:** a mid-grey basalt texture and lighter cliff rock.

### 2. Performance

- **Sakura** (`asset_yuzakura_sakura.js`, `sakura/tree/barkMesh.js`).
  - **Problem:** 180k tiny blossom cards took about 60% of frame time and aliased into "fairy light" sparkle.
  - **Change:** fewer, larger blossoms (density 0.18 / scale 1.9, or 0.22 / 1.8 for `cinema4k`). The bark has a new `lod` option; at 0.6 it goes from 769k to about 360k triangles.
- **Tuning hook:** `window.__WORLD_TUNE__` (dev-only) overrides sakura and cloud settings for experiments.
- **Boot timings:** `window.__WORLD_BOOT_TIMINGS__` records how long each boot stage takes.

### 3. Light and environment

- **Time of day.** `world_layout.json → timeOfDayArc` sets **one continuous sun for the whole film**: late golden hour → golden → sunset → afterglow → blue hour.
  - The director uses it instead of per-hero mood swaps; hero moods now apply only in free-explore mode.
  - `lighting.js` keeps the key light at least 2.5° above the horizon, while the sky and water use the true sun position.
- **Mountains.** Rebuilt with a ridged, eroded multifractal (`erodedRidged2D`) and slope/height colouring.
- **Lanterns.** New `src/world/lanterns.js`: floating paper lanterns (tōrō nagashi) launched from 71 s, drifting toward the Parliament. Deterministic, and reflected in the lagoon.

### 4. Heroes

- **Pelican** (`asset_pelican_cruiser.js`).
  - `rideProfile`: brakes to a stop at 82 s; wheels and pedals stay consistent.
  - `getPose()` and `getRestPose()` for the camera.
- **L0 maglev** (`asset_l0_scmaglev.js`, `viaductSpec.stationStop`). Arrives at 46 s, dwells at the platform, departs at 54 s.
- **Sensō-ji** (`asset_sensoji_temple.js`). Roofs have a deeper concave curve, at least 12 rings and a thin eave edge. The tiles are now a glossy dark silver instead of black.
- **Emerald Valley** (`asset_emerald_valley_station.js`). The roof gardens use a meadow texture instead of dark soil.

### 5. The film

- **New `src/film.js`:** 11 shots with hard cuts on whole seconds.
- **Three shot types:**
  - `world`: camera keys in world space.
  - `pelican`: offsets in the rider's frame.
  - `backdrop`: camera beyond the pelican from a landmark, on a long lens.
- **Director** (`src/director.js`):
  - Plays the film (the legacy spline remains as a fallback).
  - Updates heroes *before* framing them.
  - Snaps orientation on cuts.
  - Fades up from black at the start.
  - Acts and chapters come from `FILM_ACTS` and `FILM_CHAPTER_TIMES`.
- **Shot list:**

| Time | Shot |
|---|---|
| 0–6 s | Cold open on the bread basket |
| 6–16 s | Establishing |
| 16–24 s | Pelican with the Parliament behind |
| 24–33 s | Parliament across the water |
| 33–45 s | Maglev crossing the lagoon |
| 45–53 s | Station dwell |
| 53–61 s | Pelican with Sensō-ji behind |
| 61–68 s | Sensō-ji afterglow |
| 68–76 s | Sakura at dusk |
| 76–82 s | Roma Aeterna, shot from the south |
| 82–90 s | The pelican stops; lanterns; fade out |

### 6. Sound (`export/render_audio.mjs`)

- Chords are re-keyed to the film.
- `STORY_CUES` adds a bicycle bell (0.9 s), the maglev Doppler whoosh (37.6 s), a station chime (46 s), bonshō bells (61.8 s and 88.2 s), a koto flourish (71.5 s), and a bell as the pelican stops (84.6 s).
- The master measures **−14.0 LUFS** with a −1.5 dBFS peak. Keep saturation drive at 1.6.

### 7. Tools and QA

- `qa/verify.mjs` now **fails on any WebGL error**. Chrome reports these as warnings, which is how 250 per frame went unnoticed.
- `qa/checkDoctrine.mjs` checks that the train fits the station, and scans the film for a bike/train close-up. Currently it **passes**, with 0 violations.
- `export/render4k.mjs` has a new `--no-audio` mode for segment renders.
- `render/render-film.workflow.yml` is a **draft** parallel-render workflow: plan → shards → lossless join plus score. It's parked outside `.github/workflows` on purpose.

## What to do next (in order)

1. **Don't regress the protected things:**
   - the Parliament, the pelican rig, the establishing shot
   - the shadow-type fix, the firefly clamp
   - deterministic rendering: every frame must be a pure function of time, so no history-dependent state in the film or heroes
2. **Before any render, run** `npx vite build`. The exporter serves `dist/`, and a stale build renders old code.
3. **Polish (no approval needed):**
   - Replace the generic low-poly trees with one consistent stylised set.
   - Add a flight of birds, fireflies at blue hour, and wind ripples on the water.
   - Update the capture times in `qa/verify.mjs` (`HERO_CAPTURE_TIMES`) to the new film timings.
4. **After any change to the film,** run `node qa/checkDoctrine.mjs --url http://127.0.0.1:5173`. It must pass.
5. **4K master: only once the owner approves.**
   - Move the workflow to `.github/workflows/render-film.yml`.
   - Commit `render/request.json`: `{ "duration": 90, "fps": 24, "width": 3840, "height": 1608, "subframes": 4, "quality": "cinema4k", "codec": "h265", "crf": 14, "shards": 24 }`.
   - An estimated 100 s per frame comes to about 60 CPU-hours, so 24 shards keeps each well inside GitHub's 6-hour job limit.
6. **Then:**
   - a 9:16 Reels cut (1080×1920, 30–45 s, with its own reframed camera moves, not a crop)
   - 10 stills at 4K, plus a titled poster
   - a GitHub Pages site (needs the owner's OK)
   - a README with links and credits to the source repos
   - big files in a Release, not the git history

## Traps found along the way

- Software WebGL (SwiftShader) is **geometry-bound**, not pixel-bound: cut triangles, not resolution.
- When you call `setTime()` yourself (for example in QA), call `scene.updateMatrixWorld(true)` before reading bounding boxes.
- In QA, run `verify.mjs` with `--mode preview`. In dev mode, editing any file reloads the page and kills the run.
- The maglev hero entry carries its own copy of `viaductSpec`. Global settings like `stationStop` are read with a fallback to the world-level spec.
- Cloud containers get reclaimed when idle. Render long jobs in segments (`--start` / `--duration` with `--no-audio`) and join them with `ffmpeg -f concat -c copy`.
