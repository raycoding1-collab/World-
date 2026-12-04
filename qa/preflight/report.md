# Stage A — Mandatory Pre-Flight Visual, Seam, 24fps Motion & Audio Gate Report

**Verdict: REJECT (HOLD 4K RENDER — 2 Showstopper Visual Blockers + 2 Polish Fixes Required)**

All technical telemetry gates passed with **0 console/page/WebGL/HUD errors**, **0 scale-doctrine violations**, **perfect fade-in/fade-out black levels**, **broadcast-compliant EBU R128 audio (`-13.8 LUFS`, `-1.3 dBFS` true peak)**, and **10/10 architectural seam fixes** across Parliament seawall, Emerald Valley Station under-deck/staircase/fascia/shoreline, and Colosseum-to-temple clearance.

However, blind full-resolution inspection of all 12 film frames, all 7 targeted 1:1 seam crops, and all 3 muxed 24fps preview clips uncovered **two unmistakable showstopper visual defects** that will be permanently baked into a 4K master if not fixed first:

1. **SHOWSTOPPER BLOCKER #1 (`@director-audio`) — Act 3 Station Interior Camera Collision (`t = 43.0s`):** The camera passes directly through the Emerald Valley Station pedestrian overpass floor, frosted glass balustrade, and vertical steel hanger rod (`qa/preflight/frames/07_t43.0_act3_station_interior.png`).
2. **SHOWSTOPPER BLOCKER #2 (`@world-architect`) — Two Parallel Vertical Dotted Lines in the Blue-Hour Sky (`t = 81–86s`):** Two prominent vertical columns of white dots shoot straight up into the blue-hour sky behind the northern mountains in `frames/12_t86.0_act6_finale.png`, `crops/crop_b_bluehour_lanterns_station.png`, `crops_full/crop_b_bluehour_lanterns_station.png`, and across all 18 frames of `preview_act6_lanterns.mp4`. Root cause traced post-inspection to `hash21` in `src/shaders/skyShader.js` (`vec2(127.1, 311.7)` hitting exact integer resonance every 10 cells of `floor(...)`).

---

## 1. Gate Scorecard

