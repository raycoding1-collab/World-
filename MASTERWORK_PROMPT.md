# The Continuum Lagoon: Masterwork Pass

You are the lead technical artist, film director and graphics engineer finishing **The Continuum Lagoon**, the Three.js world in this repo (`World-`, starting point: commit `f61e3a9` on `main`). It combines 7 hero creations from earlier projects around one mirror lagoon, and `export/render4k.mjs` turns its cinematic tour into a 4K film.

The foundation is strong: the world loads, all 7 heroes are integrated, and the 90-second tour plays end to end. Your job is to take it from an impressive tech demo to a world and film that look like the work of a small, obsessive studio.

**Quality beats scope.** Finishing fewer things to an exceptional standard is better than touching everything. When you have to choose, follow the priority order in §11.

---

## 0. Ground rules (read before writing any code)

1. **Push early, push often.** Commit and push at the end of every phase at minimum, and after any change you would hate to lose. The last pass almost ended with none of its work on GitHub. Work that isn't pushed is lost.
2. **Keep a handoff file.** Keep `HANDOFF.md` at the repo root up to date: what's done, what's in progress, the exact next step, known issues, and how to run QA. Update it and push at every phase, and immediately if your context or token budget is getting low. A fresh agent must be able to continue from `HANDOFF.md` alone.
3. **Look before you claim.** Verify every visual change by rendering QA screenshots (`npm run qa`) and actually looking at them. Never mark a visual task done from code alone. Commit a small curated before/after set per phase to `review/phase-N/` as JPGs of 300 KB or less each. (`qa/pass_*` is gitignored, which is fine.)
4. **Protect what already works.** None of these may regress:
   - The Parliament's silhouette, materials and spires.
   - The pelican: rig, pedalling IK, feathers, basket of baguettes, cherry-red cruiser.
   - The establishing wide composition with the Parliament reflected in the lagoon.
   - The deterministic hooks: `window.__WORLD_DIRECTOR__`, `__setFrameTime`, `__WORLD_RENDER_FRAME__`, `__WORLD_RENDER_MOTION_BLUR_FRAME__`, `__WORLD_READY__`, `__WORLD_ERROR__`.
   - The adapter contract in `src/adapters/index.js`, and the `render4k.mjs` / `render_audio.mjs` pipeline.
   - The integration guardrails in `discovery/audit_report.md` §4. In particular, nothing may mutate `THREE.ShaderChunk` globally.
5. **Stay in the world's voice:** sunlit heritage meets solarpunk. No neon, no space, no new outside franchises. Every new element must belong to one of the existing zones or connect them.
6. **The originals are the reference.** `vendor_sources/` holds the source repos. When fidelity is in question, go back to that hero's original code and renders.

---

## 1. Phase 1: Correctness and performance (nothing else until this is green)

An independent review (headless Chrome, SwiftShader WebGL) found:

- **About 250 `GL_INVALID_OPERATION: glDrawElements: Mismatch between texture format and sampler type` errors per frame**, until Chrome stops reporting them.
  - **Which draws fail:** Emerald Valley station meshes (`Decks:*`, `RoofFrame:*`, `Plaza:*`, `BridgeAndWalks:*`, `DendriformColumns:*`, `RoofGardenSoil:*`), Roma Aeterna (`RomaAeternaVoxelArchitecture`, `RomaAeternaDetails`, `RomaBrazierFlames`) and every L0 SCMaglev car.
  - **Where:** in both the lagoon reflection target (`LagoonPlanarReflectionHDR`) and the main `EffectComposer` target.
  - **What to do:** find the root cause and fix it where it starts, not by silencing it. The usual culprit is a depth, shadow or integer texture bound where the shader expects `sampler2D`, or the reverse. Confirm the fix on a real GPU as well as SwiftShader.
