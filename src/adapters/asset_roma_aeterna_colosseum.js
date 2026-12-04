import * as THREE from 'three';
import {
  getHeroSlot,
  getSafeLightingState,
  normalizeAndPlace,
  harmonizeMaterials,
  createContactShadow,
  disposeObject3D
} from './utils.js';

export const HERO_ID = 'roma-aeterna-colosseum';

const TWO_PI = Math.PI * 2;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + 1442695041;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash3(ix, iy, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function pick(arr, h) {
  return arr[Math.floor(h * arr.length) % arr.length];
}

const PAL = {
  travertine: [0xe0c79e, 0xd8bc90, 0xe6d0aa, 0xcfb184, 0xdcc399, 0xd4b88c],
  travertineLight: [0xeddbb9, 0xe7d2ac, 0xf1e2c4, 0xe4cea5],
  travertineDark: [0xb6976c, 0xaa8b60, 0xbfa176, 0xa28359],
  travertineDeep: [0x937650, 0x876b47, 0x9c7f58],
  marble: [0xf6f3ea, 0xf0ece1, 0xebe6d9, 0xf4f0e6],
  marbleTrim: [0xe5d6b4, 0xdcc697],
  goldAccent: [0xe8b23b, 0xf5c34f],
  bronze: [0x58422c, 0x6b5136],
  terracotta: [0xc9512e, 0xba4424, 0xd7633c, 0xa93b1d, 0xcf5834, 0xb44122],
  terracottaRidge: [0xe0774e, 0xd66b43],
  windowDark: [0x3d2d23, 0x48362a, 0x34261d],
  piazza: [0xdfd0b4, 0xd7c6a7, 0xe6d8be, 0xcfbd9d],
  arenaSand: [0xd6a863, 0xce9f58, 0xdeb370],
  wood: [0x9c6434, 0x8d572c, 0xaa713f],
  woodDark: [0x6c411f, 0x5f381a],
  woodLight: [0xc08a54, 0xb27d48],
  cypress: [0x27542c, 0x306234, 0x204825, 0x396e3c],
  pine: [0x407337, 0x4b8040, 0x36642f],
  redBanner: [0xc82b22, 0xd6372c, 0xb22219]
};

function createBeveledVoxelGeometry(size, bevel) {
  const h = size * 0.5;
  const i = h - bevel;
  const positions = [];
  const normals = [];
  const indices = [];

  function pushPoly(pts, nx, ny, nz) {
    const len = Math.hypot(nx, ny, nz) || 1;
    const n = [nx / len, ny / len, nz / len];
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < pts.length; k++) {
      cx += pts[k][0]; cy += pts[k][1]; cz += pts[k][2];
    }
    cx /= pts.length; cy /= pts.length; cz /= pts.length;

    let ax = 0, ay = 1, az = 0;
    if (Math.abs(n[1]) > 0.9) { ax = 1; ay = 0; az = 0; }
    let ux = ay * n[2] - az * n[1];
    let uy = az * n[0] - ax * n[2];
    let uz = ax * n[1] - ay * n[0];
    const ulen = Math.hypot(ux, uy, uz) || 1;
    ux /= ulen; uy /= ulen; uz /= ulen;
    const vx = n[1] * uz - n[2] * uy;
    const vy = n[2] * ux - n[0] * uz;
    const vz = n[0] * uy - n[1] * ux;

    const sorted = pts.slice().sort((p, q) => {
      const ap = Math.atan2(
        (p[0] - cx) * vx + (p[1] - cy) * vy + (p[2] - cz) * vz,
        (p[0] - cx) * ux + (p[1] - cy) * uy + (p[2] - cz) * uz
      );
      const aq = Math.atan2(
        (q[0] - cx) * vx + (q[1] - cy) * vy + (q[2] - cz) * vz,
        (q[0] - cx) * ux + (q[1] - cy) * uy + (q[2] - cz) * uz
      );
      return ap - aq;
    });

    const baseIdx = positions.length / 3;
    for (let k = 0; k < sorted.length; k++) {
      positions.push(sorted[k][0], sorted[k][1], sorted[k][2]);
      normals.push(n[0], n[1], n[2]);
    }
    for (let k = 1; k < sorted.length - 1; k++) {
      indices.push(baseIdx, baseIdx + k, baseIdx + k + 1);
    }
  }

  const signs = [-1, 1];
  for (const s of signs) {
    pushPoly([[s * h, -i, -i], [s * h, i, -i], [s * h, i, i], [s * h, -i, i]], s, 0, 0);
    pushPoly([[-i, s * h, -i], [i, s * h, -i], [i, s * h, i], [-i, s * h, i]], 0, s, 0);
    pushPoly([[-i, -i, s * h], [i, -i, s * h], [i, i, s * h], [-i, i, s * h]], 0, 0, s);
  }
  for (const sx of signs) {
    for (const sy of signs) {
      pushPoly([
        [sx * h, sy * i, -i], [sx * h, sy * i, i],
        [sx * i, sy * h, i], [sx * i, sy * h, -i]
      ], sx, sy, 0);
    }
  }
  for (const sx of signs) {
    for (const sz of signs) {
      pushPoly([
        [sx * h, -i, sz * i], [sx * h, i, sz * i],
        [sx * i, i, sz * h], [sx * i, -i, sz * h]
      ], sx, 0, sz);
    }
  }
  for (const sy of signs) {
    for (const sz of signs) {
      pushPoly([
        [-i, sy * h, sz * i], [i, sy * h, sz * i],
        [i, sy * i, sz * h], [-i, sy * i, sz * h]
      ], 0, sy, sz);
    }
  }
  for (const sx of signs) {
    for (const sy of signs) {
      for (const sz of signs) {
        pushPoly([
          [sx * h, sy * i, sz * i],
          [sx * i, sy * h, sz * i],
          [sx * i, sy * i, sz * h]
        ], sx, sy, sz);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setIndex(indices);
  return geom;
}

export async function init(sharedContext = {}) {
  const slot = getHeroSlot(sharedContext, HERO_ID);
  const rng = mulberry32(75302026);

  // Scoped 3D voxel grid covering Colosseum + Marble Temple + Aqueduct (no floating underside cliff)
  const GX_MIN = -26, GX_MAX = 42;
  const GY_MIN = 0, GY_MAX = 24;
  const GZ_MIN = -28, GZ_MAX = 22;
  const SX = GX_MAX - GX_MIN + 1;
  const SY = GY_MAX - GY_MIN + 1;
  const SZ = GZ_MAX - GZ_MIN + 1;

  const voxColor = new Uint32Array(SX * SY * SZ);
  const voxRough = new Uint8Array(SX * SY * SZ);
  const voxEmissive = new Uint8Array(SX * SY * SZ);

  const idx = (x, y, z) => ((x - GX_MIN) * SY + (y - GY_MIN)) * SZ + (z - GZ_MIN);
  const inBounds = (x, y, z) =>
    x >= GX_MIN && x <= GX_MAX && y >= GY_MIN && y <= GY_MAX && z >= GZ_MIN && z <= GZ_MAX;

  function setVox(x, y, z, hex, rough = 0.78, emissiveTag = 0) {
    const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
    if (!inBounds(ix, iy, iz)) return;
    const k = idx(ix, iy, iz);
    voxColor[k] = (hex & 0xffffff) + 1;
    const rJitter = (hash3(ix * 3, iy * 5, iz * 7) - 0.5) * 0.12;
    voxRough[k] = Math.round(clamp(rough + rJitter, 0.14, 0.98) * 255);
    voxEmissive[k] = emissiveTag;
  }

  function hasVox(x, y, z) {
    if (!inBounds(x, y, z)) return false;
    return voxColor[idx(x, y, z)] !== 0;
  }

  function fillBox(x0, y0, z0, x1, y1, z1, paletteOrHex, rough = 0.78) {
    const isArr = Array.isArray(paletteOrHex);
    for (let x = Math.round(x0); x <= Math.round(x1); x++) {
      for (let y = Math.round(y0); y <= Math.round(y1); y++) {
        for (let z = Math.round(z0); z <= Math.round(z1); z++) {
          const c = isArr ? pick(paletteOrHex, hash3(x, y, z)) : paletteOrHex;
          setVox(x, y, z, c, rough);
        }
      }
    }
  }

  const detailVoxels = [];
  const fireSites = [];
  const bannerPoles = [];

  function addDetail(x, y, z, sx, sy, sz, color, rough = 0.74, ry = 0, rx = 0, rz = 0) {
    detailVoxels.push({ x, y, z, sx, sy, sz, rx, ry, rz, color, rough });
  }

  function addBrazier(x, y, z, scale = 1.0, isLantern = false) {
    if (!isLantern) {
      addDetail(x, y + 0.32 * scale, z, 0.75 * scale, 0.62 * scale, 0.75 * scale, PAL.travertineLight[0], 0.65);
      addDetail(x, y + 0.76 * scale, z, 0.62 * scale, 0.34 * scale, 0.62 * scale, PAL.bronze[0], 0.36);
    } else {
      addDetail(x, y + 0.12, z, 0.24, 0.36, 0.24, PAL.bronze[0], 0.40);
    }
    fireSites.push({
      x,
      y: y + (isLantern ? 0.08 : 0.96 * scale),
      z,
      size: isLantern ? 0.26 : 0.40 * scale,
      phase: rng() * TWO_PI,
      isLantern
    });
  }

  function addBannerPole(x, y, z, yaw = 0) {
    addDetail(x, y + 2.1, z, 0.16, 4.2, 0.16, PAL.woodDark[0], 0.78);
    addDetail(x, y + 4.3, z, 0.30, 0.30, 0.30, PAL.goldAccent[1], 0.28);
    bannerPoles.push({ x, y: y + 3.55, z, yaw, phase: rng() * TWO_PI });
  }

  // Flat travertine acropolis plinth (1 voxel thick at y = 0 under Colosseum & Temple court)
  function buildAcropolisPlinth() {
    for (let x = -23; x <= 39; x++) {
      for (let z = -25; z <= 17; z++) {
        const eDist = Math.hypot((x + 2) / 21.5, (z + 2) / 17.5);
        const onTempleCourt = x >= 19 && x <= 35 && z >= -9 && z <= 11;
        const onAqueductPad = (z >= -24 && z <= -21 && x >= 13 && x <= 38) || (x >= 35 && x <= 38 && z >= -24 && z <= 11);
        const h2 = hash2(x, z);
        if (eDist < 1.0) {
          const ringCheck =
            (Math.floor(eDist * 14) + Math.floor((Math.atan2(z + 2, x + 2) + Math.PI) * 8)) % 2 === 0;
          setVox(x, 0, z, ringCheck ? pick(PAL.piazza, h2) : pick(PAL.travertine, h2), 0.74);
        } else if (onTempleCourt) {
          setVox(x, 0, z, pick(PAL.travertineLight, h2), 0.66);
        } else if (onAqueductPad) {
          setVox(x, 0, z, pick(PAL.travertine, h2), 0.74);
        }
      }
    }
  }

  // Grand Travertine Colosseum
  const COLO = { cx: -2, cz: -2, y0: 1, rxOut: 17.5, rzOut: 13.8 };
  function buildColosseum() {
    const { cx, cz, y0, rxOut, rzOut } = COLO;
    const numBays = 24;

    function colosseumMaxHeightAtAngle(ang) {
      if (ang > 0.08 && ang < 1.05) {
        const stepWave = Math.sin(ang * 11.0);
        return stepWave > 0.15 ? 8 : 6;
      }
      if (ang >= 1.05 && ang <= 1.40) {
        const f = (ang - 1.05) / 0.35;
        return f < 0.45 ? 11 : 14;
      }
      if (ang >= -0.24 && ang <= 0.08) {
        const f = (0.08 - ang) / 0.32;
        return f < 0.45 ? 10 : 14;
      }
      return 17;
    }

    for (let x = cx - 20; x <= cx + 20; x++) {
      for (let z = cz - 16; z <= cz + 16; z++) {
        const nx = (x - cx) / rxOut;
        const nz = (z - cz) / rzOut;
        const rn = Math.hypot(nx, nz);
        if (rn > 1.06) continue;

        const ang = Math.atan2(nz, nx);
        const maxH = colosseumMaxHeightAtAngle(ang);
        const bayPhase = (((ang + Math.PI) / TWO_PI) * numBays) % 1.0;
        const isArchOpening = bayPhase > 0.25 && bayPhase < 0.75;
        const isArchShoulder = bayPhase > 0.21 && bayPhase < 0.79;

        // Arena floor + hypogeum
        if (rn <= 0.50) {
          const h2 = hash2(x, z);
          setVox(x, y0, z, pick(PAL.arenaSand, h2), 0.90);
          if (ang > -0.05 && ang < 1.32 && rn < 0.40 && rn > 0.16) {
            const onHypoWall = Math.abs(Math.round(rn * 11) - 3) === 0 && ((x + z) % 3 !== 0);
            if (onHypoWall) {
              setVox(x, y0 + 1, z, pick(PAL.travertineDark, h2), 0.84);
            }
          }
          continue;
        }

        // Podium rim
        if (rn <= 0.55) {
          setVox(x, y0, z, pick(PAL.travertineDark, hash2(x, z)), 0.78);
          setVox(x, y0 + 1, z, pick(PAL.travertineLight, hash2(x, z)), 0.66);
          continue;
        }

        // Stepped interior seating tiers (Cavea)
        if (rn <= 0.85) {
          const tSeat = (rn - 0.55) / (0.85 - 0.55);
          let seatTop = y0 + 1 + Math.floor(tSeat * 8.8);
          if (ang > 0.14 && ang < 1.00) {
            seatTop = Math.min(seatTop, y0 + 1 + Math.floor(tSeat * 4.8));
          }
          const aislePhase = Math.abs((((ang + Math.PI) / TWO_PI) * 8) % 1 - 0.5);
          const isAisle = aislePhase < 0.048;
          const ribPhase = (((ang + Math.PI) / TWO_PI) * numBays) % 1.0;
          const isRib = ribPhase < 0.28 || ribPhase > 0.72;

          for (let y = y0; y <= seatTop; y++) {
            if (y < seatTop - 1 && !isRib && y > y0) continue;
            const h3 = hash3(x, y, z);
            let col;
            if (y === seatTop) {
              const rowAlt = seatTop % 2 === 0;
              col = isAisle
                ? pick(PAL.travertineDeep, h3)
                : pick(rowAlt ? PAL.travertineLight : PAL.travertine, h3);
            } else {
              col = pick(PAL.travertineDeep, h3);
            }
            setVox(x, y, z, col, 0.76);
          }
          continue;
        }

        // Shaded inner ambulatory corridor
        if (rn <= 0.91) {
          const ambTop = Math.min(maxH - 1, 13);
          for (let y = y0; y <= ambTop; y++) {
            const rel = y - y0;
            const storyRow = rel % 4;
            const isFloor = storyRow === 3;
            const isPier = !isArchOpening;
            if (isFloor || isPier) {
              const torchGlow =
                storyRow === 1 && !isFloor && hash3(x, y, z) > 0.72
                  ? 1 + Math.floor(hash3(x + 9, y, z) * 200)
                  : 0;
              setVox(x, y, z, pick(PAL.travertineDeep, hash3(x, y, z)), 0.84, torchGlow);
            }
          }
          continue;
        }

        // Exterior stacked arched travertine facade
        if (rn <= 1.03) {
          const isOuterSkin = rn > 0.97;
          for (let y = y0; y <= maxH; y++) {
            const rel = y - y0;
            const story = Math.floor(rel / 4);
            const row = rel % 4;

            if (isOuterSkin && row !== 3 && !(story === 3 && row === 3)) {
              if (story < 3 && (bayPhase < 0.14 || bayPhase > 0.86) && rn <= 1.015) {
                setVox(x, y, z, pick(PAL.travertineLight, hash3(x, y, z)), 0.72);
              }
              continue;
            }

            if (story < 3) {
              if (row === 3) {
                setVox(x, y, z, pick(PAL.travertineLight, hash3(x, y, z)), 0.70);
              } else if (row === 2) {
                if (!isArchOpening || !isArchShoulder || Math.abs(bayPhase - 0.5) > 0.16) {
                  setVox(x, y, z, pick(PAL.travertine, hash3(x, y, z)), 0.74);
                }
              } else if (!isArchOpening) {
                setVox(x, y, z, pick(PAL.travertine, hash3(x, y, z)), 0.74);
              }
            } else {
              const bayIdx = Math.floor(((ang + Math.PI) / TWO_PI) * numBays);
              const isWindowBay =
                bayIdx % 2 === 0 && bayPhase > 0.36 && bayPhase < 0.64 && (row === 1 || row === 2);
              if (isWindowBay) {
                if (rn <= 0.94) {
                  const glowTag = 1 + Math.floor(hash3(x, y, z) * 240);
                  setVox(x, y, z, pick(PAL.windowDark, hash3(x, y, z)), 0.88, glowTag);
                }
              } else {
                const c = row === 3 || row === 0 ? PAL.travertineLight : PAL.travertine;
                setVox(x, y, z, pick(c, hash3(x, y, z)), 0.72);
              }
            }
          }
        }
      }
    }

    // Velarium timber masts & rim braziers
    for (let i = 0; i < numBays; i++) {
      const ang = (i / numBays) * TWO_PI - Math.PI;
      if (colosseumMaxHeightAtAngle(ang) < 16) continue;
      const px = cx + Math.cos(ang) * (rxOut + 0.15);
      const pz = cz + Math.sin(ang) * (rzOut + 0.15);
      addDetail(px, y0 + 17.6, pz, 0.26, 1.9, 0.26, PAL.wood[0], 0.78);
      if (i % 3 === 0) {
        addBrazier(cx + Math.cos(ang) * (rxOut - 1.1), y0 + 16.5, cz + Math.sin(ang) * (rzOut - 1.1), 0.85, false);
      }
    }

    // Piazza perimeter bronze braziers & Roman banners
    for (let i = 0; i < 10; i++) {
      const a = -0.3 + (i / 10) * TWO_PI;
      const bx = cx + Math.cos(a) * (rxOut + 2.8);
      const bz = cz + Math.sin(a) * (rzOut + 2.8);
      if (i % 2 === 0) addBrazier(bx, 0.5, bz, 0.95, false);
      else addBannerPole(bx, 0.5, bz, -a + 0.4);
    }

    // Arena interior fire bowls
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TWO_PI + 0.3;
      addBrazier(cx + Math.cos(a) * 8.4, y0 + 2.0, cz + Math.sin(a) * 6.5, 0.9, false);
    }

    // Multi-tiered timber construction scaffolding
    const scaffAngles = [];
    for (let a = -0.20; a <= 1.30; a += 0.145) scaffAngles.push(a);
    const scaffTiers = [5.2, 8.8, 12.2];
    for (let i = 0; i < scaffAngles.length; i++) {
      const a = scaffAngles[i];
      const maxH = colosseumMaxHeightAtAngle(a);
      const topPost = Math.min(14.6, maxH + 5.3);

      for (const rOff of [1.12, 2.38]) {
        const px = cx + Math.cos(a) * (rxOut + rOff);
        const pz = cz + Math.sin(a) * (rzOut + rOff);
        addDetail(
          px,
          0.5 + (topPost - 0.5) * 0.5,
          pz,
          0.28,
          topPost - 0.5,
          0.28,
          pick(PAL.wood, hash2(i, rOff * 10)),
          0.78
        );
      }

      if (i < scaffAngles.length - 1) {
        const a2 = scaffAngles[i + 1];
        const am = (a + a2) * 0.5;
        const p1x = cx + Math.cos(a) * (rxOut + 1.75), p1z = cz + Math.sin(a) * (rzOut + 1.75);
        const p2x = cx + Math.cos(a2) * (rxOut + 1.75), p2z = cz + Math.sin(a2) * (rzOut + 1.75);
        const segLen = Math.hypot(p2x - p1x, p2z - p1z) + 0.22;
        const segYaw = -Math.atan2(p2z - p1z, p2x - p1x);
        const mx = (p1x + p2x) * 0.5, mz = (p1z + p2z) * 0.5;

        for (const ty of scaffTiers) {
          if (ty > topPost - 0.5) continue;
          addDetail(mx, ty, mz, segLen, 0.26, 1.42, pick(PAL.woodLight, hash2(i, ty)), 0.80, segYaw);
          const rxOutRail = cx + Math.cos(am) * (rxOut + 2.38);
          const rzOutRail = cz + Math.sin(am) * (rzOut + 2.38);
          addDetail(rxOutRail, ty + 0.92, rzOutRail, segLen, 0.20, 0.20, PAL.wood[1], 0.78, segYaw);
          if ((i + Math.round(ty)) % 2 === 0) {
            addDetail(rxOutRail, ty - 1.6, rzOutRail, segLen * 1.18, 0.17, 0.17, PAL.woodDark[0], 0.80, segYaw, 0, 0.62);
            addDetail(rxOutRail, ty - 1.6, rzOutRail, segLen * 1.18, 0.17, 0.17, PAL.woodDark[1], 0.80, segYaw, 0, -0.62);
          }
          if (i % 3 === 1 && ty <= 9.0) {
            addBrazier(rxOutRail, ty + 0.5, rzOutRail, 0.7, true);
          }
        }
      }
    }

    // Stacked marble & travertine blocks
    const stoneStacks = [
      { x: 13.0, z: 10.2, w: 3, h: 2, d: 2, marble: false },
      { x: 16.5, z: 7.8, w: 2, h: 3, d: 2, marble: true },
      { x: 10.6, z: 13.4, w: 3, h: 2, d: 2, marble: false }
    ];
    for (const st of stoneStacks) {
      for (let dx = 0; dx < st.w; dx++) {
        for (let dy = 0; dy < st.h; dy++) {
          for (let dz = 0; dz < st.d; dz++) {
            if (dy === st.h - 1 && hash3(st.x + dx, dy, st.z + dz) > 0.65) continue;
            addDetail(
              st.x + dx * 0.96,
              0.86 + dy * 0.76,
              st.z + dz * 0.96,
              0.88,
              0.72,
              0.88,
              pick(st.marble ? PAL.marble : PAL.travertineLight, hash3(dx + st.x, dy, dz + st.z)),
              st.marble ? 0.42 : 0.72
            );
          }
        }
      }
    }
  }

  // Corinthian Marble Temple (x0 = 22 leaves clean >=2.5-voxel travertine alley east of Colosseum scaffolding)
  function buildMarbleTemple() {
    const x0 = 22, z0 = -7;
    const w = 10, d = 12;
    const baseY = 2;

    // Grounded travertine podium from y=0 to baseY
    for (let x = x0 - 1; x <= x0 + w; x++) {
      for (let z = z0 - 1; z <= z0 + d; z++) {
        for (let y = 0; y <= baseY; y++) {
          setVox(x, y, z, pick(PAL.travertine, hash3(x, y, z)), 0.74);
        }
      }
    }
    fillBox(x0, baseY + 1, z0, x0 + w - 1, baseY + 2, z0 + d - 1, PAL.marble, 0.40);

    // Grand marble steps grounding cleanly to y=0
    for (let step = 0; step < 4; step++) {
      const sz = z0 + d + step;
      const sy = baseY + 2 - step;
      for (let x = x0 + 1; x < x0 + w - 1; x++) {
        for (let y = 0; y <= Math.max(0, sy); y++) {
          setVox(x, y, sz, pick(PAL.marble, hash3(x, y, sz)), 0.40);
        }
      }
      if (step < 3) {
        for (let y = 0; y <= baseY + 2; y++) {
          setVox(x0, y, sz, PAL.marble[1], 0.42);
          setVox(x0 + w - 1, y, sz, PAL.marble[1], 0.42);
        }
      }
    }

    const colY0 = baseY + 3;
    const colH = 6;
    const frontXs = [x0, x0 + 2, x0 + 4, x0 + 5, x0 + 7, x0 + 9];
    for (const cx of frontXs) {
      for (let dy = 0; dy < colH; dy++) {
        const col = dy === colH - 1 ? PAL.marbleTrim[0] : pick(PAL.marble, hash2(cx, dy));
        setVox(cx, colY0 + dy, z0 + d - 1, col, 0.34);
      }
    }
    for (let cz = z0; cz <= z0 + d - 1; cz += 2) {
      for (let dy = 0; dy < colH; dy++) {
        const col = dy === colH - 1 ? PAL.marbleTrim[0] : pick(PAL.marble, hash2(cz, dy));
        setVox(x0, colY0 + dy, cz, col, 0.34);
        setVox(x0 + w - 1, colY0 + dy, cz, col, 0.34);
      }
    }

    // Recessed Cella with warm golden doorway glow
    for (let x = x0 + 2; x <= x0 + w - 3; x++) {
      for (let z = z0 + 1; z <= z0 + d - 4; z++) {
        const edge = x === x0 + 2 || x === x0 + w - 3 || z === z0 + 1 || z === z0 + d - 4;
        if (!edge) continue;
        for (let dy = 0; dy < colH; dy++) {
          const isDoor = z === z0 + d - 4 && (x === x0 + 4 || x === x0 + 5) && dy < 4;
          setVox(
            x,
            colY0 + dy,
            z,
            isDoor ? PAL.bronze[0] : pick(PAL.marbleTrim, hash3(x, colY0 + dy, z)),
            isDoor ? 0.35 : 0.54,
            isDoor ? 40 : 0
          );
        }
      }
    }

    const entY = colY0 + colH;
    fillBox(x0, entY, z0, x0 + w - 1, entY, z0 + d - 1, PAL.marble, 0.36);
    for (let x = x0; x < x0 + w; x++) {
      setVox(x, entY + 1, z0 + d - 1, PAL.goldAccent[0], 0.32);
      setVox(x, entY + 1, z0, PAL.marbleTrim[1], 0.50);
    }
    for (let z = z0; z < z0 + d; z++) {
      setVox(x0, entY + 1, z, PAL.marbleTrim[1], 0.50);
      setVox(x0 + w - 1, entY + 1, z, PAL.marbleTrim[1], 0.50);
    }
    fillBox(x0 + 1, entY + 1, z0 + 1, x0 + w - 2, entY + 1, z0 + d - 2, PAL.marble, 0.40);

    for (let step = 0; step <= 4; step++) {
      const py = entY + 2 + step;
      const lx = x0 + step;
      const rx = x0 + w - 1 - step;
      if (lx > rx) break;
      for (let x = lx; x <= rx; x++) {
        for (let z = z0; z < z0 + d; z++) {
          const isFrontGable = z === z0 + d - 1 || z === z0;
          const isSlope = x === lx || x === rx;
          if (isSlope) {
            setVox(x, py, z, pick(PAL.marble, hash3(x, py, z)), 0.36);
          } else if (isFrontGable) {
            const isRelief = step === 1 && (x === x0 + 4 || x === x0 + 5);
            setVox(x, py, z, isRelief ? PAL.goldAccent[1] : PAL.marbleTrim[0], isRelief ? 0.26 : 0.44);
          }
        }
      }
    }
    addDetail(x0 + 4.5, entY + 7.2, z0 + d - 1, 0.55, 0.95, 0.55, PAL.goldAccent[1], 0.26);

    // Flanking marble statues on pedestals
    for (const sx of [x0 + 0.1, x0 + w - 1.1]) {
      const sz = z0 + d + 2.2;
      addDetail(sx, baseY + 2.9, sz, 0.85, 0.7, 0.85, PAL.marble[0], 0.40);
      addDetail(sx, baseY + 3.85, sz, 0.52, 1.15, 0.48, PAL.marble[2], 0.35);
      addDetail(sx, baseY + 4.65, sz, 0.40, 0.42, 0.40, PAL.marble[2], 0.35);
      addDetail(sx + 0.22, baseY + 4.15, sz + 0.15, 0.12, 1.45, 0.12, PAL.goldAccent[1], 0.25);
    }

    // Temple braziers & banners
    addBrazier(x0 + 4.5, 0.5, z0 + d + 4.2, 1.25, false);
    addBrazier(x0 + 1.5, baseY + 2.5, z0 + d + 0.5, 1.0, false);
    addBrazier(x0 + w - 2.5, baseY + 2.5, z0 + d + 0.5, 1.0, false);
    addBannerPole(x0 - 1.2, 0.5, z0 + d + 3.5, 0.2);
    addBannerPole(x0 + w + 0.2, 0.5, z0 + d + 3.5, -0.2);
  }

  // Double-tiered Arched Roman Aqueduct
  function buildAqueduct() {
    const topY = 14;

    function buildSpanAlongZ(xCenter, zStart, zEnd) {
      const bay = 4;
      for (let z = zStart; z <= zEnd; z++) {
        const local = ((z - zStart) % bay + bay) % bay;
        for (let x = xCenter; x <= xCenter + 1; x++) {
          for (let y = 0; y <= topY; y++) {
            const isPier = local === 0;
            const isArchCrown = y === topY - 2;
            const isArchShoulder = y === topY - 3 && (local === 1 || local === 3);
            const isMidTie = y === 7 && (local === 1 || local === 3);
            const isMidArch = y === 8;

            if (isPier || isArchCrown || isArchShoulder || isMidTie || isMidArch) {
              const c = y === topY - 2 || y === 8 ? PAL.travertineLight : PAL.travertine;
              setVox(x, y, z, pick(c, hash3(x, y, z)), 0.74);
            } else if (y === topY - 1) {
              setVox(x, y, z, pick(PAL.travertineLight, hash3(x, y, z)), 0.72);
            } else if (y === topY && x === xCenter + 1) {
              setVox(x, y, z, pick(PAL.travertineLight, hash2(x, z)), 0.72);
            }
          }
        }
      }
    }

    function buildSpanAlongX(zCenter, xStart, xEnd) {
      const bay = 4;
      for (let x = xStart; x <= xEnd; x++) {
        const local = ((x - xStart) % bay + bay) % bay;
        for (let z = zCenter; z <= zCenter + 1; z++) {
          for (let y = 0; y <= topY; y++) {
            const isPier = local === 0;
            const isArchCrown = y === topY - 2;
            const isArchShoulder = y === topY - 3 && (local === 1 || local === 3);
            const isMidArch = y === 8;
            const isMidTie = y === 7 && (local === 1 || local === 3);

            if (isPier || isArchCrown || isArchShoulder || isMidTie || isMidArch) {
              const c = y === topY - 2 || y === 8 ? PAL.travertineLight : PAL.travertine;
              setVox(x, y, z, pick(c, hash3(x, y, z)), 0.74);
            } else if (y === topY - 1) {
              setVox(x, y, z, pick(PAL.travertineLight, hash3(x, y, z)), 0.72);
            } else if (y === topY && z === zCenter) {
              setVox(x, y, z, pick(PAL.travertineLight, hash2(x, z)), 0.72);
            }
          }
        }
      }
    }

    buildSpanAlongX(-23, 14, 35);
    buildSpanAlongZ(36, -21, 7);

    // Corner castellum tower grounded cleanly to y=0
    fillBox(35, 0, -24, 38, topY + 1, -21, PAL.travertine, 0.74);
    fillBox(35, topY + 2, -24, 38, topY + 2, -21, PAL.terracotta, 0.62);
    fillBox(36, topY + 3, -23, 37, topY + 3, -22, PAL.terracottaRidge, 0.62);

    // Terminal distribution tower grounded cleanly to y=0
    fillBox(35, 0, 7, 38, topY, 10, PAL.travertine, 0.74);
    fillBox(35, topY + 1, 7, 38, topY + 1, 10, PAL.travertineLight, 0.70);
    addBrazier(36.5, topY + 1.5, 8.5, 1.0, false);
  }

  // Mediterranean Cypress & Stone Pine Accents framed around the acropolis (clean >=1.4 voxel clearance from all stone faces)
  function buildMediterraneanFoliage() {
    const cypressSpots = [
      [18, -12, 8], [24, -12, 7], [30, -14, 8],
      [19, -10, 7], [34, -2, 8], [34, 4, 7],
      [11, -19, 8], [16, -18, 7], [-17, -15, 7], [-21, 10, 7],
      [30, 13, 7], [34, 12, 6]
    ];
    for (const [cx, cz, ch] of cypressSpots) {
      const ix = Math.round(cx), iz = Math.round(cz);
      setVox(ix, 0, iz, pick(PAL.travertineDark, hash2(ix, iz)), 0.8);
      setVox(ix, 1, iz, PAL.woodDark[0], 0.86);
      for (let dy = 0; dy < ch; dy++) {
        const t = dy / (ch - 1);
        const w = 1.08 * Math.sin(Math.pow(1 - t, 0.72) * Math.PI * 0.86) + 0.28;
        addDetail(
          ix,
          1.7 + dy * 0.74,
          iz,
          w,
          0.82,
          w,
          pick(PAL.cypress, hash3(ix, dy, iz)),
          0.86,
          (dy % 2) * 0.35
        );
      }
    }

    const pineSpots = [[-21, -12, 4.2], [20, -18, 4.0]];
    for (const [px, pz, trunkH] of pineSpots) {
      const ix = Math.round(px), iz = Math.round(pz);
      setVox(ix, 0, iz, pick(PAL.travertineDark, hash2(ix, iz)), 0.8);
      addDetail(ix, 0.5 + trunkH * 0.5, iz, 0.48, trunkH, 0.48, PAL.woodDark[0], 0.86);
      const cy = 0.5 + trunkH;
      addDetail(ix, cy + 0.3, iz, 3.2, 0.85, 3.2, PAL.pine[2], 0.86);
      addDetail(ix, cy + 0.95, iz, 3.8, 0.75, 3.6, PAL.pine[0], 0.85);
      addDetail(ix, cy + 1.5, iz, 2.5, 0.65, 2.4, PAL.pine[1], 0.84);
    }
  }

  buildAcropolisPlinth();
  buildColosseum();
  buildMarbleTemple();
  buildAqueduct();
  buildMediterraneanFoliage();

  // Face-culled voxel material with baked 4-neighbor vertex AO + rounded bevel normals
  const voxelUniforms = {
    uRomaNight: { value: 0.15 },
    uRomaTime: { value: 0.0 }
  };

  const voxelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.04
  });

  voxelMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRomaNight = voxelUniforms.uRomaNight;
    shader.uniforms.uRomaTime = voxelUniforms.uRomaTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aAO;
        attribute float aRough;
        attribute vec2 aEmissive;
        attribute vec3 aFaceU;
        attribute vec3 aFaceV;
        varying float vRomaAO;
        varying float vRomaRough;
        varying vec2 vRomaEmissive;
        varying vec2 vRomaFaceUv;
        varying vec3 vRomaViewU;
        varying vec3 vRomaViewV;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRomaAO = aAO;
        vRomaRough = aRough;
        vRomaEmissive = aEmissive;
        vRomaFaceUv = uv;
        vRomaViewU = normalize(normalMatrix * aFaceU);
        vRomaViewV = normalize(normalMatrix * aFaceV);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uRomaNight;
        uniform float uRomaTime;
        varying float vRomaAO;
        varying float vRomaRough;
        varying vec2 vRomaEmissive;
        varying vec2 vRomaFaceUv;
        varying vec3 vRomaViewU;
        varying vec3 vRomaViewV;`
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        float romaBv = 0.095;
        float romaBx = smoothstep(romaBv, 0.0, vRomaFaceUv.x) * -1.0 + smoothstep(1.0 - romaBv, 1.0, vRomaFaceUv.x);
        float romaBy = smoothstep(romaBv, 0.0, vRomaFaceUv.y) * -1.0 + smoothstep(1.0 - romaBv, 1.0, vRomaFaceUv.y);
        normal = normalize(normal + (vRomaViewU * romaBx + vRomaViewV * romaBy) * 0.40);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(vRomaRough, 0.14, 0.98);`
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= vRomaAO;
        reflectedLight.directDiffuse *= mix(0.62, 1.0, vRomaAO);
        reflectedLight.indirectSpecular *= vRomaAO;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vRomaEmissive.x > 0.5 && uRomaNight > 0.02) {
          float thresh = vRomaEmissive.y * 0.55;
          float lit = smoothstep(thresh, thresh + 0.30, uRomaNight);
          float flk = 0.88 + 0.12 * sin(uRomaTime * 7.5 + vRomaEmissive.y * 41.0) * cos(uRomaTime * 4.3 + vRomaEmissive.y * 19.0);
          vec3 warmGlow = mix(vec3(1.5, 0.72, 0.22), vec3(1.8, 1.1, 0.42), fract(vRomaEmissive.y * 7.3));
          totalEmissiveRadiance += warmGlow * lit * flk * 0.85;
        }`
      );
  };
  voxelMat.customProgramCacheKey = () => 'romaFaceCulledVoxel';

  function buildFaceCulledMesh() {
    const DIRS = [
      { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
      { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
      { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
      { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
      { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
      { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] }
    ];

    const h = 0.5;
    const pos = [];
    const norm = [];
    const uvs = [];
    const faceU = [];
    const faceV = [];
    const col = [];
    const aoAttr = [];
    const roughAttr = [];
    const emAttr = [];
    const indices = [];
    const tmpC = new THREE.Color();

    function faceCornerAO(x, y, z, d, su, sv) {
      const nx = x + d.n[0], ny = y + d.n[1], nz = z + d.n[2];
      const s1 = hasVox(nx + su * d.u[0], ny + su * d.u[1], nz + su * d.u[2]) ? 1 : 0;
      const s2 = hasVox(nx + sv * d.v[0], ny + sv * d.v[1], nz + sv * d.v[2]) ? 1 : 0;
      const c = hasVox(
        nx + su * d.u[0] + sv * d.v[0],
        ny + su * d.u[1] + sv * d.v[1],
        nz + su * d.u[2] + sv * d.v[2]
      )
        ? 1
        : 0;
      const occ = s1 && s2 ? 3 : s1 + s2 + c;
      return 1.0 - occ * 0.21;
    }

    let vCount = 0;
    for (let x = GX_MIN; x <= GX_MAX; x++) {
      for (let y = GY_MIN; y <= GY_MAX; y++) {
        for (let z = GZ_MIN; z <= GZ_MAX; z++) {
          const k = idx(x, y, z);
          const v = voxColor[k];
          if (v === 0) continue;

          tmpC.setHex(v - 1);
          const toneShift = 1.0 + (hash3(x * 5 + 3, y * 7 - 2, z * 11 + 1) - 0.5) * 0.065;
          const r = clamp(tmpC.r * toneShift, 0, 1);
          const g = clamp(tmpC.g * toneShift, 0, 1);
          const bl = clamp(tmpC.b * toneShift, 0, 1);
          const rgh = voxRough[k] / 255;
          const emByte = voxEmissive[k];
          const emX = emByte > 0 ? 1.0 : 0.0;
          const emY = emByte > 0 ? (emByte - 1) / 254.0 : 0.0;

          for (let di = 0; di < 6; di++) {
            const d = DIRS[di];
            if (hasVox(x + d.n[0], y + d.n[1], z + d.n[2])) continue;

            const a0 = faceCornerAO(x, y, z, d, -1, -1);
            const a1 = faceCornerAO(x, y, z, d, 1, -1);
            const a2 = faceCornerAO(x, y, z, d, 1, 1);
            const a3 = faceCornerAO(x, y, z, d, -1, 1);

            const n0 = d.n[0], n1 = d.n[1], n2 = d.n[2];
            const u0 = d.u[0], u1 = d.u[1], u2 = d.u[2];
            const v0 = d.v[0], v1 = d.v[1], v2 = d.v[2];

            const base = vCount;
            pos.push(
              x + n0 * h - u0 * h - v0 * h, y + n1 * h - u1 * h - v1 * h, z + n2 * h - u2 * h - v2 * h,
              x + n0 * h + u0 * h - v0 * h, y + n1 * h + u1 * h - v1 * h, z + n2 * h + u2 * h - v2 * h,
              x + n0 * h + u0 * h + v0 * h, y + n1 * h + u1 * h + v1 * h, z + n2 * h + u2 * h + v2 * h,
              x + n0 * h - u0 * h + v0 * h, y + n1 * h - u1 * h + v1 * h, z + n2 * h - u2 * h + v2 * h
            );
            norm.push(n0, n1, n2, n0, n1, n2, n0, n1, n2, n0, n1, n2);
            uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
            faceU.push(u0, u1, u2, u0, u1, u2, u0, u1, u2, u0, u1, u2);
            faceV.push(v0, v1, v2, v0, v1, v2, v0, v1, v2, v0, v1, v2);
            col.push(r, g, bl, r, g, bl, r, g, bl, r, g, bl);
            aoAttr.push(a0, a1, a2, a3);
            roughAttr.push(rgh, rgh, rgh, rgh);
            emAttr.push(emX, emY, emX, emY, emX, emY, emX, emY);

            if (a0 + a2 < a1 + a3) {
              indices.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
            } else {
              indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
            }
            vCount += 4;
          }
        }
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setAttribute('aFaceU', new THREE.Float32BufferAttribute(faceU, 3));
    geom.setAttribute('aFaceV', new THREE.Float32BufferAttribute(faceV, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geom.setAttribute('aAO', new THREE.Float32BufferAttribute(aoAttr, 1));
    geom.setAttribute('aRough', new THREE.Float32BufferAttribute(roughAttr, 1));
    geom.setAttribute('aEmissive', new THREE.Float32BufferAttribute(emAttr, 2));
    geom.setIndex(indices);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(geom, voxelMat);
    mesh.name = 'RomaAeternaVoxelArchitecture';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  const innerGroup = new THREE.Group();
  innerGroup.name = 'RomaAeternaInner';
  innerGroup.add(buildFaceCulledMesh());

  // Instanced beveled micro-details (cypresses, scaffolding, statues, braziers, stacks)
  const unitBevelGeom = createBeveledVoxelGeometry(1.0, 0.085);
  {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.74, metalness: 0.05 });
    const inst = new THREE.InstancedMesh(unitBevelGeom, mat, detailVoxels.length);
    inst.name = 'RomaAeternaDetails';
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    for (let i = 0; i < detailVoxels.length; i++) {
      const d = detailVoxels[i];
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(d.rx, d.ry, d.rz);
      dummy.scale.set(d.sx, d.sy, d.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      c.setHex(d.color);
      inst.setColorAt(i, c);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingBox();
    inst.computeBoundingSphere();
    innerGroup.add(inst);
  }

  // Animated shimmering GLSL Aqueduct Water channels
  const waterUniforms = {
    uRomaWTime: { value: 0.0 },
    uRomaSunCol: { value: new THREE.Color(0xffca80) },
    uRomaNight: { value: 0.1 }
  };

  const aqMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    vertexShader: /* glsl */`
      varying vec2 vAqUv;
      void main() {
        vAqUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uRomaWTime;
      uniform vec3 uRomaSunCol;
      uniform float uRomaNight;
      varying vec2 vAqUv;
      void main() {
        float flow = sin(vAqUv.y * 24.0 - uRomaWTime * 6.5) * 0.5 + 0.5;
        float foam = smoothstep(0.65, 0.98, flow * sin(vAqUv.x * 12.0 + uRomaWTime * 3.0) * 0.5 + flow * 0.5);
        vec3 base = mix(vec3(0.08, 0.48, 0.72), vec3(0.04, 0.16, 0.30), uRomaNight);
        vec3 col = mix(base, vec3(0.86, 0.94, 0.98), foam * 0.50);
        col += uRomaSunCol * pow(flow, 6.0) * 0.42 * (1.0 - uRomaNight * 0.75);
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const aq1 = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 22), aqMat);
  aq1.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  aq1.position.set(24.5, 14.35, -22);
  aq1.userData.noShadowCast = true;
  innerGroup.add(aq1);

  const aq2 = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 29), aqMat);
  aq2.rotation.x = -Math.PI / 2;
  aq2.position.set(36, 14.35, -7);
  aq2.userData.noShadowCast = true;
  innerGroup.add(aq2);

  // Animated Ceremonial Brazier Flames (warm restrained HDR glow)
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xff9d3b,
    emissive: new THREE.Color(0xff741c),
    emissiveIntensity: 1.75,
    roughness: 0.4,
    metalness: 0.0
  });
  const flameInst = new THREE.InstancedMesh(unitBevelGeom, flameMat, fireSites.length);
  flameInst.name = 'RomaBrazierFlames';
  flameInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flameInst.userData.noShadowCast = true;
  flameInst.userData.excludeFromBounds = true;
  innerGroup.add(flameInst);

  // Animated Roman Crimson Banners
  const bannerGeo = new THREE.PlaneGeometry(0.95, 1.85, 2, 6);
  const bannerMat = new THREE.MeshStandardMaterial({
    color: PAL.redBanner[0],
    roughness: 0.76,
    metalness: 0.05,
    side: THREE.DoubleSide
  });
  const bannerMeshes = [];
  for (const bp of bannerPoles) {
    const bm = new THREE.Mesh(bannerGeo, bannerMat);
    bm.position.set(bp.x, bp.y - 0.5, bp.z);
    bm.rotation.y = bp.yaw;
    bm.userData.phase = bp.phase;
    bm.userData.baseYaw = bp.yaw;
    bm.userData.excludeFromBounds = true;
    innerGroup.add(bm);
    bannerMeshes.push(bm);
  }

  // Normalize scale and ground flush on travertine acropolis bluff (groundY = 4.2)
  const { outerGroup, bounds, scaleApplied, localSize } = normalizeAndPlace(innerGroup, slot, {
    useTargetScale: true,
    centerXZ: true,
    groundYToZero: true
  });

  // Subtle grounded contact-AO shadow
  const contactAO = createContactShadow(localSize.x * 0.50, localSize.z * 0.50, 0.28);
  outerGroup.add(contactAO);

  harmonizeMaterials(outerGroup, sharedContext, {
    maxEmissive: 1.9,
    castShadow: true,
    receiveShadow: true
  });

  const dummy = new THREE.Object3D();

  function update(t, _dt = 0.016, proximity = 0.0) {
    const ls = getSafeLightingState(sharedContext);
    const tw = THREE.MathUtils.clamp(ls.twilightFactor ?? 0.1, 0, 1);

    voxelUniforms.uRomaTime.value = t;
    voxelUniforms.uRomaNight.value = THREE.MathUtils.lerp(0.18, 1.0, tw);

    waterUniforms.uRomaWTime.value = t;
    waterUniforms.uRomaSunCol.value.copy(ls.sunColor);
    waterUniforms.uRomaNight.value = tw;

    flameMat.emissiveIntensity = THREE.MathUtils.lerp(1.15, 1.95, tw) * (0.94 + 0.08 * Math.sin(t * 9.0));

    // Flickering ceremonial fire bowls
    for (let i = 0; i < fireSites.length; i++) {
      const f = fireSites[i];
      const pulse = 0.82 + 0.24 * Math.sin(t * 7.2 + f.phase) * Math.cos(t * 4.1 + f.phase * 1.7);
      const s = f.size * pulse;
      dummy.position.set(f.x, f.y + s * 0.22, f.z);
      dummy.rotation.set(0, t * 1.8 + f.phase, 0);
      dummy.scale.set(s * 0.85, s * 1.35, s * 0.85);
      dummy.updateMatrix();
      flameInst.setMatrixAt(i, dummy.matrix);
    }
    flameInst.instanceMatrix.needsUpdate = true;

    // Gentle Mediterranean breeze on banners
    for (let i = 0; i < bannerMeshes.length; i++) {
      const bm = bannerMeshes[i];
      const ph = bm.userData.phase;
      bm.rotation.y = bm.userData.baseYaw + Math.sin(t * 2.1 + ph) * (0.14 + 0.08 * proximity);
      bm.rotation.z = Math.cos(t * 2.8 + ph * 1.3) * 0.06;
    }
  }

  // Run initial frame so instanced flames have valid matrices immediately
  update(0, 0.016, 0);

  function dispose() {
    disposeObject3D(outerGroup, sharedContext?.envMap || sharedContext?.scene?.environment || null);
  }

  return {
    id: slot.id,
    name: slot.name,
    group: outerGroup,
    bounds,
    scaleApplied,
    heroCameraAnchor: slot.heroCameraAnchor,
    moodPreset: slot.moodPreset,
    update,
    dispose
  };
}
