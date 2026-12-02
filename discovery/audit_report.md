# Phase 1 Discovery & Ruthless Curation Audit Report

**GitHub Owner:** `raycoding1-collab`  
**Audit Date:** 2026-12-01 (Revised Curation Pass)  
**Workspace:** `/home/antigravity/raycoding1-collab/World-`  
**Total Repositories Observed:** 40  
**Cloned & Source-Audited:** 14  
**Selected Hero Creations:** 7  
**Recommended Renderer Path:** **Path A (`WebGLRenderer` + `EffectComposer`)**

---

## 1. Executive Summary

A full repository inventory of `raycoding1-collab` yielded 40 repositories spanning Three.js/WebGL procedural 3D worlds, Blender Python film pipelines, 2D canvas historical films, space/astrophysics visualizations, and developer utilities.

Following strict curation rules (excluding `World-`, all space/cosmic/planetary repos, non-3D utilities/essays, 2D canvas films, and empty repos) and incorporating the user's updated aesthetic direction — **removing `Cyberpunk-city-` (`koi-tei-tower`)** so neon cyberpunk visuals do not clash with the cohesive sunlit heritage-and-future world, and **promoting two crown-jewel procedural Blender-Python creations** (`Tokyo-city` → **Sensō-ji Temple Complex** and `High-speed-2-` → **JR Central L0-950 SCMaglev**) for clean Three.js procedural porting — **14 candidate repositories** were shallow-cloned into `vendor_sources/` and audited at the source-code level.

From those 14 inspected codebases, the **Top 7 highest-craft, visually distinct, harmoniously cohesive Hero Creations** were selected to form one breathtaking, multi-scale, grounded 3D continuum:

| # | Hero ID | Repo | Subject | Genre | Craft Score | Raw GLSL? |
|---|---|---|---|---|---|---|
| 1 | `yuzakura-sakura` | `Sakura-` | Ancient Weeping Cherry (*Shidare-zakura*), Koi Pond, Vermilion Bridge & Lanterns | `organic` | **10 / 10** | Yes (22 `ShaderMaterial`s) |
| 2 | `orszaghaz-parliament` | `Parlament-` | *Országház* — Surveyed Neo-Gothic Hungarian Parliament Building | `architectural` | **10 / 10** | Yes (5 `ShaderMaterial`s, 9 `onBeforeCompile`) |
| 3 | `sensoji-temple` | `Tokyo-city` | *Sensō-ji Temple Complex* — Hondo Main Hall, 5-Story *Gojū-no-tō* Pagoda, Hōzōmon Gate, Bronze Jōkōrō & 28 Ishidōrō Lanterns | `architectural` | **10 / 10** | No (Blender Python → Three.js PBR procedural port) |
| 4 | `pelican-cruiser` | `Birdy` | Film-Grade White Pelican Pedaling a Cherry-Red Cruiser with Wicker Bread Basket | `mechanical` | **10 / 10** | Yes (`onBeforeCompile` rim/SSS, 3 `RawShaderMaterial`s in post) |
| 5 | `emerald-valley-station` | `Train-` | *Emerald Valley Station (翠谷站)* — Dendriform Timber-Steel Gridshell & Elevated Transit Concourse | `mechanical` | **9.5 / 10** | Yes (8 `ShaderMaterial`s, 7 `onBeforeCompile`) |
| 6 | `roma-aeterna-colosseum` | `City-` | *Roma Aeterna* — Voxel Roman Colosseum, Corinthian Marble Temple & Aqueduct | `sculptural` | **9.5 / 10** | Yes (10 `ShaderMaterial`s, 1 `RawShaderMaterial`, 4 `onBeforeCompile`) |
| 7 | `l0-scmaglev` | `High-speed-2-` | *JR Central L0 Series (950-Series) SCMaglev* — 15 m Duckbill Nose Loft & Elevated U-Shaped Guideway | `mechanical` | **10 / 10** | No (Blender Python → Three.js parametric loft + PBR clearcoat port) |

