# Stage A — Pre-Flight Re-Verification Report (after REJECT fixes)

**Verdict: PASS — ready for owner review. The 4K render stays on hold until the owner approves.**

Every fix from the REJECT report has been applied and re-checked with a full `node qa/preflight.mjs` run on a fresh `npx vite build`. All 9 gates now score ≥ 9.2/10, with **0 console / page / WebGL / HTTP / HUD errors**, **0 scale-doctrine violations**, exact black fades, 4 muxed 24 fps clips with 0 dropped frames, and audio within spec (`-13.8 LUFS`, `LRA 12.8 LU`, `-1.3 dBTP`).

> The scores below are the fixer's self-assessment from the rendered frames, crops, clip contact sheets and measurements. They are not an independent blind review. Audio was measured, not listened to, so please do a listening pass before sign-off.

Review images (committed): `review/preflight/frames/` (12), `review/preflight/crops/` (7), `review/preflight/clips/` (one contact sheet per preview clip, every 6th frame) and `review/preflight/supplementary/` (Sensō-ji front at 59 s; under-deck pass at 44 s). The preview MP4s and WAVs are gitignored. Regenerate them with `/usr/bin/python3 audio/audio_synth.py && npx vite build && node qa/preflight.mjs`.

---

## 1. Gate Scorecard

| Gate | Before | Now | Evidence |
|---|---|---|---|
| **1. Zero errors & scale doctrine** | 10.0 | **10.0** | `totalErrors=0` (console 0, page 0, WebGL 0, HTTP 0, HUD nodes 0). 4 ANGLE *performance* hints (`GPU stall due to ReadPixels`, triggered by the mandated `toDataURL` capture) are now logged as `webglPerfNotes`, not counted as errors. Doctrine: 0 violations / 361 samples; train 37.8 m vs station 91.4 m fits; largest shared frame `t=24.75 s` pelican 100 % / train 2.0 %. |
| **2. Locked art direction** | 9.6 | **9.6** | Untouched: Pelican + bike + baguettes at 1.35, pines, painted skies, magenta sakura + fireflies, lanterns, bird flock, Sensō-ji, L0 + timber diagrid station, Voxel Colosseum. |
| **3. Parliament & station seawalls** | 9.8 | **9.8** | `crop_a`, `crop_d` unchanged and clean. The black speck at the bottom edge of `crops_full/crop_a` is gone. |
| **4. Blue-hour Parliament** | 9.5 | **9.5** | `frames/12_t86.0` unchanged facade balance. |
| **5. Colosseum ↔ Marble Temple clearance** | 10.0 | **10.0** | `crop_e1` unchanged. |
| **6. Station under-deck / staircase / fascia** | 9.9 | **9.9** | `crop_c1`, `crop_c2`, `crop_d` unchanged. |
| **7. One-take continuity & station fly-through** | 6.5 FAIL | **9.4** | The camera no longer intersects any station mesh: measured clearance ≥ 1.55 m to every station mesh and both trains across 34–53 s. Whole path ≤ 8.51 m/s (handoff path: 8.30 m/s; the new peak is at 56.5 s, in the wider Sensō-ji swing) and ≤ 20.1 °/s (unchanged, at 76.5 s). Terrain clearance ≥ 3.18 m and water clearance ≥ 4.12 m over all 361 samples. `07_t43.0` is clean, `06_t39.0` reads as the L0 glide, `04_t26.0` has headroom, and `08_t53.0` shows the full pagoda and lantern gate. |
| **8. Sky dome & mirror lagoon** | 6.8 FAIL | **9.6** | No dotted star columns in `12_t86.0`, `crop_b` or any of the 60 frames of `preview_act6_lanterns.mp4`. The lagoon black square is gone from `01_t03.0` (40 %, 58 %), `12_t86.0` (36.5 %, 69 %) and `crops_full/crop_a`. |
| **9. Audio (`master_soundtrack.wav`)** | 9.0 | **9.3 (measured)** | World-sound stem +2.75 dB against the score. Act II / V piano, harp and koto attack band (5.2–9 kHz, 95th-percentile 10 ms frames) −2.6 dB; full-band score level unchanged (±0.00 dB); Acts I, III, IV and VI unchanged in that band (±0.00 dB). EBU R128 `I=-13.8 LUFS`, `LRA=12.8 LU`, `TP=-1.3 dBTP`; `pcm_s24le`, 48 kHz, 2 ch, 90.000 s. |