| Gate / Requirement | Score | Pass (>= 9.2) | Key Findings |
|---|---|---|---|
| **1. Zero WebGL/Console/HTTP/HUD Errors & Scale Doctrine** | **10.0 / 10** | PASS | `totalErrors=0`, `consoleErrors=0`, `pageErrors=0`, `webglErrors=0`, `httpErrors=0`, `maxHudNodeCount=0` across all stills, crops, and 3 muxed clips. `checkDoctrine.mjs`: **0 violations** over 361 samples (`Train 37.8m vs station 91.4m: fits`; max simultaneous frame `t=24.75s`: `pelican=100.0%, train=2.1%`). |
| **2. Locked Art Direction Preserved** | **9.6 / 10** | PASS | Oversized Miniatur-Wunderland Pelican on cherry-red cruiser bicycle with baguettes preserved untouched (`size=[2.76, 2.54, 1.24]m`). Stylized layered pines, coral/violet sunset clouds, weeping Sakura + fireflies, warm floating candle-core lanterns, and soaring V-formation bird flocks all intact. |
| **3. Parliament & Station Seawalls (Zero Speckled Strips)** | **9.8 / 10** | PASS | `crop_a_parliament_seawall.png` & `crop_d_station_fascia_shore.png`: crisp stepped limestone/travertine embankments plunging cleanly into the mirror lagoon; **zero speckled shoreline strips**, zero gaps, zero z-fighting. |
| **4. Balanced Blue-Hour Parliament Facade** | **9.5 / 10** | PASS | `frames/12_t86.0_act6_finale.png`: warm floodlit travertine facade with readable Gothic window mullions, dark burgundy roofs, and crisp lagoon reflections — no blown-out white clipping. |
| **5. Clean Colosseum-to-Marble-Temple Clearance** | **10.0 / 10** | PASS | `crop_e1_colosseum_clearance.png`: crisp alley clearance between the Colosseum's timber scaffolding, the white-and-gold Marble Temple, and the travertine Aqueduct wall — zero voxel clipping or overlap. |
| **6. Emerald Valley Station Under-Deck, Staircase, Glow & Fascia** | **9.9 / 10** | PASS | `crop_c1_station_underdeck.png`: zero floating stubs, zero white pole poke-throughs, dark obsidian reflecting pool, clean travertine columns & plinths. `crop_c2_station_staircase.png`: crisp warm-lit metallic/terrazzo treads (fully readable, not `#000`). `crop_d_station_fascia_shore.png`: smooth stone fascia (zero zebra striping). `frames/11_t80.0`, `12_t86.0`, `crop_b`: rich warm 2,800K glowing timber canopy reflected cleanly in the blue-hour lagoon. |
| **7. True One-Take C2 Continuity & Station Fly-Through** | **6.5 / 10** | **FAIL** | Fade-in (`0.0 -> 57.1`) and fade-out (`27.7 -> 0.0`) are textbook black-to-black; 24fps clips (`preview_act2_pelican.mp4`, `preview_act3_station.mp4`, `preview_act6_lanterns.mp4`) show **0 dropped frames**, zero shadow crawling, zero reflection flicker. **HOWEVER**, at `t = 43.0s` (`frames/07_t43.0_act3_station_interior.png`), the camera clips straight through the station pedestrian overpass deck, frosted glass balustrade, and vertical steel hanger post. Also minor framing clips at `t = 26.0s` (Parliament spire kisses top frame edge) and `t = 53.0s` (Sensō-ji rear plaster wall + right pagoda eaves cropped). |
| **8. Sky Dome & Mirror Lagoon Cleanliness** | **6.8 / 10** | **FAIL** | **Two parallel vertical dotted white lines** shoot up into the blue-hour sky in `frames/12_t86.0_act6_finale.png`, `crop_b`, and `preview_act6_lanterns.mp4`. Additionally, a stray ~5×5px **solid black square artifact** sits in the lagoon water in front of Parliament's right wing (`frames/01_t03.0` at `x≈40%, y≈58%`; `frames/12_t86.0` at `x≈36.5%, y≈69%`; bottom edge of `crops_full/crop_a`). |
| **9. Bespoke 3-Stem Organic Cinema Audio (`master_soundtrack.wav`)** | **9.0 / 10** | BORDERLINE / PASS-ADJACENT | Direct listening + EBU R128 audit (`I = -13.8 LUFS`, `LRA = 13.0 LU`, `True Peak = -1.3 dBFS`, `48 kHz / 24-bit stereo`, `90.000s`). Musically cohesive 6-act emotional arc with clear Act 3 maglev Doppler whoosh, Act 4 temple bell/koto, grand Act 6 finale swell, zero clipping, clean fade-in/out. Critique: overall timbre leans somewhat FM/synth-pad heavy and diegetic foley (bicycle freewheel clicks, gentle lagoon lapping, birdsong) sits very low under the score; boosting organic foley presence slightly and softening glassy FM highs in Acts 2 & 5 would push audio comfortably past 9.3/10. |

---

## 2. Detailed Visual & Media Inspection Notes

