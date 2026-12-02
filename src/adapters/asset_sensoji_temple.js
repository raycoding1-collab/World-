import * as THREE from 'three';
import {
  getHeroSlot,
  getSafeLightingState,
  normalizeAndPlace,
  harmonizeMaterials,
  createContactShadow,
  disposeObject3D
} from './utils.js';

export const HERO_ID = 'sensoji-temple';

// ---------------------------------------------------------------------------
// Fast Indexed Geometry Accumulator (clean single-draw-call batching by material)
// ---------------------------------------------------------------------------
class MeshBatch {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.idx = [];
  }

  get vertCount() {
    return this.pos.length / 3;
  }

  pushVert(x, y, z, nx, ny, nz, u = 0, v = 0) {
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uv.push(u, v);
    return id;
  }

  addQuad(p0, p1, p2, p3, uvs = null, flatNormal = true) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    void flatNormal;

    const u0 = uvs ? uvs[0] : [0, 0];
    const u1 = uvs ? uvs[1] : [1, 0];
    const u2 = uvs ? uvs[2] : [1, 1];
    const u3 = uvs ? uvs[3] : [0, 1];

    const i0 = this.pushVert(p0[0], p0[1], p0[2], nx, ny, nz, u0[0], u0[1]);
    const i1 = this.pushVert(p1[0], p1[1], p1[2], nx, ny, nz, u1[0], u1[1]);
    const i2 = this.pushVert(p2[0], p2[1], p2[2], nx, ny, nz, u2[0], u2[1]);
    const i3 = this.pushVert(p3[0], p3[1], p3[2], nx, ny, nz, u3[0], u3[1]);
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  addBox(cx, cy, cz, sx, sy, sz, yaw = 0, uvScale = 0.25) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const xf = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];

    // 6 faces with outward CCW winding and world-metric UVs
    const faces = [
      // +Z
      [xf(-hx, -hy, hz), xf(hx, -hy, hz), xf(hx, hy, hz), xf(-hx, hy, hz), sx * uvScale, sy * uvScale],
      // -Z
      [xf(hx, -hy, -hz), xf(-hx, -hy, -hz), xf(-hx, hy, -hz), xf(hx, hy, -hz), sx * uvScale, sy * uvScale],
      // +X
      [xf(hx, -hy, hz), xf(hx, -hy, -hz), xf(hx, hy, -hz), xf(hx, hy, hz), sz * uvScale, sy * uvScale],
      // -X
      [xf(-hx, -hy, -hz), xf(-hx, -hy, hz), xf(-hx, hy, hz), xf(-hx, hy, -hz), sz * uvScale, sy * uvScale],
      // +Y
      [xf(-hx, hy, hz), xf(hx, hy, hz), xf(hx, hy, -hz), xf(-hx, hy, -hz), sx * uvScale, sz * uvScale],
      // -Y
      [xf(-hx, -hy, -hz), xf(hx, -hy, -hz), xf(hx, -hy, hz), xf(-hx, -hy, hz), sx * uvScale, sz * uvScale]
    ];
    for (const [p0, p1, p2, p3, uw, vh] of faces) {
      this.addQuad(p0, p1, p2, p3, [[0, 0], [uw, 0], [uw, vh], [0, vh]]);
    }
  }

  addCone(cx, cy, cz, rBot, rTop, h, segs = 12, capBottom = true, capTop = true) {
    const y0 = cy - h * 0.5;
    const y1 = cy + h * 0.5;
    const slope = (rBot - rTop) / Math.max(h, 1e-4);
    const base = this.vertCount;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const nl = Math.hypot(1, slope);
      const nx = ca / nl, ny = slope / nl, nz = sa / nl;
      this.pushVert(cx + rBot * ca, y0, cz + rBot * sa, nx, ny, nz, u * 2, 0);
      this.pushVert(cx + rTop * ca, y1, cz + rTop * sa, nx, ny, nz, u * 2, h * 0.35);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      const b = base + (i + 1) * 2;
      this.idx.push(a, a + 1, b + 1, a, b + 1, b);
    }

    if (capTop && rTop > 1e-4) {
      const cIdx = this.pushVert(cx, y1, cz, 0, 1, 0, 0.5, 0.5);
      const ringStart = this.vertCount;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        this.pushVert(cx + rTop * Math.cos(a), y1, cz + rTop * Math.sin(a), 0, 1, 0, 0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
      }
      for (let i = 0; i < segs; i++) {
        this.idx.push(cIdx, ringStart + i + 1, ringStart + i);
      }
    }

    if (capBottom && rBot > 1e-4) {
      const cIdx = this.pushVert(cx, y0, cz, 0, -1, 0, 0.5, 0.5);
      const ringStart = this.vertCount;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        this.pushVert(cx + rBot * Math.cos(a), y0, cz + rBot * Math.sin(a), 0, -1, 0, 0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
      }
      for (let i = 0; i < segs; i++) {
        this.idx.push(cIdx, ringStart + i, ringStart + i + 1);
      }
    }
  }

  addSphere(cx, cy, cz, rx, ry, rz, uSegs = 12, vSegs = 8) {
    const base = this.vertCount;
    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const phi = v * Math.PI;
      const sp = Math.sin(phi), cp = Math.cos(phi);
      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const th = u * Math.PI * 2;
        const nx = sp * Math.cos(th);
        const ny = cp;
        const nz = sp * Math.sin(th);
        this.pushVert(cx + nx * rx, cy + ny * ry, cz + nz * rz, nx, ny, nz, u, 1 - v);
      }
    }
    const stride = uSegs + 1;
    for (let iv = 0; iv < vSegs; iv++) {
      for (let iu = 0; iu < uSegs; iu++) {
        const a = base + iv * stride + iu;
        const b = a + 1;
        const c = a + stride + 1;
        const d = a + stride;
        this.idx.push(a, b, c, a, c, d);
      }
    }
  }

  addTube(p0, p1, radius, segs = 6) {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const zx = dx / len, zy = dy / len, zz = dz / len;
    const up = Math.abs(zy) < 0.92 ? [0, 1, 0] : [1, 0, 0];
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    const xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    const base = this.vertCount;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const nx = xx * ca + yx * sa;
      const ny = xy * ca + yy * sa;
      const nz = xz * ca + yz * sa;
      this.pushVert(p0[0] + nx * radius, p0[1] + ny * radius, p0[2] + nz * radius, nx, ny, nz, u, 0);
      this.pushVert(p1[0] + nx * radius, p1[1] + ny * radius, p1[2] + nz * radius, nx, ny, nz, u, len * 0.4);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      const b = base + (i + 1) * 2;
      this.idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }

  /**
   * Direct Three.js port of `_add_curved_japanese_roof()` from Tokyo-city/src/assets_tokyo.py!
   * Builds an authentic concave sori + upturned terimukuri-eave irimoya/kawara roof
   * with thick underside fascia lip and prominent omune main ridge beam.
   * Local Three.js Y-up: center = [cx, cy, cz], wEave along X, dEave along Z.
   */
  addCurvedJapaneseRoof({
    center,
    wEave,
    dEave,
    wRidge,
    dRidge,
    height,
    upturn = 0.65,
    steps = 14,
    ridgeAxis = 'z'
  }) {
    const [cx, cy, cz] = center;
    const rings = [];
    steps = Math.max(steps, 12); // enough rings for a smooth concave sweep

    for (let s = 0; s <= steps; s++) {
      const t = s / steps; // 0 = eave, 1 = ridge top
      const wx = 0.5 * (wEave * (1 - t) + wRidge * t);
      const dz = 0.5 * (dEave * (1 - t) + dRidge * t);
      // Deep concave sori: steep near the ridge, long flat-sweeping eaves (t^1.45 read as a
      // near-straight pyramid, so the roofs looked like heavy blocks).
      const yBase = cy + height * Math.pow(t, 2.05);
      const cornerLift = upturn * Math.pow(1 - t, 2.1);

      // 8-point perimeter ring ordered CW from above so outward roof normals point UP & OUT
      const pts2d = [
        [-wx, -dz, 1.0],
        [0.0, -dz, 0.0],
        [wx, -dz, 1.0],
        [wx, 0.0, 0.0],
        [wx, dz, 1.0],
        [0.0, dz, 0.0],
        [-wx, dz, 1.0],
        [-wx, 0.0, 0.0]
      ];
      rings.push(pts2d.map(([px, pz, isCorner]) => [cx + px, yBase + cornerLift * isCorner, cz + pz]));
    }

    const n = 8;
    const uvScaleU = Math.max(wEave, dEave) * 0.22;
    const uvScaleV = Math.max(height, 1.0) * 0.45;

    for (let s = 0; s < steps; s++) {
      const v0 = (s / steps) * uvScaleV;
      const v1 = ((s + 1) / steps) * uvScaleV;
      for (let i = 0; i < n; i++) {
        const inext = (i + 1) % n;
        const u0 = (i / 2) * (uvScaleU * 0.5);
        const u1 = ((i + 1) / 2) * (uvScaleU * 0.5);
        // Outward-facing upper roof quad
        this.addQuad(
          rings[s][i],
          rings[s + 1][i],
          rings[s + 1][inext],
          rings[s][inext],
          [[u0, v0], [u0, v1], [u1, v1], [u1, v0]]
        );
      }
    }

    // Cap ridge top cleanly
    const topR = rings[steps];
    this.addQuad(topR[0], topR[6], topR[4], topR[2]);

    // Thick eave fascia underside lip so low camera angles see solid roof thickness
    // Thin eave edge: real kawara eaves read as a slim line, not a slab.
    const thick = Math.max(0.14, height * 0.035);
    const eaveR = rings[0];
    const underR = eaveR.map((p) => [p[0], p[1] - thick, p[2]]);
    for (let i = 0; i < n; i++) {
      const inext = (i + 1) % n;
      this.addQuad(underR[i], eaveR[i], eaveR[inext], underR[inext]);
    }
    // Underside soffit closing
    this.addQuad(underR[0], underR[2], underR[4], underR[6]);

    // Prominent main ridge beam (omune) + sculpted onigawara ridge end caps
    const rw = ridgeAxis === 'z' ? Math.max(0.38, wRidge + 0.25) : Math.max(0.55, wRidge + 0.45);
    const rd = ridgeAxis === 'z' ? Math.max(0.55, dRidge + 0.45) : Math.max(0.38, dRidge + 0.25);
    this.addBox(cx, cy + height + 0.24, cz, rw, 0.46, rd, 0, 0.35);

    // Upturned onigawara ridge-end ornaments
    if (dRidge > wRidge * 1.4) {
      for (const sz of [-1, 1]) {
        this.addBox(cx, cy + height + 0.56, cz + sz * (rd * 0.5 + 0.08), rw * 1.15, 0.55, 0.36);
      }
    } else if (wRidge > dRidge * 1.4) {
      for (const sx of [-1, 1]) {
        this.addBox(cx + sx * (rw * 0.5 + 0.08), cy + height + 0.56, cz, 0.36, 0.55, rd * 1.15);
      }
    }
  }

  toBufferGeometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setIndex(this.idx);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

