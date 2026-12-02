# The Continuum Lagoon: Masterwork Plan

*Executor: Claude, in this cloud session. Starting point: `main` @ `f61e3a9`. Status: plan only, not started.*

**Goal:** turn the Continuum Lagoon from an impressive tech demo into a world and a film that look like the work of a small, obsessive studio. Three outputs: a 4K film, a vertical Reels cut, and a live interactive site.

**Principle:** quality beats scope. Finish fewer things to an exceptional standard rather than touch everything.

---

## 0. What this container can and can't do (measured, not assumed)

| Fact | Consequence |
|---|---|
| 4 CPUs, 15 GB RAM, **no GPU**. WebGL runs on SwiftShader (software rendering). | I can render and inspect every frame, but slowly. |
| A 1280×720 frame takes **7–14 s** to render; first load takes **~47 s**. | Iterate on low-res keyframes and animatics; save full-quality renders for the end. |
| The film master (3840×1608, 4 motion-blur subframes, ~110 s at 24 fps = 2,640 frames) would take roughly **190 hours on this machine alone**. | The final render needs parallel workers (§9). Speed-ups in Phase 1 will also cut it. |
| ffmpeg has libx264, libx265 and ProRes. Chrome and Playwright are installed. | Encoding, QA capture and the export pipeline all work here. |
| No real GPU, phone or display. | **I can't measure real-device fps or how it feels.** You'll test the live link on your phone or PC at checkpoints. |
| Long session; my context gets summarized as it grows. | I keep `HANDOFF.md` current and push often, so nothing exists only in my head or in this container. |

---

## 1. Working rules for myself

1. **Branch:** all work goes on `ccr-ae8747c7-406ip2`. I commit and push after every phase, and after any change I'd hate to lose.
2. **Handoff file:** `HANDOFF.md` lists what's done, what's in progress, the exact next step, known issues, and how to run QA. I update it every phase.
3. **Look before claiming:** every visual change is verified by rendering screenshots and actually looking at them. Before/after JPGs go to `review/phase-N/`, 300 KB or less each.
4. **Checkpoints with you:** at the end of every phase I send you 3–6 images and a 5-line summary. Anything outward-facing (enabling Pages, a Release, render workers, merging to `main`) waits for your OK.
5. **Do not regress:**
   - The Parliament.
   - The pelican: rig, pedalling, basket.
   - The opening wide composition.
   - The deterministic hooks (`__WORLD_DIRECTOR__`, `__setFrameTime`, `__WORLD_RENDER_FRAME__`, `__WORLD_READY__`, `__WORLD_ERROR__`).
   - The adapter contract.
   - The `render4k` / `render_audio` pipeline.
   - The guardrails in `discovery/audit_report.md` §4, in particular no global `ShaderChunk` mutation.
6. **Stay in the world's voice:** sunlit heritage meets solarpunk. No neon, no space, nothing borrowed from outside franchises.
7. **Source repos are ground truth.** `vendor_sources/` is gitignored and isn't here, so I re-clone the 7 source repos read-only for reference: `Sakura-`, `Parlament-`, `Tokyo-city`, `Birdy`, `Train-`, `City-`, `High-speed-2-`.

---

## 2. Phase 1: Correctness and speed

Nothing visual changes until this is green.

1. **Fix the GL errors.** Currently about 250 `GL_INVALID_OPERATION … texture format vs sampler type` errors per frame.
   - **Which draws fail:** the station `Decks/RoofFrame/Plaza/BridgeAndWalks/DendriformColumns/RoofGardenSoil`, Roma `VoxelArchitecture/Details/BrazierFlames`, and every L0 car.
   - **Where:** both the `LagoonPlanarReflectionHDR` target and the main composer target.
   - **Method:** bisect by material and texture unit until I find the mis-bound texture, then fix it where it starts.
   - **Proof:** a per-mesh error dump before and after.
2. **Shadows:** `PCFSoftShadowMap` was removed in three 0.187. Switch to a supported type and retune bias and softness.
3. **Speed:**
   - Profile startup and frame cost, and find what dominates: procedural CanvasTextures, lofts, voxel meshing, PMREM, the reflection pass.
   - Cache or bake procedural textures, precompile shaders with `compileAsync`, and drop reflection-pass work the water doesn't need.
   - Add a loading screen with real progress.
   - **Targets:** first load under 20 s and frame time cut by at least 30% in SwiftShader. These are proxies; real-GPU numbers come from your test.
4. **Harden QA:** `qa/verify.mjs` fails on any WebGL error or warning, on `__WORLD_ERROR__`, or on a missing hero.

📸 **Checkpoint:** error count before and after, timing table, unchanged-look comparison.

---

## 3. Phase 2: Diorama scale doctrine (decided: Miniatur-Wunderland style)

**Decision:** the playful diorama scale is the magic, so I keep it. The pelican stays the oversized star, and buildings stay miniaturised so they all fit around one lagoon. I write the doctrine into `world_layout.json` as `scaleDoctrine`, so the scale mixing is deliberate and stays consistent rather than accidental.