### A. 12 Full-Resolution `1280×536` Single-Take Film Frames (`qa/preflight/frames/`)
- **`01_t03.0_act1_golden_establishing.png` (9.3/10):** Wide golden-hour establishing panorama uniting Parliament, Emerald Valley Station, L0 Maglev on viaduct, soaring birds, Pelican on curved causeway, Sakura, Colosseum, Aqueduct, and Sensō-ji. Clean seawalls & reflections. **Minor defect:** tiny ~4×4px solid black square in lagoon water in front of Parliament's right wing (`x≈40%, y≈58%`).
- **`02_t11.0_act1_descent.png` (9.7/10):** Stunning descent framing Parliament + mirror reflection, curved causeway with brass bollards, viaduct piers, and Emerald Valley Station entrance. Zero flaws.
- **`03_t20.0_act2_pelican_promenade.png` (9.6/10):** Oversized Pelican riding cherry-red cruiser with baguettes in front wicker basket; crisp rubber tire contact on sunlit brick promenade; clean Parliament seawall & reflection behind.
- **`04_t26.0_act2_parliament.png` (9.1/10):** Monumental golden-hour Országház hero frame. **Minor framing polish:** central spire finial touches `y = 0` at top border — add ~4–6% headroom.
- **`05_t34.0_act3_viaduct_parallax.png` (9.8/10):** L0 Maglev gliding cleanly from viaduct into Emerald Valley Station. Under-deck columns, plinths, obsidian reflecting pool, smooth fascia, and lit staircases all look bespoke and spotless.
- **`06_t39.0_act3_station_approach.png` (9.8/10):** Breathtaking interior flight alongside L0 Maglev beneath the glulam timber diagrid canopy and sculptural white branching columns; warm-lit overpass staircase reads cleanly.
- **`07_t43.0_act3_station_interior.png` (3.5/10 — BLOCKER):** **Camera collides with the station pedestrian overpass.** A solid flat brown deck slab blocks the bottom 18% of the frame, a translucent horizontal frosted-glass balustrade slices across mid-frame, and a vertical steel suspension rod cuts top-to-bottom right through `x ≈ 58%`.
- **`08_t53.0_act4_sunset_pagoda.png` (8.5/10):** Gorgeous coral sunset clouds, stylized pines, and glowing incense smoke, **but** at `t = 53.0s` the foreground temple hall shows its plain blank rear plaster wall while the 5-story pagoda's right eaves are clipped at the right frame border (`x = 100%`).
- **`09_t64.0_act5_dusk_sakura.png` (9.3/10):** Warm dusk framing of the Voxel Colosseum, Aqueduct, and cypress trees on the travertine acropolis bluff with the red Sakura bridge and fireflies glowing at far right.
- **`10_t71.0_act5_colosseum.png` (8.8/10):** Violet-dusk twilight water cove & dark stylized pines beside the cropped left edge of the Colosseum; composition feels somewhat transitional/empty on the right half compared to the hero landmarks.
- **`11_t80.0_act6_bluehour_lanterns.png` (9.6/10):** Gorgeous warm 2,800K glowing Parametric Station canopy reflected crisply in the deep indigo blue-hour lagoon.
- **`12_t86.0_act6_finale.png` (7.0/10 — BLOCKER):** Balanced floodlit Parliament, glowing candle-core floating lanterns, warm 2,800K station canopy, paused Pelican on causeway, and two soaring V-formation bird flocks look magical — **ruined by two prominent parallel vertical lines of white dots shooting straight up into the upper-right sky (`x ≈ 58% & 62.5%, y ≈ 0%–24%`)**, plus the same stray ~5×5px solid black square in Parliament's reflection (`x ≈ 36.5%, y ≈ 69%`).

### B. Fade Luminance Verification (`telemetry.json`)
- `t = 0.00s`: `canvasAvgLuma = 0.0` (`maxRgb = 0`) — pure black.
- `t = 0.75s`: `canvasAvgLuma = 57.076` (`maxRgb = 190`) — smooth mid fade-in.
- `t = 88.75s`: `canvasAvgLuma = 27.692` (`maxRgb = 128`) — smooth mid fade-out.
- `t = 90.00s`: `canvasAvgLuma = 0.0` (`maxRgb = 0`) — pure black.