- **Obsolete shadow setting:** `PCFSoftShadowMap has been removed` in three 0.187. Choose a supported shadow type on purpose (PCF or VSM) and retune bias and softness so contact shadows stay crisp and acne-free.
- **Slow first load:** about 47 s to the first frame under software rendering.
  - Profile what runs at startup: procedural CanvasTextures, lofts, voxel meshing, PMREM.
  - Cache or bake procedural textures, build distant geometry lazily or in a worker, and precompile shaders with `renderer.compileAsync`.
  - Add a tasteful loading screen with real progress.
- **Harden `qa/verify.mjs`:** fail the pass on any WebGL error or warning in the console, if `__WORLD_ERROR__` is set, or if any hero handle is missing.

**Exit criteria:**
- Zero GL errors across a full QA pass.
- First frame in 8 s or less on a mid-range desktop GPU.
- 60 fps or more at 1080p on desktop.
- 30 fps or more on a recent phone with `quality=medium`.

---

## 2. Phase 2: One coherent scale

Today every hero has its own `targetScale`:

| Hero | `targetScale` |
|---|---|
| Parliament | 0.31 |
| Station | 0.40 |
| L0 maglev | 0.40 |
| Sensō-ji | 0.55 |
| Colosseum | 0.66 |
| Sakura | 1.09 |
| Pelican | 1.35 |

The result is that the maglev, about 1.4–1.5 m tall per `world_layout.json`, is **shorter than the pelican on its bicycle** at about 2.4 m. Choose **one** scale rule, write it at the top of `world_layout.json` as `scaleDoctrine`, and make everything obey it.

**Recommended rule:**
- 1 unit = 1 m.
- Movable and human-scale things are true size: pelican plus bike about 1.9–2.2 m tall, an L0 car about 3.5 m tall, railings 1.0–1.1 m, lanterns and benches at real size.
- Architecture may be scaled down uniformly, but only while every doorway stays at least 2.1 m tall, stair risers stay around 0.15–0.20 m, and the whole 4-car L0 consist fits inside the station platforms.
- Enlarge the terrain, lagoon and mountain ring as needed, and re-author every camera anchor to match.

**Add automated scale checks to QA**, measured from live bounding boxes: pelican height, car height, platform length at least the consist length, and door height for each building.

**Exit criteria:** a QA "scale lineup" image showing all heroes side by side on a flat plane, with a 1.8 m human silhouette and a 10 m grid.

---

## 3. Phase 3: Layout and composition

- **Nothing intersects by accident.** The Colosseum and the marble temple/aqueduct currently overlap on their round platform. Turn them into a readable ensemble: three distinct pieces with room to breathe, joined by paving. Add a QA check that sub-assembly bounding boxes don't interpenetrate, except for joins on an allowlist.
- **Sensō-ji precinct plan.** Check the layout with a top-down orthographic QA shot against `vendor_sources/Tokyo-city/src/specs.py`:
  - Approach path, then Hōzōmon gate, then the Jōkōrō incense burner, then the Hondo main hall.
  - The pagoda about 50 m west of the Hondo, at the doctrine scale.
  - The stone approach lined with 28 ishidōrō lanterns.
  - If the layout was compressed, restore it.
- **The maglev must visibly connect.** The guideway flows continuously into the station's elevated deck, and the train arrives, dwells at the platform, and departs. The two parallel decks in the current L0 anchor shot read as two unrelated bridges. Make them read as one double-track guideway.
- **Sight lines.**
  - From the establishing camera, every hero is legible and none is cropped.
  - From each hero's anchor shot, at least one other hero is visible in the background. That is what makes it *one* world.
- **Clean foregrounds.** Remove clutter from anchor shots. For example, the edge of the causeway roundel cuts into the bottom of the Sensō-ji shot.

---

## 4. Phase 4: Hero fidelity (bring every hero up to the Parliament's level)

For each hero, open the original repo's best renders and code, list its **5 most characteristic details**, and make sure each one reads in the hero's anchor shot. Specific notes:

- **Sensō-ji.**
  - The roofs read as thick blocks. Rebuild them as thin, sweeping kawara roofs: visible tile courses (geometry or normal map), deep eaves showing rafter tails, ridge ornaments, the concave sori curve and an upturned corner lift.
  - The Hōzōmon's giant red chōchin lantern must be clearly visible.
  - Incense wisps rise from the Jōkōrō.
  - The pagoda's wind-bells catch the light.