### Aesthetic & Spatial Synergy
Removing the dark neon cyberpunk tower and uniting **Sensō-ji Temple Complex** + **JR Central L0-950 SCMaglev** with the original five landmarks yields an extraordinarily cohesive **Golden-Hour Heritage-Meets-Solarpunk Continuum** with zero aesthetic discord:
- **Living Japanese Botanical & Sacred Sanctuary** (`yuzakura-sakura` + `sensoji-temple` — backlit weeping cherry blossoms, vermilion cedar lacquer, upturned *ibushi-kawara* tiled roofs, 53.3 m five-story pagoda, glowing red Hōzōmon lantern, curling incense from the Bronze Jōkōrō, and 28 Ishidōrō stone lanterns)
- **Monumental Classical European Waterfront** (`orszaghaz-parliament` — warm Budapest limestone, maroon-slate 16-sided dome, gilded Neo-Gothic spires)
- **Sculptural Mediterranean Voxel Acropolis** (`roma-aeterna-colosseum` — sunlit travertine Colosseum arches, marble Corinthian temple, and flowing GLSL aqueduct)
- **Solarpunk Bio-Architectural Transit Corridor** (`emerald-valley-station` + `l0-scmaglev` — undulating timber/solar gridshell pavilion on dendriform tree-columns seamlessly linked to the elevated U-shaped coil-lined concrete guideway carrying the sleek pearl-white & indigo-blue 15 m-nosed JR Central L0-950 SCMaglev)
- **Kinetic Storytelling Character & Vehicle** (`pelican-cruiser` — whimsical cherry-red vintage cruiser actively pedaled by an IK-animated pelican along the sunlit world promenade)

---

## 2. Complete Repository Evaluation Table (All 40 Repos)

### A. Selected Heroes (Kept — 7 Repos)

| Repo | Tech Stack & Three.js | LOC (src) | Craft Highlights | Why Selected |
|---|---|---|---|---|
| **`Sakura-`** | ES Modules + Three.js `0.170.0`, 22 `ShaderMaterial`s | 8,691 | Pipe-model recursive weeping cherry tree (`WEEPING_CHERRY`), procedural lenticel bark shader, SDF-cut cupped petals with backlit translucency & wind sway, undulating lofted koi fish, arched vermilion bridge, Kasuga/Yukimi stone lanterns, falling petals. | Unrivaled organic shader craft; pairs naturally with Sensō-ji's vermilion-and-granite temple precinct. |
| **`Parlament-`** | ES Modules + Three.js `^0.187.0` (`buildBuilding2` procedural) | 4,539 | Built from OpenStreetMap survey data (relation 3199085) + elevation measurements: 16-sided maroon-slate dome to 96 m, twin Gothic chambers, crocketed spires, 2×13 arched arcade bays, Béla Markup lions, weathered limestone PBR + `onBeforeCompile`. | Museum-grade classical architectural landmark; `buildBuilding2(kit)` cleanly isolates the monument from Budapest site geometry without needing the 44 MB GLB. |
| **`Tokyo-city`** | Blender Python (`src/assets_tokyo.py`, `src/tokyo_landmarks_extra.py`, `src/specs.py`, `src/materials.py`) → Three.js Procedural Port | 9,742 | Exact metric **Sensō-ji Temple Complex**: Hondo Main Hall (`34.5 × 32.7 × 29.5 m`, 8-step granite terrace, double-scale *irimoya* roof), 5-Story *Gojū-no-tō* Pagoda (`53.3 m` tall, 5 tapering stories with *shikkui* white plaster, 12 columns + 3-tier *dougong* brackets per floor, radiating *taruki* rafters, 20 brass *fūtaku* wind-bells, 13 m 9-ring *sōrin* spire), 2-story Hōzōmon Gate (`22.7 m` tall) with giant red *chōchin* lantern, Bronze Jōkōrō cauldron, and 28 Ishidōrō stone lanterns. | Replaces cyberpunk with timeless Edo vertical elegance; pure procedural `bmesh` + `_add_curved_japanese_roof()` ports cleanly into ~7 merged Three.js `BufferGeometry` batches with procedural PBR maps. |
| **`Birdy`** | ES Modules + Three.js `0.187.0`, procedural PBR (`texcore.js`) | 5,771 | Film-grade continuous lofted pelican body rebuilt per frame, layered sculpted feathers on IK wing bones, 2-bone IK legs & webbed feet tracking pedals, translucent bill/gular pouch, blinking eyes, vintage cherry-red cruiser with front wicker basket of baguettes/herbs/apples. | Pure kinetic charm and human-scale storytelling; supersedes earlier `Bird-` iteration with continuous loft, wicker bread basket, and richer PBR materials. |
| **`Train-`** | Three.js `0.186.1` + compact quantized binary (`station.bin` 3.4 MB) | 3,147 | Blender-authored solarpunk rail hub: undulating timber & white-steel gridshell roof on branching dendriform tree-columns, solar glazing, glowing node lights, reflecting plaza pool, and elevated maglev concourse platforms (`Y ≈ 13.9 m`). | Sweeping futuristic horizontal bio-architecture; compact 3.4 MB binary (`station.bin`) cleanly separates the pavilion from terrain (`site.bin`) and pairs directly with the L0 SCMaglev guideway. |
| **`City-`** | Single-file Three.js (`ROMA AETERNA`), face-culled voxel engine | 8,571 | Hand-crafted classical voxel Rome: 24-bay travertine Colosseum (`buildColosseum`), Corinthian marble temple (`buildMarbleTemple`), arched Roman aqueduct (`buildAqueduct`) with animated GLSL water ribbon, baked voxel vertex AO, warm Mediterranean palette. | Best sculptural voxel creation in the account; immediately recognizable silhouette at `t = 0` (unlike time-lapse `Voxel` sim). |
| **`High-speed-2-`** | Blender Python (`src/assets/train_l0.py`, `src/specs.py`, `src/assets/guideway.py`) → Three.js Procedural Port | 7,018 | Metric **JR Central L0 Series (Improved 950-Series) SCMaglev**: exact `15.0 m` parametric Aero-Long-Nose ("duckbill") loft (`l0_nose_envelope` + `sample_cross_section`), pearl-white clearcoat & JR Central indigo-blue converging nose/wave livery + `"L0"` emblem, flush high-mounted dark optical camera visor, LED nose headlamps & ruby tail lamps, rounded-rectangle cabin porthole windows over 2+2 turquoise seats, articulated Jacobs SCM bogies with `10 cm` levitation gap, and U-shaped concrete guideway lined with figure-8 FRP ground coil panels. | Elevates the transit corridor into an aerospace-grade kinetic centerpiece; pure mathematical lofting & procedural CanvasTexture livery port cleanly into Three.js and lock seamlessly onto `emerald-valley-station`'s elevated guideway deck. |