### C. All 7 Targeted 1:1 Seam Crops (`qa/preflight/crops/`, `640×420` from `1280×536`)
- **`crop_a_parliament_seawall.png` (10/10):** Razor-clean horizontal ashlar limestone seawall dropping into obsidian mirror lagoon; zero speckled strip. (Tiny black speck appears only at the very bottom edge `y ≈ 99.5%` of `crops_full/crop_a`.)
- **`crop_b_bluehour_lanterns_station.png` (7.5/10 — BLOCKER):** Station 2,800K timber glow and lagoon reflections are gorgeous, but the **two parallel vertical dotted white lines** are clearly visible in the upper-left sky (`x ≈ 2%–14%, y ≈ 0%–14%`) and in `crops_full/crop_b` (`x ≈ 26% & 31%`).
- **`crop_c1_station_underdeck.png` (10/10):** Zero floating stubs, zero white pole poke-throughs, clean travertine columns with capitals & plinths, recessed dark obsidian reflecting pool.
- **`crop_c2_station_staircase.png` (10/10):** Crisp readable metallic/terrazzo staircase treads with warm illuminated nosings, L0 Maglev parked cleanly beside yellow safety line.
- **`crop_d_station_fascia_shore.png` (10/10):** Smooth travertine platform fascia (zero zebra striping), clean stepped shoreline dropping into mirror water (zero speckled strip).
- **`crop_e1_colosseum_clearance.png` (10/10):** Clean voxel alley clearance between Colosseum timber scaffolding, Marble Temple, and Aqueduct — zero overlap/clipping.
- **`crop_e2_pelican_tires.png` (9.5/10 via `03_t20.0` + `crop_e2`):** Oversized Pelican scale preserved (`height = 2.54m`), crisp wheel spokes/chain/cruiser frame. *(Note: the requested seam camera `[px+2.2, 2.1, pz+2.4]` at `t=20s` landed straddling the south causeway parapet because the pelican rides on the south lane `z=9.76` near parapet `z≈11.8`; unobstructed view in `03_t20.0_act2_pelican_promenade.png` and `preview_act2_pelican.mp4` confirms clean rubber contact on the stone paving.)*

### D. 3 Muxed 24 fps Motion Preview Clips (`1280×536`, H.264 High + AAC 48kHz stereo)
- **`preview_act2_pelican.mp4`** (`t = 20.5..21.0s`, 12/12 frames, 0 dropped, 0 errors, `ffprobe=OK`): Silky-smooth 24fps Pelican pedaling & parallel camera glide; rock-solid Parliament mirror reflection; zero shadow crawl or flicker; clean A/V sync.
- **`preview_act3_station.mp4`** (`t = 37.5..38.25s`, 18/18 frames, 0 dropped, 0 errors, `ffprobe=OK`): Gorgeous smooth 24fps glide alongside L0 Maglev under the glowing timber diagrid canopy; zero pop-in, zero lighting flicker; clean Doppler/orchestral audio sync.
- **`preview_act6_lanterns.mp4`** (`t = 81.0..81.75s`, 18/18 frames, 0 dropped, 0 errors, `ffprobe=OK`): Silky-smooth blue-hour lagoon pan with warm 2,800K glowing station reflection and finale orchestral swell — **confirms the two parallel vertical dotted lines in the upper-left sky pan persistently in 3D world space across all 18 frames.**

### E. Audio Audit (`audio/master_soundtrack.wav`)
- **Format (`ffprobe`):** `pcm_s24le`, `48000 Hz`, `2 ch`, `90.000000s`, `25,920,044 bytes` (`2304 kbps`).
- **EBU R128 (`ffmpeg ebur128=peak=true`):**
  - Integrated Loudness: **`-13.8 LUFS`** (right on streaming cinema target `-14.0 LUFS`)
  - Loudness Range (LRA): **`13.0 LU`** (expressive cinematic dynamic arc)
  - True Peak: **`-1.3 dBFS`** (clean headroom below `-1.0 dBTP`)

### F. Operational / Performance Telemetry Note (`export/render4k.mjs`)
- On this 2-vCPU (`Intel Xeon @ 2.30 GHz`, `7.8 GiB RAM`) SwiftShader VM:
  - `--workers 2` at `1280×536 quality=high` caused severe CPU/RAM contention (`2` SwiftShader instances fighting over 2 cores -> ~50s/frame effective, hitting the 600s command timeout after only 12 frames total and leaving orphaned Chrome processes if SIGKILLed).
  - `--workers 1` saturated both cores cleanly via SwiftShader internal threads (`164% CPU`) at **`20–30s/frame`** (`0.03–0.05 fps`, 12–18 frames in 6.5–7.5 min).
  - *Note:* Clips were rendered at `0.5s–0.75s` (12–18 frames @ 24fps) to fit cleanly within command timeouts once the two Stage A blockers were already confirmed; full 2.5–3.0s previews at `1280×536 quality=high` require ~25–35 minutes each on 2-core SwiftShader (and a 2,160-frame 4K 4-subframe master will require sharded/cloud execution or much faster hardware).