**Rules:**
- **Characters are scaled to be seen.** The pelican and its bike stay at their current hero size. Nothing shrinks the pelican.
- **Architecture is a miniature set.** Each landmark keeps the scale that fits the lagoon. It only has to look right next to its own nearby props: lanterns, benches, railings and steps are sized to their own building, not to the pelican.
- **Each zone is consistent internally.** The L0 train fits inside the Emerald Valley platforms and its guideway. Sensō-ji's lanterns, gate and halls match each other. The Colosseum, temple and aqueduct share one voxel scale.
- **The bike and the train never share a close-up.** They can both appear in wide and establishing shots, where the mixed scale reads as charm. In any medium or close shot, only one of them is in frame. A QA check enforces this, using projected screen size at each tour keyframe.

**Automated checks:**
- The train fits the platform.
- Each zone's props are in proportion to that zone.
- No close-up frame shows both the pelican and the L0 above a set screen-size threshold.

📸 **Checkpoint:** an aerial diorama shot of the whole lagoon, plus each zone's props shown next to its building.

---

## 4. Phase 3: Layout and composition

- **Separate the Colosseum, temple and aqueduct.** They currently overlap. Make them a breathing ensemble joined by paving, and add an automated no-intersection check with an allowlist for intended joins.
- **Sensō-ji precinct.** Check a top-down orthographic shot against `Tokyo-city/src/specs.py`: approach, then Hōzōmon, then Jōkōrō, then Hondo; pagoda to the west; 28 ishidōrō lanterns. If it was compressed, restore it.
- **Connect the maglev.** The guideway runs continuously into the station deck, and the train arrives, dwells and departs. The double track should read as one guideway, not two unrelated bridges.
- **Sight lines.** Every hero is legible in the establishing shot. Every hero anchor shows at least one other hero in the background. No foreground clutter, such as the roundel edge in the Sensō-ji shot.

📸 **Checkpoint:** top-down plan plus the 7 anchor shots.

---

## 5. Phase 4: Hero fidelity (everyone up to the Parliament's level)

For each hero: study the source repo's renders and code, list its 5 signature details, and make each one read in the anchor shot.

- **Sensō-ji:**
  - Thin, sweeping kawara roofs with tile courses, deep eaves with rafter tails, the concave sori curve and corner lift.
  - A visible red chōchin lantern at Hōzōmon.
  - Incense wisps rising from the Jōkōrō.
  - Wind-bells on the pagoda.
- **Sakura:**
  - Replace the glowing fairy-light dots with soft pink flower clusters: no emissive, translucency only when backlit.
  - Weeping curtains that thin toward the tips.
  - Petals drift down and settle on the koi pond, with koi visible under the surface.
- **Station:**
  - Planted roof meadows instead of the flat green carpet.
  - Believable glass on the gridshell.
  - The tree-columns lit as the signature.
- **Roma Aeterna:**
  - An intentional, jewel-like voxel miniature with crisp ambient occlusion.
  - Arena interior readable from above.
  - Flowing aqueduct water.
  - Braziers lit at blue hour.
- **L0 maglev:**
  - True scale, clearcoat with the indigo livery.
  - Lit headlamps and cabin windows, a visible levitation gap.
  - Speed that reads: motion blur and air shimmer.
- **Pelican:** protect the model. Add a full promenade route, a bicycle bell, and feathers moving in the wind.
- **Parliament:** protect the model. Add window glow and façade uplighting at blue hour.

📸 **Checkpoint per hero:** before and after at the anchor shot.

---

## 6. Phase 5: Environment and light (the glue)

- **One sun, one arc.** Replace the per-chapter mood swaps (sky jumping pink → amber → grey-blue) with a single time-of-day arc: golden hour, then sunset, then blue hour. Hero moods may nudge exposure and fog only.
- **Sky:** clouds lit by the sun, a sun disc and glow, and the first stars at the end.
- **Mountains:** real ridgelines with erosion detail and forested near slopes, fading with distance, instead of flat cut-out layers.
- **Shorelines:** remove the black speckled bands. A gradient from grass to soil to wet stone to tinted shallows to deep water.
- **Water:** keep the mirror, add wind-ripple patches and sunset glints.
- **Life:** a flight of birds, koi, drifting petals, fireflies at blue hour, mist in the hollows.
- **Vegetation:** a consistent set of stylised trees to replace the generic low-poly ones, and grass that moves in the wind.

📸 **Checkpoint:** a strip of 6 frames across the time-of-day arc, plus the establishing shot before and after.

---

## 7. Phase 6: The film, "The Pelican's Evening Round"

At the end of the day, the pelican delivers bread around the lagoon. The camera hands off from it to each landmark and back again. 90–120 s, 2.39:1.