### B. Inspected & Discarded Candidates (7 Cloned Repos)

| Repo | Tech Stack | LOC (src) | Audit Findings | Reason Discarded |
|---|---|---|---|---|
| **`Cyberpunk-city-`** | ES Modules + Three.js `^0.187.0`, 25 `ShaderMaterial`s | 9,180 | *Koi-Tei Tower* — Neo-Kabukichō corner block with ground-floor ramen bar, parallax interior windows, vertical kanji neon, and twin holographic rooftop koi. | **Removed per user curation direction:** High technical craft, but dark neon-cyberpunk tone breaks the sunlit golden-hour heritage & solarpunk aesthetic cohesion of the shared world. Replaced by `Tokyo-city` (`sensoji-temple`) and `High-speed-2-` (`l0-scmaglev`). |
| **`Airport`** | Three.js `r170` + `qingyun.glb` (9.16 MB Meshopt) + `web/main.js` | 919 | *Qingyun Shanshui International Airport* — sweeping solar gridshell roof + indoor waterfall + airfield/aircraft. | **Redundant genre + extreme footprint:** Stylistically overlaps with `Train-` (undulating solar gridshell transit hub), while baking a multi-kilometer airfield/runways (`±1300 m`) and requiring Meshopt decompression for a 9.16 MB GLB. |
| **`Bird-`** | ES Modules + Three.js `^0.187.0` | 6,669 | Earlier prototype of the Pelican Riding a Bicycle (`createPelican`, `createBicycle`). | **Superseded by `Birdy`:** `Birdy` is the newer, higher-craft film-grade iteration with continuous lofted body/neck, woven baguette basket (`basket.js`), and superior procedural PBR engine. |
| **`Voxel`** | Vite + TypeScript + Three.js `^0.187.0` | 9,049 | *Voxel City* — real-time self-building miniature voxel city diorama with greedy mesher & traffic simulation. | **Redundant medium + simulation dependency:** Overlaps voxel aesthetic with `City-` (*Roma Aeterna*). Requires running a multi-minute construction simulation to grow generic blocks rather than presenting an iconic immediate hero landmark. |
| **`Voxel2`** | Vite + TypeScript + Three.js `^0.172.0` | 7,234 | Earlier version of *Voxel City* (`256×256×64` chunked greedy mesher). | **Superseded by `Voxel` and outperformed by `City-`.** |
| **`Japan`** | Vanilla JS + 2D HTML5 Canvas (`getContext('2d')`) | 10,414 | *Mended with Gold* — 14-minute narrated 2D cardboard/papercut historical film on rotating 2D discs. | **Not 3D / WebGL:** Pure 2D Canvas renderer (`canvas.getContext('2d')`), no Three.js or 3D geometry. |
| **`China-`** | Vanilla JS + 2D HTML5 Canvas (`getContext('2d')`) | 7,849 | *The Long Thread* — 12.5-minute narrated 2D cardboard/papercut film sharing the same 2D `Stage` engine as `Japan`. | **Not 3D / WebGL:** Pure 2D Canvas renderer, no Three.js or 3D geometry. |