// ---------------------------------------------------------------------------
// Museum-Grade Procedural CanvasTexture PBR Maps (with headless Node fallback)
// ---------------------------------------------------------------------------
function makeCanvasTex(width, height, draw, { srgb = true, repeat = [1, 1], clamp = false } = {}) {
  if (typeof document === 'undefined') {
    const data = new Uint8Array(64 * 64 * 4).fill(200);
    const t = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
    t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d'), width, height);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createSensojiTextures() {
  let seed = 1649; // Edo era Senso-ji reconstruction seed
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  // 1. Corrugated Ibushi-Kawara ceramic roof tiles (albedo + bump)
  const kawaraAlbedo = makeCanvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#4a5058';
    ctx.fillRect(0, 0, w, h);
    const cols = 16;
    const rows = 12;
    const cw = w / cols;
    const rh = h / rows;
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const g = ctx.createLinearGradient(x, 0, x + cw, 0);
      g.addColorStop(0.0, '#363b42');
      g.addColorStop(0.28, '#575e67');
      g.addColorStop(0.55, '#6a727c');
      g.addColorStop(0.85, '#42474e');
      g.addColorStop(1.0, '#2d3137');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, cw, h);
    }
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      ctx.fillStyle = 'rgba(10, 12, 16, 0.58)';
      ctx.fillRect(0, y, w, 4);
      ctx.fillStyle = 'rgba(130, 140, 152, 0.14)';
      ctx.fillRect(0, y + 4, w, 2);
      for (let c = 0; c < cols; c++) {
        const v = (rnd() - 0.5) * 18;
        ctx.fillStyle = v > 0 ? `rgba(180,190,200,${v / 260})` : `rgba(8,10,14,${-v / 200})`;
        ctx.fillRect(c * cw, y, cw, rh);
      }
    }
  });

  const kawaraBump = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      const cols = 16;
      const rows = 12;
      const cw = w / cols;
      const rh = h / rows;
      for (let c = 0; c < cols; c++) {
        const x = c * cw;
        const g = ctx.createLinearGradient(x, 0, x + cw, 0);
        g.addColorStop(0.0, '#282828');
        g.addColorStop(0.45, '#e8e8e8');
        g.addColorStop(0.9, '#3a3a3a');
        g.addColorStop(1.0, '#202020');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, cw, h);
      }
      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = '#181818';
        ctx.fillRect(0, r * rh, w, 4);
      }
    },
    { srgb: false }
  );

  // 2. Weathered Edo Vermilion Lacquered Cedar
  const vermilionAlbedo = makeCanvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#b43022';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 220; i++) {
      const x = rnd() * w;
      const alpha = 0.04 + rnd() * 0.09;
      ctx.fillStyle = rnd() > 0.45 ? `rgba(68, 12, 8, ${alpha})` : `rgba(218, 86, 52, ${alpha * 0.7})`;
      ctx.fillRect(x, 0, 1 + rnd() * 3.5, h);
    }
    // Subtle aged lacquer mottling
    for (let i = 0; i < 85; i++) {
      ctx.fillStyle = `rgba(34, 10, 6, ${0.03 + rnd() * 0.05})`;
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h, 10 + rnd() * 34, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 3. Hand-Dressed Weathered Granite Flagstones
  const graniteAlbedo = makeCanvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#8b877e';
    ctx.fillRect(0, 0, w, h);
    const rows = 4;
    const cols = 4;
    const rw = w / cols;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (rw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const shade = 128 + Math.floor(rnd() * 32);
        ctx.fillStyle = `rgb(${shade}, ${shade - 3}, ${shade - 8})`;
        ctx.fillRect(c * rw + offset + 2, r * rh + 2, rw - 4, rh - 4);
      }
    }
    // Mineral speckle & soft moss in mortar joints
    for (let i = 0; i < 3200; i++) {
      const k = rnd() > 0.5 ? 230 : 42;
      ctx.fillStyle = `rgba(${k},${k},${k},${0.06 + rnd() * 0.12})`;
      ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
    ctx.strokeStyle = 'rgba(42, 46, 36, 0.62)';
    ctx.lineWidth = 4;
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * rh);
      ctx.lineTo(w, r * rh);
      ctx.stroke();
    }
  });

  // 4. Giant Crimson Chōchin Paper Lantern (ribbed bamboo hoops + painted Edo calligraphy!)
  const chochinMap = makeCanvasTex(
    1024,
    512,
    (ctx, w, h) => {
      // Rich crimson washi body
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#141212');
      grad.addColorStop(0.11, '#141212');
      grad.addColorStop(0.13, '#b89138');
      grad.addColorStop(0.15, '#b82118');
      grad.addColorStop(0.5, '#d6281c');
      grad.addColorStop(0.85, '#b82118');
      grad.addColorStop(0.87, '#b89138');
      grad.addColorStop(0.89, '#141212');
      grad.addColorStop(1.0, '#141212');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Horizontal bamboo ribs
      for (let y = Math.floor(h * 0.16); y < Math.floor(h * 0.84); y += 16) {
        ctx.fillStyle = 'rgba(45, 8, 5, 0.42)';
        ctx.fillRect(0, y, w, 3);
        ctx.fillStyle = 'rgba(255, 165, 110, 0.12)';
        ctx.fillRect(0, y + 3, w, 2);
      }

      // Bold white-edged Edo calligraphy on front & back faces (u = 0.25 and u = 0.75)
      for (const cx of [w * 0.25, w * 0.75]) {
        // Subtle traditional vertical cartouche highlight
        ctx.fillStyle = 'rgba(255, 240, 214, 0.92)';
        ctx.beginPath();
        ctx.ellipse(cx, h * 0.5, 56, 152, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#181414';
        ctx.stroke();

        // Stylized bold brush strokes ("小舟町" / "浅草寺" temple lantern calligraphy)
        ctx.fillStyle = '#121010';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 62px serif';
        ctx.fillText('浅', cx, h * 0.34);
        ctx.fillText('草', cx, h * 0.50);
        ctx.fillText('寺', cx, h * 0.66);
      }
    },
    { clamp: true }
  );

  // 5. Shoji / Koshi Lattice Sanctuary Entrance Texture
  const shojiMap = makeCanvasTex(512, 512, (ctx, w, h) => {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.55, 20, w * 0.5, h * 0.5, w * 0.6);
    grad.addColorStop(0.0, '#ffd48a');
    grad.addColorStop(0.55, '#e89c4a');
    grad.addColorStop(1.0, '#7a451c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Dark timber koshi vertical & horizontal lattice muntins
    ctx.fillStyle = '#241812';
    for (let i = 0; i <= 16; i++) {
      ctx.fillRect((i / 16) * w - 4, 0, 8, h);
    }
    for (let j = 0; j <= 8; j++) {
      ctx.fillRect(0, (j / 8) * h - 5, w, 10);
    }
    // Thick central temple door stiles
    ctx.fillRect(w * 0.485, 0, w * 0.03, h);
    ctx.fillRect(0, h * 0.68, w, h * 0.04);
  });

  return { kawaraAlbedo, kawaraBump, vermilionAlbedo, graniteAlbedo, chochinMap, shojiMap };
}