1. **Cold open (0–8 s).** Black, then a bicycle bell. Macro of the basket and the pelican's eye, then rack focus out to the golden-hour lagoon.
2. **Establishing (8–20 s).** High glide over the whole archipelago.
3. **Országház (20–34 s).** The pelican on the quay; the camera skims the water; the Parliament and its reflection.
4. **Maglev (34–50 s).** The camera leaves the pelican on the quay and lifts. A wide shot shows the L0 gliding across the lagoon viaduct, with the pelican only a tiny figure far below, then the train slides into Emerald Valley and the camera rises through the gridshell. The bike and the train never share a close-up.
5. **Sensō-ji and sakura (50–72 s).** Sunset. The temple bell sounds, incense curls, and petals fall across the koi pond as the pelican passes beneath the branches.
6. **Roma Aeterna (72–86 s).** Blue hour begins and the braziers ignite. Orbit over the arena.
7. **Finale (86–110 s).**
   - Paper lanterns float out across the lagoon (tōrō nagashi).
   - The landmarks light up one after another.
   - The pelican stops on the causeway.
   - The camera pulls back to the whole glowing lagoon, and the film fades out on the last bell.

**Camera craft:**
- One motivated, eased move per shot.
- 24–85 mm equivalent lenses.
- Deterministic depth of field with focus pulls.
- No stretch longer than 1.5 s without a clear subject.

**How I'll iterate:**
- A keyframe strip (1 frame per second at 640 px, about 15 min to render).
- A low-res animatic (480×200, 12 fps, about 1–1.5 h in the background) to judge rhythm.

📸 **Checkpoint:** keyframe strip and animatic MP4 sent to you before any final render.

---

## 8. Phase 7: Sound

Extend `export/render_audio.mjs`, keeping its sample-accurate sync to the director timings.

- **Cues:**
  - Bicycle bell and freewheel ticks.
  - Water lapping.
  - A Doppler whoosh on the exact frame of the maglev pass.
  - The bonshō bell.
  - A koto motif.
  - Wind in the sakura.
  - Crickets at blue hour.
  - A swell for the finale.
- **Mastering:** -14 LUFS integrated, true peak at -1 dBTP or lower, measured with ffmpeg `loudnorm`/`ebur128`.
- **Interactive mode:** `src/audio.js` uses the same cues.

📸 **Checkpoint:** animatic with the final mix.

---

## 9. Phase 8: Final renders and delivery

**Render farm (decision B).** Split the master into frame ranges and render them in parallel, then I stitch and encode.

- **Option 1 (recommended):** GitHub Actions on this public repo. Free for public repositories, about 20 jobs in parallel, each renders a frame range with SwiftShader and uploads its frames as an artifact. Needs a workflow file and your OK.
- **Option 2:** parallel cloud render sessions, like the TON 618 workers: about 10–12 sessions each rendering a range and pushing to its own branch.
- **Fallback:** if neither is allowed, render here at 2560×1072 with 2 subframes, roughly 1–2 days in the background, and say so plainly.

**Deliverables:**
- 4K master: 3840×1608, 24 fps, 4 subframes, 10-bit H.265.
- 1080p H.264 web copy.
- 9:16 Reels cut: 1080×1920, 30–45 s, with its own reframed moves.
- 10 stills at 4K plus a titled poster.
- Live site on GitHub Pages: loading screen, tour and free-explore modes. This needs your OK to enable Pages.
- Big files go in a GitHub Release, not the git history.
- README with the poster, links, controls, and credit to every source repo.

📸 **Checkpoint:** poster and stills first, then the master, then the Reels cut.

---

## 10. Definition of done

- [ ] Zero WebGL errors in a full QA pass (SwiftShader); you've confirmed it runs smoothly on your own phone or PC.
- [ ] The diorama `scaleDoctrine` is written down, the per-zone scale checks pass, and the pelican stays the oversized star.
- [ ] No unintended intersections.
- [ ] Each anchor shot shows that hero's 5 signature details plus at least one other hero.
- [ ] One continuous time-of-day arc, with no palette jumps.
- [ ] No black shoreline bands; no cut-out mountains.
- [ ] The film follows the pelican; the bike and the train never share a close-up; no subject-less stretch longer than 1.5 s.
- [ ] Audio at -14 LUFS, with every cue on its frame.
- [ ] Master, web copy, Reels cut, stills, poster and live site all delivered and linked from the README.
- [ ] `HANDOFF.md` is current and everything is pushed.

---

## 11. Order, and what ships if time runs short

**Order:** 1 → 2 → 5 → 6 → 3 → 4 (Sensō-ji, sakura, station, Colosseum, maglev) → 7 → 8.

**Minimum shippable result:** Phases 1, 2, 5 and 6, plus the poster and a master at whatever resolution the render route allows. Delivered honestly, with what's left listed in `HANDOFF.md`.

---

## 12. Decisions for you (say "go" to accept the defaults)

- **A. Scale.** ✅ Decided: diorama / Miniatur-Wunderland scale. The pelican stays the oversized star, and the bike and the train are kept out of the same close-up.
- **B. Final render.** GitHub Actions parallel render. *(default)*
  *Alternatives:* parallel cloud sessions, or the slower lower-res render here.
- **C. Story.** "The Pelican's Evening Round" with the paper-lantern finale. *(default)*
  *Alternative:* a pure architectural tour.
- **D. Where work lands.** This branch, with a pull request into `main` at the end. *(default)*
  *Alternative:* push straight to `main`.