- **Yūzakura sakura.**
  - The blossoms currently read as glowing fairy-light dots (emissive plus bloom). They must look like soft pink flower clusters: no emissive, translucency only when backlit by the sun, clumped five-petal flowers along the weeping curtains, with density thinning toward the tips.
  - Petals drift down and settle on the koi pond, and the koi are visible under the surface.
  - Keep the red bridge and the lanterns.
- **Emerald Valley station.**
  - The green roof patches read as flat carpet. Plant them: meadow or sedum with height variation and soft edges.
  - The glass gridshell needs believable reflection and a slight tint.
  - The dendriform tree-columns are the signature, so light them.
- **Roma Aeterna.**
  - Lean into the voxel look as an intentional, jewel-like miniature: crisp voxels with ambient occlusion, the arena interior readable from above, the aqueduct carrying visibly flowing water, and braziers that glow at blue hour.
- **L0 SCMaglev.**
  - True scale, pearl-white clearcoat with the indigo livery.
  - Headlamps and cabin windows lit at blue hour, and the levitation gap visible.
  - Convincing speed: motion blur and a subtle air shimmer.
- **Pelican.**
  - Protect it; it becomes the film's protagonist (§6).
  - Give it a route around the full promenade circuit, a bicycle bell, and subtle feather motion in the wind.
- **Országház.**
  - Protect the model.
  - Window glow that comes on at blue hour, warm uplighting on the façade, and its famous full reflection in still water.

---

## 5. Phase 5: Environment and light (the glue)