---

## 2. What changed (by original finding)

### Blocker 1 — Camera through the station footbridge at t ≈ 43 s (`src/film.js`)
- **Root cause:** k=17/18 flew along the south platform at y ≈ 13 m, straight through the footbridge deck (y 11.0–12.6 m), its glass balustrade and the hanger rods.
- **Fix:** k=15..17 enter the west mouth 3 m above the south platform and glide beside the braking L0. The lane is kept ≥ 2.3 m from the platform tree-column. The camera then crosses over the L0 roof (≥ 1.8 m) into the open centre aisle, between the centre tree-columns. k=18 dips **under** the footbridge at y = 9.1 m and rises back over the tie-beams.
- **Why y = 9.1 m and not the requested 10.7–11.1 m:** the footbridge deck soffit is at y = 11.0 m. A camera at 10.7–11.1 m would sit inside the deck or graze it. At 9.1 m it clears the soffit by 1.9 m, and keeps ≥ 1.55 m (3D distance) from the tie-beams, whose tops are at 8.65 m, as it rises back over them. The soffit fills the top third of the frame for about 0.5 s at 44 s (see `supplementary/t44.0_…`). That is the pass-under itself.
- **Verified:** voxel distance field (0.2 m) of every station mesh plus moving train boxes, sampled every 0.05 s: worst 1.55 m (tie-beam, 43.45 s), 0 samples < 1.5 m. Near-occluder raycast: 0 % of the frame centre within 4 m from 36 to 47 s.

### Blocker 2 — Two dotted vertical star columns at blue hour (`src/shaders/skyShader.js`)
- Stars are now hashed on 3D sphere cells `floor(dir * 260.0)` with the Dave Hoskins hash (0.1031 / 33.33), a jittered sub-cell centre and a soft round falloff. Magnitude, twinkle and tint come from the same hash family. Clouds still use `hash21`, so cloud shapes are unchanged.

### Moderate — ~5 px black square in the lagoon reflection (`src/adapters/utils.js`, `src/main.js`, `src/shaders/waterShader.js`)
- **Root cause:** some procedural Parliament carve/statue meshes have vertices whose face normals cancel to (0,0,0). `normalize()` turns those into NaN in the shader. The main pass hides it behind the FireflyClamp, but the half-res planar reflection (which sees those down-facing faces) does not, and one NaN texel bilinear-spreads into a crisp black square.
- **Fix:** `repairDegenerateNormals(scene)` runs once after the heroes load and repairs zero-length or non-finite normals (average of the adjacent faces, else the first face, else +Y). The water shader also clamps negative reflection texels. NaN texels in the reflection target went from > 0 to 0 at t = 3, 26, 81, 84 and 86 s.

### Minor framing (`src/film.js`)
- **t ≈ 26 s:** k=10/11 raised. The Parliament spire finial now sits about 10 % below the top edge (`04_t26.0`).
- **t ≈ 52.5–61 s:** after the station exit the camera lifts high over the cove (k=21/22), then swings west across the NW lagoon front (k=23..25). `08_t53.0` shows the full 5-storey pagoda, the red Hōzōmon lantern gate and the cove reflection. The blank rear wall is now a small side elevation, and no eaves are clipped. The front three-quarter view with the lit main hall is at 57.5–61.5 s (`supplementary/t59.0_…`).
- **Why the swing starts at k=21, not k=19:** k=19..20 (47.5–50 s) are still inside the station, beside the docked L0, so the swing across the NW front starts at k=21.