### C. Excluded Without Cloning (26 Repos)

| Category | Repositories | Reason |
|---|---|---|
| **Current Repo** | `World-` | Target project workspace (`diskUsage: 0`). |
| **Space / Cosmic / Planetary** | `Universe` (empty), `Space-`, `Black-hole`, `Globe` | Strictly excluded by mission rules (cosmic/planetary subjects). |
| **Empty Repositories** | `Europe2`, `Europe-`, `Train`, `Practice-train-`, `New-temple-`, `dark-factory-line` | GitHub API returns HTTP 409 (`Git Repository is empty`, `diskUsage: 0`). |
| **Non-3D / 2D / Utilities / Galleries** | `Setup-`, `git-analytics-oss`, `ai-race-reckoning`, `deepseek-engineering`, `Video-practice-`, `New-system-` (Claude Code web design skills), `Claude-` (2D 384×160 pixel-art canvas film *Kindling*), `Montage-` (HTML screenshot lightbox gallery), `Voxel3` (32 KB early single-file voxel prototype superseded by `Voxel` & `City-`) | Non-3D utilities, 2D films, screenshot galleries, or tiny superseded prototypes. |
| **Other Blender Python Only (Not Selected)** | `High-speed-` (superseded by `High-speed-2-`), `Robot-`, `Robot2-`, `Factory-`, `Factory2`, `Model`, `Cyberpunk-` | Offline Blender Python scripts superseded by stronger peers or outside the cohesive world aesthetic. |

---

## 3. Deep-Dive Procedural Port Specifications for Added Heroes