/**
 * Create a barrel-shaped Chōchin paper lantern geometry with clean upright cylindrical UVs.
 */
function buildChochinLanternGeometry(radius, height, nu = 32, nv = 18) {
  const pos = [];
  const nrm = [];
  const uv = [];
  const idx = [];

  for (let iv = 0; iv <= nv; iv++) {
    const v = iv / nv;
    const y = (v - 0.5) * height;
    const bulge = Math.pow(Math.sin(v * Math.PI), 0.42);
    let r = radius * (0.58 + 0.42 * bulge);
    if (v < 0.09 || v > 0.91) r = radius * 0.62;
    for (let iu = 0; iu <= nu; iu++) {
      const u = iu / nu;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      pos.push(r * ca, y, r * sa);
      nrm.push(ca, (v - 0.5) * 0.35, sa);
      uv.push(u, 1 - v);
    }
  }
  const stride = nu + 1;
  for (let iv = 0; iv < nv; iv++) {
    for (let iu = 0; iu < nu; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      idx.push(a, d, c, a, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Create soft procedural radial incense smoke sprite texture.
 */
function createIncenseSmokeTexture() {
  return makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.5);
      g.addColorStop(0.0, 'rgba(235, 228, 218, 0.72)');
      g.addColorStop(0.42, 'rgba(218, 212, 206, 0.36)');
      g.addColorStop(0.75, 'rgba(195, 192, 190, 0.10)');
      g.addColorStop(1.0, 'rgba(180, 180, 180, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    { srgb: true, clamp: true }
  );
}

export async function init(sharedContext = {}) {
  const slot = getHeroSlot(sharedContext, HERO_ID);
  const tex = createSensojiTextures();

  // Shared PBR material palette (physically calibrated for ACESFilmic + PMREM)
  const mats = {
    vermilion: new THREE.MeshStandardMaterial({
      color: 0xd04030,
      map: tex.vermilionAlbedo,
      roughness: 0.42,
      metalness: 0.06
    }),
    // Dark-silver glazed ibushi-kawara: a glossy dielectric whose grazing sky reflections trace
    // the roof curves (the old near-black albedo + metalness rendered as flat black at dusk).
    kawara: new THREE.MeshStandardMaterial({
      color: 0xdde3ea,
      map: tex.kawaraAlbedo,
      bumpMap: tex.kawaraBump,
      bumpScale: 0.14,
      roughness: 0.34,
      metalness: 0.04,
      envMapIntensity: 1.4
    }),
    plaster: new THREE.MeshStandardMaterial({
      color: 0xe6e0d4,
      roughness: 0.84,
      metalness: 0.02
    }),
    darkTimber: new THREE.MeshStandardMaterial({
      color: 0x3b2c22,
      roughness: 0.72,
      metalness: 0.05
    }),
    granite: new THREE.MeshStandardMaterial({
      color: 0xbcb8ae,
      map: tex.graniteAlbedo,
      roughness: 0.82,
      metalness: 0.04
    }),
    bronze: new THREE.MeshStandardMaterial({
      color: 0xd4a246,
      roughness: 0.30,
      metalness: 0.84
    }),
    darkBronze: new THREE.MeshStandardMaterial({
      color: 0x4b4236,
      roughness: 0.42,
      metalness: 0.78
    }),
    chochin: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.chochinMap,
      emissive: new THREE.Color(0xff5226),
      emissiveMap: tex.chochinMap,
      emissiveIntensity: 1.15,
      roughness: 0.72,
      metalness: 0.02
    }),
    warmLantern: new THREE.MeshStandardMaterial({
      color: 0xfff0d4,
      emissive: new THREE.Color(0xffa43c),
      emissiveIntensity: 1.35,
      roughness: 0.65,
      metalness: 0.0
    }),
    sanctuaryShoji: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.shojiMap,
      emissive: new THREE.Color(0xffa23a),
      emissiveMap: tex.shojiMap,
      emissiveIntensity: 0.85,
      roughness: 0.58,
      metalness: 0.04
    })
  };

  // Batched architectural geometry buckets (7 clean draw calls for the entire precinct!)
  const B = {
    vermilion: new MeshBatch(),
    kawara: new MeshBatch(),
    plaster: new MeshBatch(),
    darkTimber: new MeshBatch(),
    granite: new MeshBatch(),
    bronze: new MeshBatch(),
    darkBronze: new MeshBatch(),
    warmLantern: new MeshBatch()
  };

  // NOTE ON PRECINCT ORIENTATION:
  // Slot yaw = -0.72 places local -X pointing directly toward the lagoon center & hero camera [14, 14.5, -2]!
  // So we compose the ensemble facing -X:
  //   - Hōzōmon Gate at x = -23.0, z = -1.5 (framing the waterfront approach)
  //   - Bronze Jōkōrō Incense Cauldron at x = -6.0, z = -1.5 (forecourt center)
  //   - Hondo Main Hall at x = +16.5, z = -3.0 (monumental focal hall facing -X)
  //   - 5-Story Gojū-no-tō Pagoda at x = -4.0, z = +21.5 (soaring 53.3m silhouette on the south flank!)
  // Wait: built in faithful metric proportions and scaled by ~0.525 via normalizeAndPlace so the
  // entire ensemble fits cleanly inside the 48m x 44m Asakusa Sanctuary pad (target ~38m x 28m x 34m)!

  // -------------------------------------------------------------------------
  // A. CEREMONIAL GRANITE PRECINCT PLAZA & FORECOURT RUNNER (base flush y = 0)
  // -------------------------------------------------------------------------
  B.granite.addBox(-1.0, 0.22, 4.5, 68.0, 0.44, 58.0, 0, 0.14);
  // Subtle raised dark-granite ceremonial runner walkway from Hōzōmon -> Jōkōrō -> Hondo steps
  B.darkTimber.addBox(-4.5, 0.46, -1.8, 36.0, 0.06, 5.2, 0, 0.25);
  const Y0 = 0.44; // Precinct plaza top elevation

  // -------------------------------------------------------------------------
  // B. HONDO (MAIN HALL — 34.5 x 32.7 x 29.5m authentic metric proportions)
  //    Centered at (hx = +16.5, hz = -3.0), front facade facing -X!
  // -------------------------------------------------------------------------
  {
    const hx = 16.5, hz = -3.0;
    const hW = 28.0; // depth along X
    const hD = 32.5; // width along Z (grand frontage facing -X)
    const podH = 3.0;

    // Stepped granite podium (kidan) + broad 8-step front ceremonial staircase facing -X
    B.granite.addBox(hx, Y0 + podH * 0.5, hz, hW + 4.4, podH, hD + 4.4, 0, 0.18);
    B.granite.addBox(hx, Y0 + 0.32, hz, hW + 5.6, 0.64, hD + 5.6, 0, 0.18);
    for (let s = 0; s < 8; s++) {
      const sx = hx - hW * 0.5 - 2.35 - s * 0.58;
      const sh = podH - s * 0.36;
      B.granite.addBox(sx, Y0 + sh * 0.5, hz, 0.66, sh, 13.4, 0, 0.22);
    }
    // Carved granite stair balustrades flanking the staircase
    for (const sideZ of [-7.0, 7.0]) {
      B.granite.addBox(hx - hW * 0.5 - 4.4, Y0 + 1.5, hz + sideZ, 5.0, 2.6, 0.72, 0, 0.22);
    }

    const hallY = Y0 + podH;
    const hallH = 10.6;

    // White shikkui plaster recessed inner core + dark timber upper frieze
    B.plaster.addBox(hx + 0.6, hallY + hallH * 0.5, hz, hW - 3.0, hallH - 0.6, hD - 3.0, 0, 0.2);

    // Monumental vermilion perimeter colonnade (6 x 7 bays) + 3-tier dougong brackets
    const colXs = [-hW * 0.5 + 0.8, -hW * 0.22, hW * 0.12, hW * 0.5 - 0.8];
    const colZs = [-hD * 0.5 + 0.9, -hD * 0.31, -hD * 0.11, hD * 0.11, hD * 0.31, hD * 0.5 - 0.9];
    for (let ix = 0; ix < colXs.length; ix++) {
      for (let iz = 0; iz < colZs.length; iz++) {
        if (ix !== 0 && ix !== colXs.length - 1 && iz !== 0 && iz !== colZs.length - 1) continue;
        const cx = hx + colXs[ix];
        const cz = hz + colZs[iz];
        B.granite.addCone(cx, hallY + 0.28, cz, 0.62, 0.52, 0.56, 10);
        B.vermilion.addCone(cx, hallY + 0.56 + (hallH - 0.56) * 0.5, cz, 0.44, 0.39, hallH - 0.56, 12);
        // 3-tier dougong bracket cluster atop every pillar
        for (let bi = 0; bi < 3; bi++) {
          const bw = 1.05 + bi * 0.45;
          B.vermilion.addBox(cx, hallY + hallH - 0.2 + bi * 0.26, cz, bw, 0.22, bw, 0, 0.3);
        }
      }
    }

    // Horizontal vermilion nageshi tie-beams & wrap-around veranda railing (koran)
    B.vermilion.addBox(hx, hallY + hallH - 0.35, hz, hW + 0.4, 0.65, hD + 0.4);
    B.vermilion.addBox(hx, hallY + 0.85, hz + hD * 0.5 + 1.35, hW + 2.8, 0.32, 0.28);
    B.vermilion.addBox(hx, hallY + 0.85, hz - hD * 0.5 - 1.35, hW + 2.8, 0.32, 0.28);
    B.vermilion.addBox(hx + hW * 0.5 + 1.35, hallY + 0.85, hz, 0.28, 0.32, hD + 2.8);

    // Radiating dark wooden taruki rafter tails under the grand eaves
    const eaveY = hallY + hallH + 0.48;
    for (let i = 0; i < 18; i++) {
      const rz = hz - hD * 0.48 + (i / 17) * (hD * 0.96);
      B.darkTimber.addBox(hx, eaveY, rz, hW + 8.6, 0.18, 0.16);
    }
    for (let i = 0; i < 15; i++) {
      const rx = hx - hW * 0.48 + (i / 14) * (hW * 0.96);
      B.darkTimber.addBox(rx, eaveY, hz, 0.16, 0.18, hD + 8.6);
    }

    // Monumental double-curved sweeping dark kawara Irimoya roof (ridge runs along Z!)
    const roofY = hallY + hallH + 0.65;
    B.kawara.addCurvedJapaneseRoof({
      center: [hx, roofY, hz],
      wEave: hW + 10.6,
      dEave: hD + 10.8,
      wRidge: 1.8,
      dRidge: hD * 0.54,
      height: 13.8,
      upturn: 1.95,
      steps: 9,
      ridgeAxis: 'z'
    });

    // Gold ridge crest trim & decorative gable finials (chigi/katsuogi accent)
    for (const sz of [-1, 1]) {
      B.bronze.addCone(hx, roofY + 14.55, hz + sz * (hD * 0.27 + 0.25), 0.45, 0.12, 1.35, 10);
    }
    B.bronze.addBox(hx, roofY + 14.28, hz, 0.42, 0.22, hD * 0.52);

    // Front gable porch canopy (kohai) over the front steps facing -X
    B.kawara.addCurvedJapaneseRoof({
      center: [hx - hW * 0.5 - 2.6, hallY + 7.2, hz],
      wEave: 6.4,
      dEave: 14.5,
      wRidge: 2.2,
      dRidge: 10.2,
      height: 2.8,
      upturn: 0.72,
      steps: 5,
      ridgeAxis: 'z'
    });
  }

  // -------------------------------------------------------------------------
  // C. FIVE-STORY GOJŪ-NO-TŌ PAGODA (53.3m authentic tapered 5-story tower!)
  //    Positioned at (px = -4.5, pz = +20.0) on the sunlit south flank
  // -------------------------------------------------------------------------
  const pagBellAnchors = [];
  {
    const px = -4.5, pz = 20.0;
    const baseW = 10.6;
    const podH = 3.0;

    // Stepped granite podium (kidan)
    B.granite.addBox(px, Y0 + podH * 0.5, pz, baseW + 3.4, podH, baseW + 3.4, 0, 0.18);
    B.granite.addBox(px, Y0 + 0.28, pz, baseW + 4.4, 0.56, baseW + 4.4, 0, 0.18);

    let curY = Y0 + podH;
    const storyHeights = [6.2, 5.2, 4.7, 4.3, 4.1];
    const storyWidths = [10.4, 9.2, 8.2, 7.3, 6.5];
    const roofOverhangs = [4.4, 4.0, 3.7, 3.4, 3.2];
    const roofHeights = [2.5, 2.3, 2.2, 2.1, 3.0];

    for (let si = 0; si < 5; si++) {
      const sw = storyWidths[si];
      const sh = storyHeights[si];
      const rh = roofHeights[si];
      const ov = roofOverhangs[si];
      const hw = sw * 0.5;

      // White shikkui plaster core
      B.plaster.addBox(px, curY + sh * 0.5, pz, sw - 0.45, sh, sw - 0.45, 0, 0.25);

      // 12 perimeter vermilion pillars + 3-tier dougong bracket clusters
      for (let ix = 0; ix < 4; ix++) {
        for (let iz = 0; iz < 4; iz++) {
          if (ix !== 0 && ix !== 3 && iz !== 0 && iz !== 3) continue;
          const cx = px - hw + (ix / 3) * sw;
          const cz = pz - hw + (iz / 3) * sw;
          B.vermilion.addCone(cx, curY + sh * 0.5, cz, 0.27, 0.23, sh, 10);
          for (let bi = 0; bi < 3; bi++) {
            const bsz = 0.65 + bi * 0.42;
            B.vermilion.addBox(cx, curY + sh - 0.15 + bi * 0.24, cz, bsz, 0.20, bsz);
          }
        }
      }

      // Vermilion veranda balcony railing, horizontal nageshi beams & 4-facade temple doors
      B.vermilion.addBox(px, curY + 0.55, pz, sw + 1.15, 0.20, sw + 1.15);
      B.vermilion.addBox(px, curY + sh * 0.72, pz, sw - 0.16, 0.22, sw - 0.16);
      B.vermilion.addBox(px, curY + sh * 0.18, pz, sw - 0.16, 0.22, sw - 0.16);

      const doorW = sw * 0.28;
      const doorH = sh * 0.60;
      for (const sgn of [-1, 1]) {
        B.vermilion.addBox(px + sgn * (hw - 0.16), curY + doorH * 0.5 + 0.35, pz, 0.20, doorH, doorW);
        B.vermilion.addBox(px, curY + doorH * 0.5 + 0.35, pz + sgn * (hw - 0.16), doorW, doorH, 0.20);
      }

      // Authentic Edo radiating wooden rafter tails (taruki) tucked flush under each curved eave
      const ew = sw + ov * 2.0;
      const rLen = ov * 0.88;
      const rMid = hw + rLen * 0.46;
      const rY = curY + sh + 0.34;
      for (let ri = 0; ri < 11; ri++) {
        const off = -hw * 0.94 + (ri / 10) * (hw * 1.88);
        for (const sgn of [-1, 1]) {
          B.darkTimber.addBox(px + off, rY, pz + sgn * rMid, 0.11, 0.12, rLen);
          B.darkTimber.addBox(px + sgn * rMid, rY, pz + off, rLen, 0.12, 0.11);
        }
      }

      // Sweeping upturned dark kawara roof tier
      const upH = 0.82 + 0.08 * si;
      const rTopW = si < 4 ? storyWidths[si + 1] * 0.85 : 1.4;
      const rBaseY = curY + sh + 0.35;
      B.kawara.addCurvedJapaneseRoof({
        center: [px, rBaseY, pz],
        wEave: ew,
        dEave: ew,
        wRidge: rTopW,
        dRidge: rTopW,
        height: rh,
        upturn: upH,
        steps: 7
      });

      // Sculpted diagonal corner hip-ridge beams (kudari-mune) & upturned corner caps
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const pEave = [px + sx * (ew * 0.5), rBaseY + upH + 0.14, pz + sz * (ew * 0.5)];
          const pTop = [px + sx * (rTopW * 0.5), rBaseY + rh + 0.12, pz + sz * (rTopW * 0.5)];
          B.kawara.addTube(pEave, pTop, 0.17, 6);
          B.kawara.addBox(pEave[0], pEave[1] + 0.16, pEave[2], 0.35, 0.40, 0.35);

          // Record anchor for animated hanging brass wind-bell (futaku)
          pagBellAnchors.push({
            x: px + sx * (ew * 0.485),
            y: rBaseY + upH - 0.12,
            z: pz + sz * (ew * 0.485),
            phase: si * 1.3 + sx * 0.7 + sz * 1.1
          });
        }
      }

      curY += sh + rh * 0.82;
    }

    // Ornate 9-Ring Gilded Bronze Sōrin Spire reaching exact 53.3m height!
    const spireBaseY = curY + 0.55;
    const totalTargetY = Y0 + 52.8;
    const spireLen = Math.max(11.5, totalTargetY - spireBaseY);
    B.bronze.addBox(px, spireBaseY + 0.45, pz, 1.8, 0.9, 1.8);
    B.bronze.addCone(px, spireBaseY + spireLen * 0.5, pz, 0.38, 0.08, spireLen, 14);
    for (let ri = 0; ri < 9; ri++) {
      const ry = spireBaseY + 1.8 + ri * (spireLen * 0.068);
      const rr = 0.74 - ri * 0.036;
      B.bronze.addCone(px, ry, pz, rr, rr, 0.22, 16);
    }
    // Flame finial (suien) + sacred jewel (hōju)
    B.bronze.addSphere(px, spireBaseY + spireLen - 0.35, pz, 0.44, 0.54, 0.44, 12, 10);
  }

  // -------------------------------------------------------------------------
  // D. HŌZŌMON VERMILION 2-STORY GATE (22.7m tall, facing -X toward lagoon!)
  //    Positioned at (gx = -22.5, gz = -1.8)
  // -------------------------------------------------------------------------
  const gx = -22.5, gz = -1.8;
  {
    // Granite gate plinth terrace
    B.granite.addBox(gx, Y0 + 0.28, gz, 11.2, 0.56, 22.8, 0, 0.2);
    const gBase = Y0 + 0.56;

    // 12 monumental vermilion pillars (2 rows along X, 6 columns along Z -> wide central lantern bay!)
    const gColXs = [-3.3, 3.3];
    const gColZs = [-8.2, -4.4, -2.0, 2.0, 4.4, 8.2];
    const colH = 7.4;
    for (const cx of gColXs) {
      for (const cz of gColZs) {
        B.granite.addCone(gx + cx, gBase + 0.25, gz + cz, 0.52, 0.42, 0.50, 10);
        B.vermilion.addCone(gx + cx, gBase + 0.50 + colH * 0.5, gz + cz, 0.38, 0.34, colH, 12);
        for (let bi = 0; bi < 3; bi++) {
          const bw = 0.85 + bi * 0.38;
          B.vermilion.addBox(gx + cx, gBase + colH + 0.35 + bi * 0.24, gz + cz, bw, 0.20, bw);
        }
      }
    }

    // Lower side bay vermilion enclosures & lattice grilles flanking the central passage
    for (const sz of [-1, 1]) {
      B.vermilion.addBox(gx, gBase + 1.4, gz + sz * 6.3, 5.8, 2.8, 3.6);
      B.darkTimber.addBox(gx - 3.0, gBase + 4.4, gz + sz * 6.3, 0.16, 3.4, 3.1);
    }

    // Upper 2nd-story vermilion hall & white shikkui plaster frieze
    B.plaster.addBox(gx, gBase + 10.6, gz, 7.0, 4.8, 15.2);
    B.vermilion.addBox(gx, gBase + 10.6, gz, 7.4, 5.2, 15.6);
    B.vermilion.addBox(gx, gBase + 8.15, gz, 8.8, 0.28, 17.6);

    // Dual sweeping curved kawara roofs (lower skirt roof + grand upper irimoya roof!)
    B.kawara.addCurvedJapaneseRoof({
      center: [gx, gBase + 7.5, gz],
      wEave: 12.6,
      dEave: 22.4,
      wRidge: 7.4,
      dRidge: 15.6,
      height: 2.35,
      upturn: 0.92,
      steps: 6,
      ridgeAxis: 'z'
    });
    B.kawara.addCurvedJapaneseRoof({
      center: [gx, gBase + 13.0, gz],
      wEave: 14.5,
      dEave: 24.6,
      wRidge: 1.3,
      dRidge: 12.4,
      height: 7.6,
      upturn: 1.55,
      steps: 8,
      ridgeAxis: 'z'
    });

    // Carved nameplate plaque ("浅草寺") on front upper fascia facing -X
    B.darkTimber.addBox(gx - 3.85, gBase + 8.6, gz, 0.26, 2.3, 1.85);
    B.bronze.addBox(gx - 3.96, gBase + 8.6, gz, 0.12, 1.85, 1.42);

    // Flanking warm amber paper lanterns inside the side bays
    for (const sz of [-5.8, 5.8]) {
      B.warmLantern.addSphere(gx, gBase + 4.8, gz + sz, 0.92, 1.28, 0.92, 12, 10);
      B.darkTimber.addCone(gx, gBase + 6.1, gz + sz, 0.62, 0.62, 0.22, 12);
      B.darkTimber.addCone(gx, gBase + 3.5, gz + sz, 0.62, 0.62, 0.22, 12);
    }
  }

  // -------------------------------------------------------------------------
  // E. BRONZE JŌKŌRŌ INCENSE CAULDRON ON OCTAGONAL GRANITE DAIS
  //    Positioned at forecourt center (jx = -6.2, jz = -1.8)
  // -------------------------------------------------------------------------
  const jx = -6.2, jz = -1.8;
  {
    B.granite.addCone(jx, Y0 + 0.34, jz, 2.85, 2.55, 0.68, 8);
    B.darkBronze.addCone(jx, Y0 + 0.85, jz, 1.15, 1.45, 0.45, 16);
    B.darkBronze.addCone(jx, Y0 + 1.68, jz, 1.42, 1.88, 1.48, 18);
    // Decorative rim & bronze lion-head handles
    B.bronze.addCone(jx, Y0 + 2.42, jz, 1.96, 1.92, 0.16, 18);
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI * 0.5;
      B.bronze.addSphere(jx + 1.82 * Math.cos(a), Y0 + 2.32, jz + 1.82 * Math.sin(a), 0.28, 0.26, 0.28, 8, 6);
    }
  }

  // -------------------------------------------------------------------------
  // F. ISHIDŌRŌ STONE TEMPLE LANTERNS LINING FORECOURT & PAGODA APPROACH
  // -------------------------------------------------------------------------
  function addIshidoro(lx, lz) {
    B.granite.addCone(lx, Y0 + 0.18, lz, 0.48, 0.34, 0.36, 6);
    B.granite.addCone(lx, Y0 + 0.98, lz, 0.18, 0.15, 1.26, 8);
    B.granite.addCone(lx, Y0 + 1.66, lz, 0.42, 0.44, 0.18, 6);
    B.warmLantern.addSphere(lx, Y0 + 1.96, lz, 0.21, 0.24, 0.21, 8, 6);
    B.granite.addCone(lx, Y0 + 2.38, lz, 0.62, 0.14, 0.42, 6);
    B.granite.addSphere(lx, Y0 + 2.66, lz, 0.12, 0.14, 0.12, 6, 5);
  }

  // Forecourt approach pairs (outside Hōzōmon Gate and flanking the Jōkōrō walkway)
  for (const lx of [-31.0, -28.0, -14.5, -10.0, -1.8]) {
    for (const sz of [-6.8, 3.2]) {
      addIshidoro(lx, sz);
    }
  }
  // 8 ceremonial Ishidōrō lanterns ringing the 5-Story Pagoda podium
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    addIshidoro(-4.5 + 10.6 * Math.cos(a), 20.0 + 10.6 * Math.sin(a));
  }

  // Assemble Inner Group
  const innerGroup = new THREE.Group();
  innerGroup.name = 'SensojiTempleInner';

  const batchEntries = [
    ['SensojiVermilion', B.vermilion, mats.vermilion],
    ['SensojiKawaraRoofs', B.kawara, mats.kawara],
    ['SensojiShikkuiPlaster', B.plaster, mats.plaster],
    ['SensojiDarkTimber', B.darkTimber, mats.darkTimber],
    ['SensojiGraniteMasonry', B.granite, mats.granite],
    ['SensojiGildedBronze', B.bronze, mats.bronze],
    ['SensojiDarkBronze', B.darkBronze, mats.darkBronze],
    ['SensojiWarmLanterns', B.warmLantern, mats.warmLantern]
  ];

  for (const [name, batch, mat] of batchEntries) {
    const mesh = new THREE.Mesh(batch.toBufferGeometry(), mat);
    mesh.name = name;
    innerGroup.add(mesh);
  }

  // Dedicated Giant Crimson Chōchin Lantern hanging in Hōzōmon's central bay (with painted kanji texture!)
  const chochinGeo = buildChochinLanternGeometry(1.75, 4.15, 32, 18);
  const chochinMesh = new THREE.Mesh(chochinGeo, mats.chochin);
  chochinMesh.name = 'HozomonGiantChochinLantern';
  chochinMesh.position.set(gx, Y0 + 0.56 + 4.85, gz);
  // Rotate so kanji cartouche at u = 0.25 faces directly along -X toward the waterfront & camera!
  chochinMesh.rotation.y = Math.PI * 0.5;
  innerGroup.add(chochinMesh);

  // Hondo backlit shoji/lattice sanctuary doors facing -X
  const shojiMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.8, 11.4), mats.sanctuaryShoji);
  shojiMesh.name = 'HondoSanctuaryShojiDoors';
  shojiMesh.position.set(16.5 - 14.0 + 0.9, Y0 + 3.0 + 3.4, -3.0);
  innerGroup.add(shojiMesh);

  // 20 Animated Hanging Brass Fūtaku Wind-Bells at the 5-Story Pagoda's upturned eave corners
  const bellGroup = new THREE.Group();
  bellGroup.name = 'PagodaFutakuBells';
  const bellGeo = new THREE.ConeGeometry(0.21, 0.42, 10);
  const tagGeo = new THREE.BoxGeometry(0.16, 0.44, 0.03);
  const bellPivots = [];
  for (const anc of pagBellAnchors) {
    const pivot = new THREE.Group();
    pivot.position.set(anc.x, anc.y, anc.z);
    const cone = new THREE.Mesh(bellGeo, mats.bronze);
    cone.position.y = -0.35;
    const tag = new THREE.Mesh(tagGeo, mats.bronze);
    tag.position.y = -0.78;
    pivot.add(cone, tag);
    pivot.userData.phase = anc.phase;
    bellGroup.add(pivot);
    bellPivots.push(pivot);
  }
  innerGroup.add(bellGroup);

  // Animated Translucent Incense Smoke Wisps rising gently from the Bronze Jōkōrō Cauldron
  const smokeTex = createIncenseSmokeTexture();
  const smokeGroup = new THREE.Group();
  smokeGroup.name = 'JokoroIncenseSmoke';
  const smokeGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const smokePuffs = [];
  for (let i = 0; i < 14; i++) {
    const sMat = new THREE.MeshBasicMaterial({
      map: smokeTex,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const puff = new THREE.Mesh(smokeGeo, sMat);
    puff.layers.set(1); // Layer 1: crisp in main view without slowing half-res planar water reflections
    puff.userData.excludeFromBounds = true;
    puff.userData.noShadowCast = true;
    puff.userData.noShadowReceive = true;
    puff.renderOrder = 5;
    smokeGroup.add(puff);
    smokePuffs.push({
      mesh: puff,
      mat: sMat,
      phase: i / 14,
      driftX: Math.sin(i * 2.3) * 0.65,
      driftZ: Math.cos(i * 1.9) * 0.65,
      speed: 0.14 + (i % 4) * 0.018
    });
  }
  innerGroup.add(smokeGroup);

  // Normalize scale and ground FLUSH at y = 0 -> slot.groundY = 2.4
  // Native pagoda reaches ~53.3m -> scale = 0.525 -> 28.0m height & ~36m x 31m footprint inside 48m x 44m pad!
  const { outerGroup, bounds, scaleApplied, localSize } = normalizeAndPlace(innerGroup, slot, {
    scale: 0.525,
    useTargetScale: false,
    centerXZ: true,
    groundYToZero: true,
    minYOverride: 0.0
  });

  // Subtle grounded contact-AO shadow beneath granite plaza & sanctuary podiums
  const contactAO = createContactShadow(localSize.x * 0.50, localSize.z * 0.50, 0.28);
  outerGroup.add(contactAO);

  // Harmonize all materials with shared HDR PMREM, shadows, and clamped bloom (<= 1.75)
  harmonizeMaterials(outerGroup, sharedContext, {
    maxEmissive: 1.75,
    castShadow: true,
    receiveShadow: true
  });

  function update(t, _dt = 0.016, proximity = 0.0) {
    const ls = getSafeLightingState(sharedContext);
    const tw = THREE.MathUtils.clamp(ls.twilightFactor ?? 0.18, 0, 1);

    // 1. Subtle warm candle/paper lantern flicker (clamped <= 1.75 for crisp bloom)
    const flickA = 0.94 + 0.06 * Math.sin(t * 6.8) * Math.sin(t * 3.1 + 0.8);
    const flickB = 0.93 + 0.07 * Math.sin(t * 5.2 + 1.4);
    const duskGain = THREE.MathUtils.lerp(0.68, 1.15, tw) * (1.0 + 0.15 * proximity);

    mats.chochin.emissiveIntensity = Math.min(1.18 * duskGain * flickA, 1.65);
    mats.warmLantern.emissiveIntensity = Math.min(1.38 * duskGain * flickB, 1.72);
    mats.sanctuaryShoji.emissiveIntensity = Math.min(0.88 * duskGain * flickA, 1.45);

    // 2. Gentle wind sway on the 20 hanging brass fūtaku wind-bells
    const windAmp = 0.055 + 0.045 * proximity;
    for (let i = 0; i < bellPivots.length; i++) {
      const p = bellPivots[i];
      const ph = p.userData.phase;
      p.rotation.z = Math.sin(t * 1.85 + ph) * windAmp;
      p.rotation.x = Math.cos(t * 1.45 + ph * 1.3) * windAmp * 0.7;
    }

    // 3. Curling translucent incense smoke wisps rising gently from the Bronze Jōkōrō cauldron
    const camPos = sharedContext?.camera?.position || null;
    for (let i = 0; i < smokePuffs.length; i++) {
      const sp = smokePuffs[i];
      const u = (t * sp.speed + sp.phase) % 1.0;
      const riseY = Y0 + 2.55 + u * 6.8;
      const curlX = jx + sp.driftX * u * 1.8 + Math.sin(t * 0.9 + sp.phase * 6.28) * 0.42 * u;
      const curlZ = jz + sp.driftZ * u * 1.8 + Math.cos(t * 0.75 + sp.phase * 6.28) * 0.42 * u;
      sp.mesh.position.set(curlX, riseY, curlZ);
      const scale = 1.05 + u * 3.4;
      sp.mesh.scale.set(scale, scale * 1.18, 1);
      const fade = Math.sin(u * Math.PI);
      sp.mat.opacity = fade * fade * (0.20 + 0.12 * proximity);
      if (camPos) {
        sp.mesh.lookAt(camPos);
      } else {
        sp.mesh.rotation.y = t * 0.15 + sp.phase * 6.28;
      }
    }
  }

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
