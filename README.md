# The Continuum Lagoon

**One unbroken 90-second camera flight through seven Three.js worlds**, from golden hour to blue hour, rendered deterministically at 4K.

<p align="center"><img src="docs/poster.jpg" width="420" alt="The Continuum Lagoon poster: blue hour over floating lanterns, the Parliament and its reflection"></p>

| | |
|---|---|
| **Watch / download** | [Release `film-v1.0`](https://github.com/raycoding1-collab/World-/releases/tag/film-v1.0): 4K HEVC 10-bit and H.264 masters, 1080p web copy, 9:16 Reels cut, 4K stills, poster |
| **Explore it live** | [raycoding1-collab.github.io/World-](https://raycoding1-collab.github.io/World-/): the real-time world in your browser (press play for the film, or fly freely) |
| **Format** | 3840×1608 (2.39:1), 24 fps, 2,160 frames. 4 linear-HDR sub-frames per frame (180° shutter), BT.709, AAC 320 kbps |

## The seven worlds

Every landmark is an original Three.js creation from its own repository, normalised into one shared world: one terrain, one lighting rig, one mirror lagoon and one camera.

| World | Source repository | On screen |
|---|---|---|
| Országház: Hungarian Parliament Building | [raycoding1-collab/Parlament-](https://github.com/raycoding1-collab/Parlament-) | Act I establishing reveal; the blue-hour finale |
| Pelican riding a cherry-red cruiser bicycle (with baguettes) | [raycoding1-collab/Birdy](https://github.com/raycoding1-collab/Birdy) | Act II causeway promenade |
| Emerald Valley Maglev Station (翠谷站), timber diagrid | [raycoding1-collab/Train-](https://github.com/raycoding1-collab/Train-) | Act III station fly-through |
| JR Central L0 Series SCMaglev and U-shaped guideway | [raycoding1-collab/High-speed-2-](https://github.com/raycoding1-collab/High-speed-2-) | Act III arrival into the station |
| Sensō-ji: Hondo, five-storey pagoda and Hōzōmon gate | [raycoding1-collab/Tokyo-city](https://github.com/raycoding1-collab/Tokyo-city) | Act IV coral sunset |
| Yūzakura: ancient weeping cherry and koi sanctuary | [raycoding1-collab/Sakura-](https://github.com/raycoding1-collab/Sakura-) | Act V magenta sakura and fireflies |
| Roma Aeterna: voxel Colosseum, temple and aqueduct | [raycoding1-collab/City-](https://github.com/raycoding1-collab/City-) | Act V brazier-lit acropolis |

Curation details are in [`curation_manifest.json`](curation_manifest.json), and placement and scale in [`world_layout.json`](world_layout.json). The Pelican rig is deliberately oversized (scale 1.35, the *scale doctrine*), and the Pelican and the L0 never share a close-up ([`qa/checkDoctrine.mjs`](qa/checkDoctrine.mjs)).

## Stills

| | |
|---|---|
| ![Golden-hour establishing reveal](docs/stills/still_t04.0.jpg) | ![The Pelican's promenade with the Parliament](docs/stills/still_t19.0.jpg) |
| ![Parliament spire](docs/stills/still_t26.0.jpg) | ![Emerald Valley Station from the viaduct](docs/stills/still_t35.0.jpg) |
| ![The L0 gliding into the station](docs/stills/still_t38.0.jpg) | ![Sensō-ji at coral sunset](docs/stills/still_t55.0.jpg) |
| ![Pagoda and lantern gate](docs/stills/still_t59.0.jpg) | ![Yūzakura weeping cherry](docs/stills/still_t69.0.jpg) |
| ![Voxel Colosseum at dusk](docs/stills/still_t73.0.jpg) | ![Blue hour: lanterns and the Parliament](docs/stills/still_t84.0.jpg) |

The full 3840×1608 stills are attached to the release.

## How it is made

- **Deterministic time.** Every moving thing (camera, trains, Pelican, birds, lanterns, sky, water) is a pure function of `window.__setFrameTime(t)`. A frame is the same on any machine, so the film can be split across machines and rejoined seamlessly.
- **One take.** The camera is a single centripetal Catmull-Rom spline (37 knots, [`src/film.js`](src/film.js)) with C2-smooth live tracking of the Pelican and the L0. It holds ≥ 1.55 m clearance through the station and ≤ 8.5 m/s throughout.
- **Reels cut.** The 9:16 version is not a crop. [`src/reels_cut.json`](src/reels_cut.json) defines seven portrait shots with their own camera moves on the same world clock (`?cut=reels`). Its soundtrack is cut from the master at matching times ([`export/reels_audio.py`](export/reels_audio.py)).
- **Sound.** [`audio/audio_synth.py`](audio/audio_synth.py) synthesises a three-stem score and world-sound mix (about −14 LUFS integrated).
- **Render farm.** [`render-film.yml`](.github/workflows/render-film.yml) renders 20 shards of the 4K film on GitHub Actions. It joins them, synthesises the soundtrack, encodes the dual masters and publishes the release. [`render-reels.yml`](.github/workflows/render-reels.yml) does the same for the Reels cut. To start a render, commit a change to `render/request.json` or `render/reels_request.json`.

## Run it locally

```bash
npm ci
npm run dev                     # interactive world at http://localhost:5173
```

```bash
npx vite build                  # always build first: the renderer and QA serve dist/
npx vite preview --port 4173
node qa/checkDoctrine.mjs --url http://127.0.0.1:4173
node export/render4k.mjs --preview --url http://127.0.0.1:4173/          # 1280x536 preview
node export/render4k.mjs --dual-master                                    # full 4K (slow on CPU)
node export/stills.mjs --times 4,19,84 --out export/stills               # 4K stills
node export/render4k.mjs --cut reels --width 1080 --height 1920 --duration 44 --codec h264 --crf 14 --no-audio
```

## Engineering notes

- Three r0.187: shadows use `PCFShadowMap` (`PCFSoftShadowMap` was removed).
- `FireflyClampShader` runs before bloom, which prevents NaN and white frames.
- Materials use the live `scene.environment` (`mat.envMap = null`). Environment rebakes are cached on a rounded sky key.
- Capture uses `gl.finish()` and `canvas.toDataURL`, because `page.screenshot` times out on SwiftShader.
- GitHub Pages: the build reads `VITE_BASE` (`/World-/`). The first time, the owner enables Settings → Pages → Source: **GitHub Actions**.