### Minor audio (`audio/audio_synth.py`)
- `FOLEY_LIFT_DB = 2.75`: the world-sound stem fader goes from 1.12 to 1.54 in the master mix. Loudness re-calibration keeps the master at −13.8 LUFS.
- `soften_attack()`: piano, harp and koto notes that start in Act II (15–30 s) or Act V (60–74 s) get a zero-phase 1st-order Butterworth low-pass at 5.6 kHz (−3 dB, 12 dB/oct), held for 90 ms and released by 260 ms. Sustained tone is untouched.

### QA tooling
- `qa/preflight.mjs` gains a fourth clip, `preview_act3_overpass.mp4` (42–45 s), which covers the under-deck pass.
- ANGLE "GL Driver Message (…, Performance, …)" warnings are recorded separately from WebGL errors.

---

## 3. Inspection notes

### Frames (`review/preflight/frames/`, 1280 × 536)
- `01_t03.0` — clean Parliament reflection where the black square was.
- `04_t26.0` — spire with ~10 % headroom and the bird flock above. Full facade in frame.
- `06_t39.0` — L0 gliding in on the left beside the platform, tree-columns flanking at a distance, staircase and canopy readable.
- `07_t43.0` — inside the station void between the two platforms, footbridge deck overhead and ahead, L0 on the right. No geometry crosses the lens.
- `08_t53.0` — high coral-sunset aerial: pine hills and cove reflection on the left, full pagoda, main hall and the red Hōzōmon lantern on the right.
- `12_t86.0` — clean blue-hour sky with no dotted columns, lantern reflections intact, no black square at (36.5 %, 69 %).
- Unchanged frames: 02, 03, 05, 09, 10, 11.

### Fades
`t=0.00` luma 0 · `t=0.75` 57.1 · `t=88.75` 27.7 · `t=90.00` 0.

### Clips (`review/preflight/clips/`, 1280 × 536 H.264 High + AAC 48 kHz, 24 fps)

| Clip | Window | Frames | Dropped | Errors | Max mean-luma step | Frame-diff spikes |
|---|---|---|---|---|---|---|
| `preview_act2_pelican.mp4` | 20.5–23.0 s | 60/60 | 0 | 0 | 0.46 | none |
| `preview_act3_station.mp4` | 37.5–40.5 s | 72/72 | 0 | 0 | 2.21 | none |
| `preview_act3_overpass.mp4` | 42.0–45.0 s | 72/72 | 0 | 0 | 4.06 | none |
| `preview_act6_lanterns.mp4` | 81.0–83.5 s | 60/60 | 0 | 0 | 3.69 | none |

The larger luma steps in the last three clips are camera motion: the interior parallax, the deck passing overhead, and Parliament entering the frame. There is no flicker. The clips are now full length (previously cut to 0.5–0.75 s by command timeouts). This VM renders about 0.3–0.7 fps with 2 workers on 4 cores.

---

## 4. Open notes (none blocking)
1. **~38.4–38.8 s:** a south-platform tree-column wipes across the right edge of the frame as the camera threads between columns. Clearance is ≥ 2.3 m and the frame centre stays clear.
2. **~41–42.5 s:** the next centre tree-column sweeps across the frame (33 % → 91 % of frame width) at ≥ 7.5 m as the camera crosses into the aisle. It reads as a symmetric architectural pass, not an obstruction.
3. **`10_t71.0`** (rated 8.8 in the REJECT report as "somewhat transitional") was not part of the fix list and is unchanged.
4. **`crop_e2`:** the custom seam camera still straddles the south causeway parapet, as noted in the REJECT report. The film frame `03_t20.0` and the Act 2 clip show clean tire contact.

---

## 5. Next steps (need owner approval)
1. Owner reviews `review/preflight/**` and listens to `audio/master_soundtrack.wav`.
2. **Only after approval:** set up the GitHub Actions 4K render farm. That means moving `render/render-film.workflow.yml` to `.github/workflows/render-film.yml`, adding `render/request.json`, and running `audio_synth.py` before `render4k.mjs --dual-master`.
3. Then: the 9:16 Reels cut, 4K stills and poster, README credits to the 7 source repos, a GitHub Release, GitHub Pages, and a PR into `main`.