---

## 3. Targeted Actionable Fix Assignments (Required Before Re-Verification & 4K Unlock)

### 1) `@director-audio` — Fix Act 3 Overpass Camera Collision & Minor Framing Polish (`src/film.js`)
- **CRITICAL (`t = 42.5–45.0s`, `k=17` & `k=18` in `ONE_TAKE_KNOTS`):**
  - Currently `k=17` (`viaductPoint(-8.5, 11.5, 13.05)`) and `k=18` (`viaductPoint(10.0, 11.5, 13.15)`) fly right through the pedestrian overpass deck (`y ≈ 12.6–13.0`), frosted glass balustrade (`y ≈ 13.0–14.2`), and vertical steel hanger rods (`d = 11.5`), producing the severe obstruction seen in `07_t43.0_act3_station_interior.png`.
  - **Fix:** Route `k=17` and `k=18` cleanly **underneath** the overpass deck along the wide open concourse walkway (or outside the glass/hanger plane), e.g., drop `y` to `~10.8–11.2` and offset `d` cleanly into the open platform aisle (clearing the staircase, glass wall, and vertical cables by `>= 1.2m`!), and verify `t = 41.0, 42.5, 43.0, 44.0, 45.0s` have 100% unobstructed sightlines of the L0 Maglev and timber diagrid!
- **POLISH (`t = 25.0–27.5s`, `k=10` & `k=11`):** Raise `target.y` slightly (`+1.2–1.5m`) or widen `fov` by `+2°` so Parliament's central spire has ~5% sky headroom instead of kissing `y = 0` at `t = 26.0s`.
- **POLISH (`t = 52.5–55.0s`, `k=21` & `k=22`):** Adjust target/arc slightly so Act 4 frames the ornate front/corner of Sensō-ji and full 5-story pagoda eaves cleanly rather than the blank rear plaster wall and clipped right eaves at `t = 53.0s`.
- **OPTIONAL AUDIO POLISH (`audio/audio_synth.py`):** Gently elevate diegetic organic foley layers (bicycle freewheel clicks in Act 2, lagoon water lapping, distant birds in Act 6) by +2–3 dB relative to the synth pad bed and soften the glassy FM upper harmonics in Acts 2 & 5 while preserving the `-14 LUFS` / `<= -1.0 dBTP` master calibration.

### 2) `@world-architect` — Eliminate Blue-Hour Vertical Dotted Star Lines & Stray Lagoon Black Square
- **CRITICAL (`src/shaders/skyShader.js` lines 28–32 & 155–160):**
  - `hash21(vec2 p)` multiplies integer `starGrid = floor(...)` by `vec2(127.1, 311.7)`. Every multiple of `10` in `p.x` (`10, 20, 30, ...`) yields an exact integer (`1271.0`, `2542.0`, ...), causing `fract(p * vec2(127.1, 311.7))` to collapse to `0.0` / `0.999999` and light up **two parallel vertical dotted columns of stars** straight up the blue-hour sky!
  - **Fix:** Replace `hash21` with a non-resonant Dave Hoskins hash (e.g., `vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z);`) AND hash on 3D spherical cell coordinates `floor(dir * 260.0)` with sub-cell radial falloff so stars render as crisp, organic, isotropically scattered pinpoints with **zero** vertical lines or projection distortion!
- **MODERATE (Lagoon Water / Parliament Reflection — `frames/01_t03.0`, `frames/12_t86.0`, `crops_full/crop_a`):**
  - Locate and remove the tiny stray ~5×5px solid black square sitting at a fixed world position in the mirror lagoon directly in front of Parliament's right wing (`x ≈ -36..-28`, `z ≈ -20..-12`, `y ≈ 0`).

---

**Next Step:** Once `@director-audio` and `@world-architect` apply the fixes above and rebuild `dist/`, re-run Stage A Pre-Flight on the fixed shots (`t = 26s, 42–45s, 53s, 82s, 86s` + `preview_act3_station.mp4` covering the overpass pass + `preview_act6_lanterns.mp4`) to confirm `>= 9.2/10` across every gate and unlock 4K Dual-Master rendering!