### A. `sensoji-temple` (`vendor_sources/Tokyo-city`)
Inspected [`src/assets_tokyo.py`](file:///home/antigravity/raycoding1-collab/World-/vendor_sources/Tokyo-city/src/assets_tokyo.py) (`build_sensoji_complex`, `_add_curved_japanese_roof`), [`src/tokyo_landmarks_extra.py`](file:///home/antigravity/raycoding1-collab/World-/vendor_sources/Tokyo-city/src/tokyo_landmarks_extra.py) (`build_sensoji_inner_landmarks`), [`src/specs.py`](file:///home/antigravity/raycoding1-collab/World-/vendor_sources/Tokyo-city/src/specs.py), and [`src/materials.py`](file:///home/antigravity/raycoding1-collab/World-/vendor_sources/Tokyo-city/src/materials.py):

- **Sub-Assemblies & Exact Metric Dimensions (Blender Z-up, ground `SENSOJI_GROUND_Z = 4.2 m`):**
  1. **Hondo Main Hall** (`HONDO_POS = (-82, -210, 4.2)`): `34.5 × 32.7 × 29.5 m` tall. Sits on a `38.5 × 36.7 × 3.2 m` granite terrace approached by 8 monumental steps (`14.0 m` wide). Vermilion main sanctuary block (`11.6 m` high) crowned by a sweeping double-scale curved *irimoya* roof (`45.0 × 42.7 m` eave span, `15.0 m` roof rise, `1.85 m` corner upturn, `steps = 9`) and a `10.5 × 6.0 m` warm-lit sanctuary entrance.
  2. **5-Story *Gojū-no-tō* Pagoda** (`PAGODA_POS = (-132, -225, 4.2)`): `53.3 m` total height atop a `13.8 × 13.8 × 3.2 m` granite *kidan* podium. Five tapering stories (`widths = [10.4, 9.2, 8.2, 7.3, 6.5] m`, `heights = [6.4, 5.4, 4.9, 4.5, 4.3] m`) with inner *shikkui* white plaster walls, 12 perimeter vermilion timber columns and 3-tier stepped *dougong* eave brackets per floor, veranda railings, horizontal *nageshi* beams, paneled doors on all 4 facades, radiating dark timber *taruki* rafter tails tucked flush beneath all 5 curved *kawara* eaves (`overhangs = [4.4, 4.0, 3.7, 3.4, 3.2] m`), diagonal *kudari-mune* corner hip ridges + *onigawara* caps, **20 hanging brass *fūtaku* wind-bells** (4 per tier), and a ~`13 m` gilded bronze *sōrin* spire with 9 rings (*kurin*) and jewel finial.
  3. **Hōzōmon Inner Gate** (`(-96, -258, 4.2)`): `22.7 m` tall 2-story vermilion gate on 12 columns (`7.8 m` tall), upper story `15.8 × 7.6 × 5.2 m`, twin curved *irimoya* roofs (lower `22.5 × 12.6 m`, upper `24.8 × 14.5 m` with `1.55 m` corner upturn), centered giant glowing crimson *chōchin* lantern (`r = 1.55 m`, `1.32×` vertical elongation ≈ `4.1 m` tall) flanked by twin warm-amber paper lanterns (`r = 0.95 m`).
  4. **Bronze Jōkōrō Incense Cauldron** (`(-90, -236.5, 4.2)`): Octagonal granite base (`r = 2.8 → 2.5 m`, `h = 0.65 m`) supporting an 18-segment flared gilded-bronze incense basin (`r = 1.45 → 1.85 m`, `h = 1.65 m`) with 4 cardinal bronze finial lugs in the forecourt between Hōzōmon and Hondo.
  5. **28 Ishidōrō Stone Temple Lanterns**: Carved hexagonal granite base, tapered shaft, firebox platform, warm glowing core, and flared pagoda cap (~`2.56 m` tall) — 12 encircling the Pagoda at `r = 10.5 m` plus 16 flanking the ceremonial stone approach.
- **Palette:** Edo vermilion lacquer (`#c43424`), dark glazed *ibushi-kawara* ceramic tiles (`#2d3238`), *shikkui* lime white plaster (`#e8e3d9`), burnished gilded bronze (`#d9a441`), weathered dark cedar timber (`#3b2f28`), warm lantern amber (`#ffae42`), crimson *chōchin* glow (`#d82c1e`), granite flagstones (`#b8bcc0`).
- **Three.js Procedural Port Strategy:**
  - Translate `_add_curved_japanese_roof()` directly into a custom `BufferGeometry` loft (8-point perimeter ring per step, concave `t^1.45` *sori* curve, `upturn * (1 - t)^2.1` corner *terimukuri* lift, thick underside fascia lip, and *ōmune* ridge beam).
  - Convert Blender Z-up coordinates via `(bx - cx, bz - 4.2, -(by - cy))` around the inner precinct centroid `(-101.5, -227.3)` so the `84.0 × 53.3 × 77.4 m` sanctuary rests cleanly at `minY = 0` with Hōzōmon facing `+Z`.
  - Merge static geometry into ~7 material-batched meshes (`MeshPhysicalMaterial` / `MeshStandardMaterial`) backed by procedural `CanvasTexture` PBR maps (vertical vermilion cedar grain + patina, corrugated *kawara* tile normal/roughness, subtle *shikkui* plaster, weathered granite) plus emissive bloom lanterns and subtle rising incense smoke wisps above the Jōkōrō cauldron.

### B. `l0-scmaglev` (`vendor_sources/High-speed-2-`)
Inspected [`src/assets/train_l0.py`](file:///home/antigravity/raycoding1-collab/World-/vendor_sources/High-speed-2-/src/assets/train_l0.py) (`l0_nose_envelope`, `sample_cross_section`, `generate_l0_textures`, `build_l0_train`), [`src/specs.py`](file:///home/antigravity/raycoding1-collab/World-/vendor_sources/High-speed-2-/src/specs.py), and [`src/assets/guideway.py`](file:///home/antigravity/raycoding1-collab/World-/vendor_sources/High-speed-2-/src/assets/guideway.py):

- **Exact Metric Specifications & Parametric Geometry:**
  - **15.0 m Aero-Long-Nose ("Duckbill") Loft:** `l0_nose_envelope(s)` (`s ∈ [0, 15.0 m]`) defines the rounded bullnose tip (`0..1.5 m`), upswept aerodynamic splitter bottom (`zb = 0.42 + 0.24 · (1 - smoothstep)^1.8`), sleek low fore-deck (`2.2..6.5 m`), and sinuous S-curve canopy ramp (`6.5..12.2 m`) crowning smoothly into the full cabin (`CAR_WIDTH = 2.90 m`, `CAR_HEIGHT = 3.10 m`, `BODY_BOTTOM_Z = 0.42 m`, `CAR_TOP_Z = 3.52 m`). `sample_cross_section(s, n_ring = 56)` sweeps a dual-exponent superellipse (domed upper shoulder `roof_pow = 1.85..2.30`, squared-off aerodynamic lower skirt `lower_sq = 2.4..4.4`).
  - **Formation & Articulation:** `28.0 m` lead/rear end cars (`L21/L22-950`, `15.0 m` nose + `13.0 m` cabin, 6 porthole windows/side) + `24.3 m` constant-section intermediate cars (`L25-950`, 15 porthole windows/side) joined by `0.04 m` flush aerodynamic gangways over `5.40 × 2.68 m` **Jacobs Superconducting Magnet (SCM) bogies** (4-pole cryostat pods + flush retracted wheel-bay doors hovering at exact `LEVITATION_GAP = 0.10 m`). Full 12-car formation = `299.0 m`; a **4-car (`104.7 m`) or 5-car (`129.0 m`) world consist** scales effortlessly through `emerald-valley-station`'s `224.6 m` pavilion.
  - **Livery, Windows & Lamps:** Pearl white clearcoat (`#eceff3`, `coat = 0.95`, `roughness = 0.095`) with JR Central deep indigo/cobalt blue (`#0d2f70`) converging nose-roof spearhead stripes (`s = 2.6..13.6 m`), sweeping nose-cheek wave (`s = 6.4..18.8 m`), gold-and-blue `"L0"` flank emblem (`s = 13.3 m`), double horizontal cobalt cabin stripes, flush plug-door seams, subtle lower skirt grime, high-mounted dark optical camera visor (`s = 9.35..11.45 m`), flush rounded-rectangle cabin porthole windows (`0.30 × 0.44 m` over optional `2+2` turquoise seats + warm ceiling LED strip), twin cool-white LED nose headlamps + lower tip marker lights (front), and ruby-red LED tail lamps (rear).
  - **Elevated U-Shaped SCMaglev Guideway:** Concrete U-trough (`3.40 m` inner width, `1.68 m` sidewalls, `0.48 m` thick, `5.80 m` double-track spacing, `12.60 m` viaduct width, `2.60 m` prestressed box girder, `38.0 m` pier spacing) lined with repeating **figure-8 FRP propulsion/levitation ground coil panels** (`0.90 m` pitch, `1.12 m` tall).
- **Palette:** Aerospace pearl white (`#eceff3`), JR Central indigo/cobalt blue (`#0d2f70`), dark optical visor (`#0a0d13`), cool-white LED headlamp (`#fff8eb`), ruby LED taillight (`#f2140d`), weathered precast concrete / FRP coil grey (`#94928c`).
- **Three.js Procedural Port Strategy:**
  - Port `l0_nose_envelope()` and `sample_cross_section()` verbatim into a Three.js `BufferGeometry` loft (swapping Blender `(x, y, z)` → Three.js `(x, z, -y)` so `+X` remains travel direction and `+Y` is up), sharing instanced `BufferGeometry` across intermediate cars and Jacobs SCM bogies.
  - Paint the end-car and mid-car livery (nose stripes, cheek wave, `"L0"` emblem, visor, double cabin bands, panel seams, and lower grime) onto high-res procedural `CanvasTexture` albedo/roughness/bump maps applied to `MeshPhysicalMaterial` (`clearcoat: 0.95, clearcoatRoughness: 0.04`).
  - Extrude a modular elevated U-shaped concrete guideway with procedural figure-8 ground-coil `CanvasTexture` inner sidewalls that bridges cleanly into `emerald-valley-station`'s `Y ≈ 13.9 m` maglev deck, animating the L0-950 consist in a graceful glide/station-dwell loop.

---

## 4. Renderer Architecture Recommendation

### Selected Path: **`PathA_WebGL`** (`THREE.WebGLRenderer` + `EffectComposer`)

**Justification:**
- **5 of the 7 selected heroes** rely heavily on raw GLSL shaders (`ShaderMaterial`, `RawShaderMaterial`, or `onBeforeCompile` hooks):
  - `Sakura-`: 22 custom `ShaderMaterial`s (`COMMON`, `WIND`, `ATMOS`, `SHADOW`, `CANOPY` GLSL blocks for blossoms, bark, koi, falling petals, water, and props).
  - `Parlament-`: 5 `ShaderMaterial`s + 9 `onBeforeCompile` (world-space limestone weathering, rain streaks, ledge grime).
  - `Birdy`: `onBeforeCompile` rim lighting + bill/feather translucency (plus PBR textures).
  - `Train-`: 8 `ShaderMaterial`s + 7 `onBeforeCompile` (baked vertex-color AO, solar glass, foliage/water).
  - `City-`: 10 `ShaderMaterial`s + 1 `RawShaderMaterial` + 4 `onBeforeCompile` (custom voxel AO/lighting + animated aqueduct water).
- The 2 newly added Blender-Python procedural ports (`sensoji-temple` and `l0-scmaglev`) build natively in Three.js standard PBR (`MeshPhysicalMaterial` / `MeshStandardMaterial` + procedural `CanvasTexture`s + bloom-ready emissives) and integrate effortlessly under `WebGLRenderer`.
- `WebGPURenderer` (Path B) does not execute legacy GLSL `ShaderMaterial` or `onBeforeCompile` strings natively; migrating ~45+ custom GLSL shaders/hooks to TSL would introduce severe visual drift and risk breaking the authentic craft of the original creations.
- **Path A (`WebGLRenderer` with ACES/AgX tone mapping + `EffectComposer` + `RenderPass` + `UnrealBloomPass` + `OutputPass`/`SMAAPass`)** guarantees full fidelity for every shader, procedural texture, and bloom-driven emissive element (Sensō-ji red/amber lanterns, L0-950 LED headlamps & ruby tail lamps, Emerald Valley station node lights, Sakura stone lanterns, and Parliament twilight windows).

### Critical Integration Guardrails (Caught During Code Audit)
1. **Do NOT call `installHaze()` from `Parlament-/src/materials/realism.js`:** It globally mutates `THREE.ShaderChunk.fog_pars_vertex` and `fog_fragment`, which would corrupt fog across all other heroes. Use per-material `weather()` (`onBeforeCompile`) only.
2. **Do NOT call `installChunks()` from `Birdy/src/materials.js`:** It globally replaces Three.js shadow chunks with a custom two-cascade shadow system. Port `patch()` rim/translucency locally via `onBeforeCompile` or standard `MeshPhysicalMaterial` (`sheen`, `transmission`/`thickness`) compatible with the unified shadow map.
3. **Normalize `Tokyo-city` (`sensoji-temple`) coordinate frame & batching:** Convert Blender Z-up `(bx, by, bz)` → Three.js Y-up `(bx - cx, bz - 4.2, -(by - cy))` centered on the inner temple precinct (`Hondo + 5-Story Pagoda + Hōzōmon + Jōkōrō + 28 Ishidōrō`), and merge static parts by material (~7 draw calls) so the 53.3 m temple sanctuary stays lightweight alongside the other 6 heroes.
4. **Align `High-speed-2-` (`l0-scmaglev`) guideway with `Train-` (`emerald-valley-station`):** In `Train-/web/station.bin`, `Decks:ConcreteDark` and `Decks:Concrete` natively extend `±1100 m` along `X` while the architectural pavilion spans `X ∈ [-108.4, +116.2]` with elevated platforms at `Y ≈ 13.9 m`. Clip excess raw deck triangles beyond `|X| > 125 m` and seamlessly bridge the L0-950's U-shaped figure-8-coil guideway into the station's elevated track bed (using a compact 4-car `104.7 m` or 5-car `129.0 m` L0 consist).
5. **Unify lighting uniforms for `Sakura-`:** `Sakura-`'s custom `ShaderMaterial`s read from `src/render/uniforms.js` (`lightingUniforms`). Bind those uniforms to the shared world's sun direction, sun color, ambient sky/ground colors, wind time, and fog parameters each frame so the weeping cherry integrates seamlessly alongside Sensō-ji and the rest of the global atmosphere.