- **One continuous sun, not per-hero moods.** Today each chapter swaps a mood preset, so the sky jumps between pink, amber and grey-blue. Replace that with a single **time-of-day arc across the film: late golden hour, then sunset, then blue hour.** Hero moods may only nudge exposure and fog, never flip the palette.
- **Sky:** layered clouds lit by the low sun (cirrus streaks plus a few soft cumulus), a sun disc with atmospheric glow, and the first faint stars at the very end.
- **Mountains:** the current flat cut-out layers become real ridgelines, with varied silhouettes, erosion detail, forested near slopes and aerial perspective that fades with distance.
- **Shorelines:** remove the black speckled bands. Build a gradient from grass to soil to wet stone or sand to tinted shallows to deep water, with subtle ripples where water meets stone.
- **Water:** keep the mirror, and add wind-driven ripple patches (cat's paws) that break the reflection in places, plus fine specular glints at sunset.
- **Life:**
  - Egrets or other pelicans crossing the sky at key moments.
  - Koi in the ponds.
  - Petals drifting near the sakura.
  - Fireflies at blue hour.
  - Low mist in the hollows.
- **Vegetation:** the generic low-poly trees clash with the detailed heroes. Replace them with higher-quality stylised pines and broadleaf trees under one art direction, plus instanced grass that moves in the wind.

---

## 6. Phase 6: The film needs a story

Re-author the acts in `src/director.js` around one through-line: **"The Pelican's Evening Round."** At the end of the day, the pelican delivers bread around the lagoon. The camera hands off from the pelican to each landmark and back again. Run time 90–120 s, aspect ratio 2.39:1.

**Shot spine** (adapt freely, but keep the arc):

1. **Cold open (0–8 s).** Black. A single bicycle bell. Macro shot of the basket, a baguette and the pelican's eye, then rack focus out to the golden-hour lagoon.
2. **Establishing (8–20 s).** High glide revealing the whole archipelago, sun low on the horizon.
3. **Országház (20–34 s).** The pelican rides along the quay while the camera skims the water. The Parliament and its reflection fill the frame.
4. **Maglev (34–50 s).** The L0 sweeps across the viaduct above the pelican, timed so train and pelican share one frame. It glides into Emerald Valley and dwells, and the camera rises through the gridshell.
5. **Sensō-ji and sakura (50–72 s).** Sunset. The temple bell (bonshō) sounds, incense curls, and petals fall across the koi pond. The pelican passes beneath the weeping branches.
6. **Roma Aeterna (72–86 s).** Blue hour begins and the braziers ignite. Orbital graze over the arena.
7. **Finale (86–110 s).** Blue hour.
   - Paper lanterns drift out across the lagoon (tōrō nagashi).
   - The landmarks light up one after another.
   - The pelican stops on the causeway.
   - The camera pulls back to the whole glowing lagoon and its reflection, and the film fades out on the last bell.

**Camera craft:**
- One motivated move per shot, eased in and out, with no sudden yaw.
- Realistic lenses, roughly 24–85 mm equivalent.
- Deterministic depth of field with focus-pull keyframes on close shots.
- No stretch longer than 1.5 s without a clear subject.

---

## 7. Phase 7: Sound

Extend `export/render_audio.mjs`, keeping its sample-accurate sync to the director timings.

- **Cues:**
  - Bicycle bell and freewheel ticks.
  - Water lapping against stone.
  - A Doppler whoosh landing on the exact frame of the maglev pass.
  - The bonshō bell at Sensō-ji.
  - A koto motif.
  - Wind in the sakura.
  - Crickets at blue hour.
  - A swell for the finale.
- **Mastering:** -14 LUFS integrated, true peak at -1 dBTP or lower.
- **Interactive mode:** `src/audio.js` plays the same cues while exploring.

---

## 8. Phase 8: Deliverables

- **4K master:** `npm run render:4k` at 3840×1608, 24 fps, 4-subframe motion blur, 10-bit H.265. Also a 1080p H.264 web copy.
- **9:16 vertical cut for Reels:** 1080×1920, 30–45 s, with its own reframed camera moves. Do not just crop the master.
- **Stills:** 10 hero stills at 3840×2160, plus a titled poster frame.
- **Live interactive site on GitHub Pages:** loading screen, tour and free-explore modes, works on a phone.
- **Large files** (videos, big stills) go in a GitHub Release, not the git history.
- **README:** the poster, links to the live site and the film, controls, and credit to every source repo.

---

## 9. Definition of done (every box must be checked, with evidence in `review/`)

- [ ] Zero WebGL errors or warnings across a full QA pass, on SwiftShader and on a real GPU.
- [ ] First frame in 8 s or less (desktop GPU); 60 fps or more at 1080p (desktop); 30 fps or more on a phone (`medium`).
- [ ] `scaleDoctrine` documented, scale assertions passing, and the scale lineup image committed.
- [ ] No unintended intersections (automated check passes).
- [ ] Every hero anchor shot shows all 5 of that hero's characteristic details, plus at least one other hero in the background.
- [ ] A single continuous time-of-day arc, with no palette jumps between chapters.
- [ ] No black shoreline bands, and no flat cut-out mountains.
- [ ] The film follows the pelican through-line; no frame goes without a subject for more than 1.5 s; the maglev and pelican share a frame.
- [ ] The soundtrack measures -14 LUFS and hits every sync cue on the right frame.
- [ ] 4K master, web copy, vertical cut, 10 stills, poster and live site all delivered and linked from the README.
- [ ] `HANDOFF.md` is current, and everything is pushed.

---

## 10. Reporting after each phase

Commit and push. Put 3–6 before/after screenshots in `review/phase-N/`. Write a summary of 5 lines or less covering what changed, what you verified and how, and what's still open. Update `HANDOFF.md`.

---

## 11. Priority order if time or budget runs short

1. Phase 1: correctness and performance.
2. Phase 2: one scale.
3. Phase 5: the time-of-day arc, shorelines and sky.
4. Phase 6: the story-driven film.
5. Phase 3: layout and composition.
6. Phase 4: hero fidelity, in this order: Sensō-ji, sakura, station, Colosseum, maglev.
7. Phase 7: sound.
8. Phase 8: deliverables.

Even if everything else slips, ship at least the 4K master and the poster from whatever state is done, pushed, with an honest `HANDOFF.md`.
