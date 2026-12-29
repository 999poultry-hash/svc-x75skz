import * as THREE from './vendor/three.module.min.js?v=2.2';

const KF_VERSION = '2.2';
try { document.documentElement.dataset.kfver = KF_VERSION; } catch (_) { }

/* =====================================================================
   제주 하늘 비행 · JEJU SKY FLIGHT 3D
   Pure procedural Three.js WebGL world — no map tiles, no external assets
   ===================================================================== */

/* ---------------- utils / noise ---------------- */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(e0, e1, x) { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rng = mulberry32(20261229);
function hash2(ix, iz) { let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) | 0; n = Math.imul(n ^ n >>> 13, 1274126177); n ^= n >>> 16; return (n >>> 0) / 4294967296; }
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}
function fbm(x, z, oct = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f + i * 17.3, z * f - i * 9.7); n += a; f *= 2.03; a *= 0.5; }
  return s / n;
}

/* ---------------- world constants (Jeju island, 1 unit ≈ 1 m) ---------------- */
const CX = -200, A = 8200, B = 3650;            // island ellipse
const HX = -900, HZ = 120, LAKE_Y = 755;         // Halla / Baengnokdam
const SX = 7150, SZ = -1150;                     // Seongsan Ilchulbong
const BX = -4000, BZ = 2350;                     // Sanbangsan
const UX = 8850, UZ = -1900;                     // Udo
const AX = -600, AZ = -3210;                     // Jeju Intl. Airport (runway center)
const GROUND_Y = 16;

const OREUMS = [
  { x: -6900, z: -1300, r: 500, h: 172, crater: true },   // 새별오름
  { x: -6300, z: -700, r: 330, h: 110, crater: false },
  { x: 5350, z: 1050, r: 580, h: 205, crater: true },     // 다랑쉬오름
  { x: 6100, z: 350, r: 520, h: 172, crater: false },     // 용눈이오름
  { x: 4650, z: 1500, r: 380, h: 120, crater: true },
  { x: -4600, z: 950, r: 430, h: 148, crater: true },     // 금오름
  { x: -3400, z: 1350, r: 300, h: 95, crater: false },
  { x: 2350, z: -1250, r: 520, h: 168, crater: true },    // 거문오름
  { x: 4500, z: -650, r: 370, h: 108, crater: true },     // 산굼부리
  { x: -1200, z: 1450, r: 310, h: 112, crater: true },    // 아부오름
  { x: 300, z: 1750, r: 260, h: 88, crater: false },
  { x: -2300, z: 2920, r: 280, h: 86, crater: true },     // 송악산(unused if sea)
  { x: 3500, z: -350, r: 330, h: 104, crater: false },
  { x: -5400, z: 1900, r: 340, h: 121, crater: true },
  { x: 6900, z: 500, r: 360, h: 132, crater: true },      // 성산 서쪽 구좌 오름
  { x: -7600, z: 300, r: 300, h: 92, crater: false },
  { x: 1900, z: -2050, r: 290, h: 90, crater: true },     // 조천/북촌
  { x: -5200, z: -1900, r: 320, h: 100, crater: false },
];

const CANOLA = [
  { x: -6300, z: 1900, rx: 950, rz: 600 },   // 가시리
  { x: -2700, z: 2500, rx: 850, rz: 520 },   // 녹산로
  { x: 5600, z: -1550, rx: 950, rz: 540 },   // 구좌
  { x: 6300, z: -550, rx: 680, rz: 420 },    // 성산
  { x: -6600, z: 2750, rx: 700, rz: 450 },   // 대정
  { x: -3300, z: -2150, rx: 680, rz: 380 },  // 애월
  { x: -1100, z: -2500, rx: 600, rz: 320 },
];

const TURBINES = [
  [4300, -2250], [4650, -2450], [4950, -2550], [5300, -2380], [5650, -2200], [3950, -2650],
  [3450, -2850], [6000, -1850], [6300, -1550], [5050, -2750], [-6900, -1250], [-7350, -750],
];

/* ---------------- terrain height field ---------------- */
function coastR(x, z) {
  const dx = (x - CX) / A, dz = z / B;
  const r = Math.hypot(dx, dz), th = Math.atan2(dz, dx);
  let p = 1 + 0.070 * Math.sin(3 * th + 0.8) + 0.045 * Math.sin(5 * th + 2.1) + 0.030 * Math.sin(9 * th + 0.3)
    + 0.022 * Math.sin(14 * th + 1.7) + 0.016 * Math.sin(23 * th + 4.0);
  p += 0.030 * (vnoise(x * 0.0016 + 40, z * 0.0016 + 70) - 0.5);
  return r / p;
}
function terrainH(x, z) {
  const d = 1 - coastR(x, z);
  const land = smoothstep(-0.012, 0.045, d);
  const plain = 10 + 40 * smoothstep(0.02, 0.34, d) + (fbm(x * 0.0011 + 7, z * 0.0011 + 3, 4) - 0.5) * 46 * smoothstep(0.01, 0.22, d);
  const sea = 7 + 98 * smoothstep(0.0, -0.22, d);
  let h = plain * land - sea * (1 - land);

  // Halla mountain + Baengnokdam caldera
  const dh = Math.hypot(x - HX, z - HZ);
  if (dh < 2300) {
    const slope = 880 * Math.pow(Math.max(0, 1 - dh / 2300), 1.7);
    const bowl = 220 * (1 - smoothstep(90, 260, dh));
    const rim = 80 * Math.exp(-Math.pow((dh - 275) / 95, 2));
    const rough = (fbm(x * 0.006 + 2, z * 0.006 + 8, 3) - 0.5) * 26 * smoothstep(120, 500, dh);
    h += (slope - bowl + rim) * land + rough * land;
  }
  // oreums (parasitic cones)
  for (let i = 0; i < OREUMS.length; i++) {
    const o = OREUMS[i]; const dd = Math.hypot(x - o.x, z - o.z);
    if (dd < o.r) {
      const t = 1 - dd / o.r;
      let hh = o.h * Math.pow(t, 1.55);
      if (o.crater) hh -= o.h * 0.36 * (1 - smoothstep(0, o.r * 0.34, dd));
      h += hh * land;
    }
  }
  // Sanbangsan (steep lava dome)
  const db = Math.hypot(x - BX, z - BZ);
  if (db < 480) { const t = Math.max(0, 1 - db / 480); h += 238 * Math.pow(t, 0.5) * land; }
  // Seongsan Ilchulbong (steep tuff cone with green crater bowl)
  const dS = Math.hypot(x - SX, z - SZ);
  if (dS < 700) {
    const outer = 252 * (1 - smoothstep(140, 440, dS));
    const bowl = 188 * (1 - smoothstep(0, 128, dS));
    const baseLift = 9 * (1 - smoothstep(400, 660, dS));
    if (h < 0) h = Math.max(h, baseLift - 26 * smoothstep(430, 700, dS));
    const mask = smoothstep(70, 210, dS) * (1 - smoothstep(280, 455, dS));
    const jag = ((fbm(x * 0.016 + 1, z * 0.016 + 5, 3) - 0.5) * 46 + (fbm(x * 0.05 + 2, z * 0.05 + 8, 2) - 0.5) * 16) * mask;
    h += outer - bowl + jag;
  }
  // Udo island
  const du = Math.hypot((x - UX) / 610, (z - UZ) / 470);
  if (du < 1.4) {
    const landu = 1 - smoothstep(0.84, 1.0, du + 0.05 * (vnoise(x * 0.008 + 3, z * 0.008 + 9) - 0.5));
    const inner = 10 + 34 * smoothstep(0.05, 0.5, 1 - du) + 100 * Math.exp(-Math.pow(du / 0.36, 2));
    const hU = landu * inner - (1 - landu) * (14 + 70 * smoothstep(0.84, 1.35, du));
    if (hU > 0) h = Math.max(h, 0) + hU; else h = Math.max(h, hU);
  }
  // airport plateau
  const q = Math.max(Math.abs(x - AX) - 900, Math.abs(z - AZ) - 300, 0);
  const ap = 1 - smoothstep(40, 460, q);
  if (ap > 0) h = lerp(h, GROUND_Y, ap);
  return h;
}
function airportMask(x, z) {
  const q = Math.max(Math.abs(x - AX) - 900, Math.abs(z - AZ) - 300, 0);
  return 1 - smoothstep(60, 420, q);
}

/* ---------------- renderer / scene / camera ---------------- */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 900 ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xbfdcf5, 0.000046);
const camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.35, 140000);
scene.add(camera);

/* ---------------- terrain mesh ---------------- */
const TW = 20000, TD = 14000, SEGX = 480, SEGZ = 336;
const tGeo = new THREE.PlaneGeometry(TW, TD, SEGX, SEGZ);
tGeo.rotateX(-Math.PI / 2);
{
  const pos = tGeo.attributes.position;
  const N = pos.count, cols = SEGX + 1;
  const heights = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainH(x, z);
    heights[i] = h; pos.setY(i, h);
  }
  const colors = new Float32Array(N * 3);
  const col = new THREE.Color();
  const cellX = TW / SEGX, cellZ = TD / SEGZ;
  for (let i = 0; i < N; i++) {
    const c = i % cols, r = (i - c) / cols;
    const x = pos.getX(i), z = pos.getZ(i), h = heights[i];
    const hl = heights[i - (c > 0 ? 1 : 0)], hr = heights[i + (c < cols - 1 ? 1 : 0)];
    const hu = heights[i - (r > 0 ? cols : 0)], hd = heights[i + (r < SEGZ ? cols : 0)];
    const slope = Math.hypot((hr - hl) / (2 * cellX), (hd - hu) / (2 * cellZ));
    terrainColor(x, z, h, slope, col);
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tGeo.computeVertexNormals();
}
function terrainColor(x, z, h, slope, col) {
  const n1 = fbm(x * 0.0035 + 11, z * 0.0035 + 5, 3);
  const n2 = fbm(x * 0.018 + 3, z * 0.018 + 9, 2);
  const n3 = fbm(x * 0.0009 + 21, z * 0.0009 + 13, 3);
  let r, g, b;
  if (h < 1.6) {
    const dp = clamp(-h / 85, 0, 1);
    r = lerp(0.80, 0.10, dp); g = lerp(0.77, 0.27, dp); b = lerp(0.57, 0.40, dp);
  } else {
    const lowR = 0.31 + 0.10 * n1, lowG = 0.53 + 0.07 * n1, lowB = 0.20 + 0.04 * n1;
    const midR = 0.15 + 0.05 * n1, midG = 0.36 + 0.06 * n1, midB = 0.17 + 0.03 * n1;
    const hiR = 0.43 + 0.08 * n2, hiG = 0.46 + 0.07 * n2, hiB = 0.26 + 0.05 * n2;
    const t1 = smoothstep(80, 300, h + (n1 - 0.5) * 130);
    const t2 = smoothstep(520, 760, h + (n2 - 0.5) * 100);
    r = lerp(lerp(lowR, midR, t1), hiR, t2);
    g = lerp(lerp(lowG, midG, t1), hiG, t2);
    b = lerp(lerp(lowB, midB, t1), hiB, t2);
    // farmland patchwork on the coastal plain
    if (h < 150) {
      const dc = 1 - coastR(x, z);
      const u = (x * 0.7071 + z * 0.7071) / 250, v = (-x * 0.7071 + z * 0.7071) / 165;
      const ci = Math.floor(u), cj = Math.floor(v);
      const fh = hash2(ci * 7 + 91, cj * 13 + 57);
      const fh2 = hash2(ci * 3 + 11, cj * 5 + 29);
      const fr = [0.42, 0.52, 0.30, 0.60, 0.27][Math.floor(fh * 5)], fg = [0.57, 0.50, 0.44, 0.55, 0.45][Math.floor(fh * 5)], fb = [0.23, 0.25, 0.16, 0.33, 0.19][Math.floor(fh * 5)];
      const patch = 0.58 * smoothstep(0.05, 0.15, dc) * (1 - smoothstep(70, 150, h)) * (0.55 + 0.45 * fh2);
      r = lerp(r, fr * (0.9 + 0.2 * n2), patch); g = lerp(g, fg * (0.9 + 0.2 * n2), patch); b = lerp(b, fb * (0.9 + 0.2 * n2), patch);
      // dark stone walls / field ridges along the parcel edges
      const fu = u - ci, fv = v - cj;
      const edge = Math.min(fu, 1 - fu, fv, 1 - fv);
      const wallT = (1 - smoothstep(0.0, 0.05, edge)) * smoothstep(0.05, 0.15, dc) * (1 - smoothstep(70, 150, h)) * 0.5;
      r = lerp(r, 0.17, wallT); g = lerp(g, 0.20, wallT); b = lerp(b, 0.13, wallT);
    }
    // gotjawal (dark forest patches)
    if (h > 40 && h < 430) {
      const gw = smoothstep(0.54, 0.68, n3) * 0.55;
      r = lerp(r, 0.09, gw); g = lerp(g, 0.27, gw); b = lerp(b, 0.13, gw);
    }
    // summit basalt of Halla
    const ts = smoothstep(690, 800, h);
    r = lerp(r, 0.29, ts); g = lerp(g, 0.27, ts); b = lerp(b, 0.26, ts);
    // rock on steep slopes
    const tr = smoothstep(0.55, 1.05, slope + (n2 - 0.5) * 0.22);
    let rkR = 0.45, rkG = 0.41, rkB = 0.37;
    const dS = Math.hypot(x - SX, z - SZ);
    if (dS < 540) { rkR = 0.70; rkG = 0.58; rkB = 0.43; }
    const dB = Math.hypot(x - BX, z - BZ);
    if (dB < 540) { rkR = 0.62; rkG = 0.54; rkB = 0.44; }
    r = lerp(r, rkR, tr); g = lerp(g, rkG, tr); b = lerp(b, rkB, tr);
    // Seongsan green crater bowl
    if (dS < 150) {
      const tc = 1 - smoothstep(70, 150, dS);
      r = lerp(r, 0.36, tc); g = lerp(g, 0.66, tc); b = lerp(b, 0.26, tc);
    }
    // white sand beaches along the coast
    const sandT = (1 - smoothstep(5, 15, h)) * (0.55 + 0.45 * smoothstep(0.35, 0.65, n2));
    r = lerp(r, 0.93, sandT); g = lerp(g, 0.88, sandT); b = lerp(b, 0.73, sandT);
    // yellow canola fields
    let can = 0;
    for (let i = 0; i < CANOLA.length; i++) {
      const f = CANOLA[i];
      const dd = Math.pow((x - f.x) / f.rx, 2) + Math.pow((z - f.z) / f.rz, 2);
      can = Math.max(can, 1 - smoothstep(0.5, 1.0, dd));
    }
    can *= smoothstep(0.44, 0.68, n2 * 0.55 + n1 * 0.45 + 0.12) * (1 - smoothstep(120, 240, h)) * (1 - airportMask(x, z));
    r = lerp(r, 0.98, can * 0.92); g = lerp(g, 0.83, can * 0.92); b = lerp(b, 0.13, can * 0.92);
    // airport grounds: mown grass
    const ap = airportMask(x, z);
    if (ap > 0) { r = lerp(r, 0.44, ap * 0.65); g = lerp(g, 0.58, ap * 0.65); b = lerp(b, 0.30, ap * 0.65); }
  }
  col.setRGB(r, g, b, THREE.SRGBColorSpace);
}

/* periodic tiling noise + procedural ground detail textures (map / bump / roughness) */
function periodicFbm(u, v, freq, oct, seed) {
  let s = 0, a = 0.5, f = freq, n = 0;
  for (let o = 0; o < oct; o++) {
    const fx = u * f, fy = v * f;
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const H = (i, j) => hash2((((i % f) + f) % f) + o * 17 + seed, (((j % f) + f) % f) + o * 31 + seed);
    const a0 = H(ix, iy), b0 = H(ix + 1, iy), c0 = H(ix, iy + 1), d0 = H(ix + 1, iy + 1);
    s += a * (a0 + (b0 - a0) * sx + (c0 - a0) * sy + (a0 - b0 - c0 + d0) * sx * sy);
    n += a; f *= 2; a *= 0.5;
  }
  return s / n;
}
function makeTerrainTexSet(size) {
  const cCol = document.createElement('canvas'); cCol.width = cCol.height = size;
  const cBmp = document.createElement('canvas'); cBmp.width = cBmp.height = size;
  const cRgh = document.createElement('canvas'); cRgh.width = cRgh.height = size;
  const gCol = cCol.getContext('2d'), gBmp = cBmp.getContext('2d'), gRgh = cRgh.getContext('2d');
  const iCol = gCol.createImageData(size, size), iBmp = gBmp.createImageData(size, size), iRgh = gRgh.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const n1 = periodicFbm(u, v, 4, 4, 3);           // broad mottling
      const n2 = periodicFbm(u, v, 16, 3, 11);         // medium clumps / grass tufts
      const n3 = periodicFbm(u, v, 48, 2, 29);         // fine grain
      const gr = hash2(x * 7 + 1, y * 13 + 5);         // speckle
      // colour: neutral multiplier (keeps vertex-colour biomes, adds surface life)
      let val = 0.80 + n1 * 0.26 + (n2 - 0.5) * 0.22 + (n3 - 0.5) * 0.16 + (gr - 0.5) * 0.06;
      val = Math.max(0.52, Math.min(1.08, val));
      const k = (y * size + x) * 4;
      iCol.data[k] = Math.round(val * 255); iCol.data[k + 1] = Math.round(val * 250); iCol.data[k + 2] = Math.round(val * 238); iCol.data[k + 3] = 255;
      // height for bump: clumps + grain
      const hgt = n1 * 0.30 + n2 * 0.48 + n3 * 0.22;
      const hb = Math.round(hgt * 255);
      iBmp.data[k] = hb; iBmp.data[k + 1] = hb; iBmp.data[k + 2] = hb; iBmp.data[k + 3] = 255;
      // roughness: mostly matte, a few smoother patches
      const rg = Math.round((0.80 + n2 * 0.28) * 255);
      iRgh.data[k] = rg; iRgh.data[k + 1] = rg; iRgh.data[k + 2] = rg; iRgh.data[k + 3] = 255;
    }
  }
  gCol.putImageData(iCol, 0, 0); gBmp.putImageData(iBmp, 0, 0); gRgh.putImageData(iRgh, 0, 0);
  const mk = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: mk(cCol, true), bump: mk(cBmp, false), rough: mk(cRgh, false) };
}
const terrTex = makeTerrainTexSet(512);
// world-space tiling UVs (tile = 220 m) so the detail follows the terrain everywhere
{
  const pos = tGeo.attributes.position, uv = new Float32Array(pos.count * 2), TILE = 220;
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / TILE; uv[i * 2 + 1] = pos.getZ(i) / TILE; }
  tGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
const terrainMat = new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 1.0, metalness: 0.0,
  map: terrTex.map, bumpMap: terrTex.bump, bumpScale: 1.4, roughnessMap: terrTex.rough,
});
const terrain = new THREE.Mesh(tGeo, terrainMat);
scene.add(terrain);

/* coastal ring road (thin asphalt ribbon hugging the shoreline) */
{
  const N = 420, pts = [];
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    let lo = 0.55, hi = 1.02;
    for (let it = 0; it < 16; it++) {
      const mid = (lo + hi) / 2;
      const x = CX + Math.cos(th) * A * mid, z = Math.sin(th) * B * mid;
      if (coastR(x, z) < 0.945) lo = mid; else hi = mid;
    }
    const k = (lo + hi) / 2;
    pts.push([CX + Math.cos(th) * A * k, Math.sin(th) * B * k]);
  }
  const pos = [], idx = [], halfW = 7.5, ok = [];
  for (let i = 0; i < N; i++) {
    const p = pts[i], pn = pts[(i + 1) % N], pp = pts[(i - 1 + N) % N];
    let tx = pn[0] - pp[0], tz = pn[1] - pp[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    const hc = terrainH(p[0], p[1]);
    ok.push(hc > 2.5 && hc < 42 && airportMask(p[0], p[1]) < 0.3 && Math.hypot(p[0] - SX, p[1] - SZ) > 540 && Math.hypot(p[0] - BX, p[1] - BZ) > 540);
    for (const s of [-1, 1]) {
      const x = p[0] + nx * halfW * s, z = p[1] + nz * halfW * s;
      const h = Math.max(terrainH(x, z), 3) + 1.7;
      pos.push(x, h, z);
    }
    const a = i * 2, b = ((i + 1) % N) * 2;
    if (ok[i] && ok[(i + 1) % N]) idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  rg.setIndex(idx); rg.computeVertexNormals();
  const road = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0x434952, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  scene.add(road);
}

/* ---------------- water (custom shader: depth gradient + waves + glints + foam) ---------------- */
const HW = 512, HD = 360;
const hData = new Uint8Array(HW * HD * 4);
for (let j = 0; j < HD; j++) {
  const z = -7000 + ((j + 0.5) / HD) * 14000;
  for (let i = 0; i < HW; i++) {
    const x = -10000 + ((i + 0.5) / HW) * 20000;
    const h = terrainH(x, z);
    const e = Math.round(clamp(-h / 120, 0, 1) * 255);
    const k = (j * HW + i) * 4;
    hData[k] = e; hData[k + 1] = 0; hData[k + 2] = 0; hData[k + 3] = 255;
  }
}
const hTex = new THREE.DataTexture(hData, HW, HD, THREE.RGBAFormat, THREE.UnsignedByteType);
hTex.minFilter = THREE.LinearFilter; hTex.magFilter = THREE.LinearFilter;
hTex.wrapS = THREE.ClampToEdgeWrapping; hTex.wrapT = THREE.ClampToEdgeWrapping;
hTex.needsUpdate = true;

const waterUniforms = {
  uTime: { value: 0 },
  uHeight: { value: hTex },
  uMin: { value: new THREE.Vector2(-10000, -7000) },
  uSize: { value: new THREE.Vector2(20000, 14000) },
  uDeep: { value: new THREE.Color() },
  uMid: { value: new THREE.Color() },
  uShallow: { value: new THREE.Color() },
  uFoam: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
  uSunColor: { value: new THREE.Color() },
  uSkyHorizon: { value: new THREE.Color() },
  uSkyZenith: { value: new THREE.Color() },
};
const waterMat = new THREE.ShaderMaterial({
  uniforms: waterUniforms,
  vertexShader: /* glsl */`
    varying vec3 vWorld;
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: /* glsl */`
    uniform float uTime;
    uniform sampler2D uHeight;
    uniform vec2 uMin, uSize;
    uniform vec3 uDeep, uMid, uShallow, uFoam, uSunDir, uSunColor, uSkyHorizon, uSkyZenith;
    varying vec3 vWorld;
    float terrainDepth(vec2 xz){
      vec2 uv = (xz - uMin) / uSize;
      if(uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 120.0;
      return texture2D(uHeight, uv).r * 120.0;
    }
    // long gentle swell — stays crisp at every distance (wavelength 500–1500 m)
    float swellH(vec2 p, float t){
      return sin(p.x*0.0041 + p.y*0.0026 + t*0.42)*1.00
           + sin(p.y*0.0063 - p.x*0.0022 - t*0.31 + 1.7)*0.80
           + sin((p.x + p.y)*0.0104 + t*0.58 + 0.6)*0.42;
    }
    // mid chop — faded out smoothly by distance before it can alias
    float waveH(vec2 p, float t){
      return sin(p.x*0.026 + p.y*0.015 + t*1.05)*0.60
           + sin(p.y*0.034 - p.x*0.012 - t*0.90 + 1.3)*0.55
           + sin((p.x + p.y)*0.052 + t*1.60)*0.28;
    }
    // fine ripples — near the camera only
    float ripH(vec2 p, float t){
      return sin(p.x*0.105 + t*2.0)*0.5 + sin(p.y*0.125 - t*1.7 + 1.0)*0.5
           + sin((p.x - p.y)*0.175 + t*2.5)*0.3;
    }
    void main(){
      float depth = max(terrainDepth(vWorld.xz), 0.0);
      float dist = length(cameraPosition - vWorld);
      float depthCue = smoothstep(0.0, 22.0, depth);
      // hard distance cutoffs (no residual high-frequency normal = no moire stripes)
      float fadeMid = 1.0 - smoothstep(420.0, 2300.0, dist);
      float fadeRip = 1.0 - smoothstep(90.0, 470.0, dist);
      float fadeSwell = 1.0 - 0.90 * smoothstep(1200.0, 6000.0, dist);
      // swell normal (large FD step)
      float s0 = swellH(vWorld.xz, uTime);
      float sx = swellH(vWorld.xz + vec2(70.0, 0.0), uTime);
      float sz = swellH(vWorld.xz + vec2(0.0, 70.0), uTime);
      // mid chop normal
      float w0 = waveH(vWorld.xz, uTime);
      float wx = waveH(vWorld.xz + vec2(22.0, 0.0), uTime);
      float wz = waveH(vWorld.xz + vec2(0.0, 22.0), uTime);
      // ripple normal
      float r0 = ripH(vWorld.xz, uTime);
      float rx = ripH(vWorld.xz + vec2(4.5, 0.0), uTime);
      float rz = ripH(vWorld.xz + vec2(0.0, 4.5), uTime);

      float ampS = 1.15 * fadeSwell * (0.55 + 0.45 * depthCue);
      float ampM = 0.85 * fadeMid * (0.35 + 0.65 * depthCue);
      float ampR = 0.42 * fadeRip * (0.45 + 0.55 * depthCue);
      vec3 N = normalize(vec3(
        -((sx - s0) * ampS + (wx - w0) * ampM + (rx - r0) * ampR),
        1.0,
        -((sz - s0) * ampS + (wz - w0) * ampM + (rz - r0) * ampR)));

      vec3 V = normalize(cameraPosition - vWorld);
      vec3 col = uShallow;
      col = mix(col, uMid, smoothstep(1.5, 24.0, depth));
      col = mix(col, uDeep, smoothstep(26.0, 100.0, depth));
      col *= 0.965 + 0.05 * s0 * fadeSwell * (0.35 + 0.65 * depthCue) + 0.035 * w0 * fadeMid;

      float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
      vec3 sky = mix(uSkyHorizon, uSkyZenith, 0.42);
      col = mix(col, sky, clamp(0.08 + fres * 0.36, 0.0, 0.52));

      vec3 L = normalize(uSunDir);
      vec3 Hv = normalize(L + V);
      float dn = max(dot(N, Hv), 0.0);
      // broad soft sun sheen + restrained near-field sparkle
      float spec = pow(dn, 6.0) * 0.10 + pow(dn, 26.0) * (0.14 + 0.30 * fadeMid);
      vec3 Nr = normalize(vec3(-(rx - r0) * 0.60 * fadeRip, 1.0, -(rz - r0) * 0.60 * fadeRip));
      float dr = max(dot(Nr, Hv), 0.0);
      spec += pow(dr, 150.0) * 0.7 * fadeRip;
      col += uSunColor * spec;

      // shoreline foam bands
      float fn = sin(depth * 0.9 - uTime * 2.0 + swellH(vWorld.xz * 0.7, uTime * 0.5) * 2.4);
      float foam = smoothstep(14.0, 1.0, depth) * smoothstep(0.15, 0.8, 0.5 + 0.5 * fn);
      foam += smoothstep(2.6, 0.0, depth) * 0.85;
      col = mix(col, uFoam, clamp(foam, 0.0, 1.0) * 0.85);

      // tiny screen dither so large smooth gradients don't band
      float dith = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += dith * (1.6 / 255.0);

      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const waterGeo = new THREE.PlaneGeometry(140000, 140000, 140, 140);
waterGeo.rotateX(-Math.PI / 2);
const water = new THREE.Mesh(waterGeo, waterMat);
water.renderOrder = 1;
scene.add(water);

/* ---------------- sky dome ---------------- */
const skyUniforms = {
  uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
  uSunColor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: /* glsl */`
    varying vec3 vDir;
    void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    varying vec3 vDir;
    uniform vec3 uZenith, uHorizon, uSunColor, uSunDir;
    void main(){
      vec3 d = normalize(vDir);
      float y = max(d.y, 0.0);
      float t = pow(1.0 - y, 3.0);
      vec3 col = mix(uZenith, uHorizon, t);
      float sd = max(dot(d, normalize(uSunDir)), 0.0);
      col += uSunColor * (pow(sd, 1200.0) * 8.0 + pow(sd, 48.0) * 0.55 + pow(sd, 7.0) * 0.20);
      col = mix(col, uHorizon * 0.92, smoothstep(0.0, -0.10, d.y));
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(52000, 40, 20), skyMat);
sky.renderOrder = -10; sky.frustumCulled = false;
scene.add(sky);

/* sun disc sprite */
function radialTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner); gr.addColorStop(0.35, outer); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const sunMat = new THREE.SpriteMaterial({ map: radialTex('rgba(255,255,255,1)', 'rgba(255,240,200,0.55)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, fog: false });
const sunSprite = new THREE.Sprite(sunMat);
sunSprite.scale.set(7000, 7000, 1); sunSprite.renderOrder = -9;
scene.add(sunSprite);

/* ---------------- lights ---------------- */
const sunLight = new THREE.DirectionalLight(0xffffff, 3.0);
scene.add(sunLight); scene.add(sunLight.target);
const hemiLight = new THREE.HemisphereLight(0xbfe0ff, 0x5c6a48, 1.0);
scene.add(hemiLight);
const ambLight = new THREE.AmbientLight(0xffffff, 0.18);
scene.add(ambLight);

/* ---------------- time-of-day presets ---------------- */
const TIMES = {
  day: {
    label: '맑은 낮',
    zenith: [0.08, 0.36, 0.90], horizon: [0.72, 0.90, 1.0],
    fog: [0.72, 0.88, 1.0], fogD: 0.000030,
    sunDir: [0.42, 0.80, 0.42], sunColor: [1.0, 0.97, 0.88], sunInt: 3.7,
    hemiSky: [0.72, 0.87, 1.0], hemiGround: [0.40, 0.46, 0.32], hemiInt: 1.35,
    wShallow: [0.05, 1.0, 0.88], wMid: [0.03, 0.62, 0.84], wDeep: [0.02, 0.22, 0.56], foam: [1.0, 1.0, 1.0],
    cloud: [1.0, 1.0, 1.0], cloudEm: [0.86, 0.92, 1.0], exposure: 1.10, sunScale: 1.0, amb: 0.20,
  },
  sunset: {
    label: '황금 노을',
    zenith: [0.07, 0.10, 0.32], horizon: [1.0, 0.52, 0.18],
    fog: [0.92, 0.55, 0.30], fogD: 0.000066,
    sunDir: [-0.86, 0.115, 0.30], sunColor: [1.0, 0.52, 0.20], sunInt: 3.4,
    hemiSky: [0.72, 0.44, 0.52], hemiGround: [0.36, 0.24, 0.20], hemiInt: 1.35,
    wShallow: [0.12, 0.50, 0.52], wMid: [0.07, 0.24, 0.42], wDeep: [0.02, 0.06, 0.22], foam: [1.0, 0.84, 0.70],
    cloud: [1.0, 0.66, 0.46], cloudEm: [0.80, 0.48, 0.40], exposure: 1.02, sunScale: 1.55, amb: 0.24,
  },
  sunrise: {
    label: '성산 일출',
    zenith: [0.10, 0.18, 0.52], horizon: [1.0, 0.70, 0.46],
    fog: [0.96, 0.74, 0.60], fogD: 0.000058,
    sunDir: [0.88, 0.10, -0.20], sunColor: [1.0, 0.66, 0.38], sunInt: 3.2,
    hemiSky: [0.70, 0.62, 0.86], hemiGround: [0.34, 0.28, 0.26], hemiInt: 1.15,
    wShallow: [0.10, 0.66, 0.68], wMid: [0.04, 0.32, 0.52], wDeep: [0.02, 0.09, 0.28], foam: [1.0, 0.92, 0.84],
    cloud: [1.0, 0.80, 0.66], cloudEm: [0.80, 0.62, 0.66], exposure: 1.02, sunScale: 1.45, amb: 0.20,
  },
};
const curTime = { key: 'day', col: {}, num: {}, vec: {} };
const TIME_COLORS = ['zenith', 'horizon', 'fog', 'sunColor', 'hemiSky', 'hemiGround', 'wShallow', 'wMid', 'wDeep', 'foam', 'cloud', 'cloudEm'];
const TIME_NUMS = ['fogD', 'sunInt', 'hemiInt', 'exposure', 'sunScale', 'amb'];
for (const k of TIME_COLORS) curTime.col[k] = new THREE.Color();
curTime.sunDir = new THREE.Vector3();
function snapTime(key) {
  const t = TIMES[key];
  for (const k of TIME_COLORS) curTime.col[k].setRGB(t[k][0], t[k][1], t[k][2], THREE.SRGBColorSpace);
  for (const k of TIME_NUMS) curTime.num[k] = t[k];
  curTime.sunDir.set(t.sunDir[0], t.sunDir[1], t.sunDir[2]).normalize();
  curTime.key = key;
  applyTime();
  document.querySelectorAll('#time-seg button').forEach(b => b.classList.toggle('on', b.dataset.time === key));
}
function updateTime(dt) {
  const t = TIMES[curTime.key];
  const f = 1 - Math.exp(-dt * 1.8);
  const tc = new THREE.Color();
  for (const k of TIME_COLORS) { tc.setRGB(t[k][0], t[k][1], t[k][2], THREE.SRGBColorSpace); curTime.col[k].lerp(tc, f); }
  for (const k of TIME_NUMS) curTime.num[k] = lerp(curTime.num[k], t[k], f);
  curTime.sunDir.lerp(new THREE.Vector3(t.sunDir[0], t.sunDir[1], t.sunDir[2]).normalize(), f).normalize();
  applyTime();
}
function applyTime() {
  const C = curTime.col, N = curTime.num, sd = curTime.sunDir;
  skyUniforms.uZenith.value.copy(C.zenith);
  skyUniforms.uHorizon.value.copy(C.horizon);
  skyUniforms.uSunColor.value.copy(C.sunColor);
  skyUniforms.uSunDir.value.copy(sd);
  waterUniforms.uDeep.value.copy(C.wDeep);
  waterUniforms.uMid.value.copy(C.wMid);
  waterUniforms.uShallow.value.copy(C.wShallow);
  waterUniforms.uFoam.value.copy(C.foam);
  waterUniforms.uSunDir.value.copy(sd);
  waterUniforms.uSunColor.value.copy(C.sunColor);
  waterUniforms.uSkyHorizon.value.copy(C.horizon);
  waterUniforms.uSkyZenith.value.copy(C.zenith);
  scene.fog.color.copy(C.fog);
  scene.fog.density = N.fogD;
  sunLight.color.copy(C.sunColor);
  sunLight.intensity = N.sunInt;
  sunLight.position.copy(sd).multiplyScalar(8000);
  hemiLight.color.copy(C.hemiSky);
  hemiLight.groundColor.copy(C.hemiGround);
  hemiLight.intensity = N.hemiInt;
  ambLight.intensity = N.amb;
  renderer.toneMappingExposure = N.exposure;
  sunMat.color.copy(C.sunColor);
  sunSprite.scale.setScalar(5200 * N.sunScale);
  cloudUniforms.uCloud.value.copy(C.cloud);
  cloudUniforms.uCloudEm.value.copy(C.cloudEm);
  cloudUniforms.uFogColor.value.copy(C.fog);
  cloudUniforms.uFogDensity.value = N.fogD;
}

/* ---------------- clouds (soft radial-alpha cumulus billboards, 560–950 m) ---------------- */
const cloudPuffTex = (() => {
  const S = 128; const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const rnd = mulberry32(77);
  for (let i = 0; i < 16; i++) {
    const a = rnd() * Math.PI * 2, r = Math.pow(rnd(), 0.7) * S * 0.22;
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r * 0.65;
    const rad = S * (0.17 + rnd() * 0.15);
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.50)');
    gr.addColorStop(0.55, 'rgba(252,253,255,0.26)');
    gr.addColorStop(1, 'rgba(250,252,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  // sunlit crown, cool blue-grey belly
  g.globalCompositeOperation = 'source-atop';
  const sg = g.createLinearGradient(0, S * 0.12, 0, S * 0.92);
  sg.addColorStop(0, 'rgba(255,255,255,0.30)');
  sg.addColorStop(0.45, 'rgba(255,255,255,0.02)');
  sg.addColorStop(0.70, 'rgba(148,176,208,0.26)');
  sg.addColorStop(1, 'rgba(116,148,190,0.42)');
  g.fillStyle = sg; g.fillRect(0, 0, S, S);
  // guarantee fully transparent quad border
  g.globalCompositeOperation = 'destination-in';
  const mg = g.createRadialGradient(S / 2, S / 2, S * 0.14, S / 2, S / 2, S * 0.5);
  mg.addColorStop(0, 'rgba(0,0,0,1)'); mg.addColorStop(0.72, 'rgba(0,0,0,0.86)'); mg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = mg; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const cloudGeo = new THREE.PlaneGeometry(1, 1);
const cloudUniforms = {
  uMap: { value: cloudPuffTex },
  uCloud: { value: new THREE.Color(1, 1, 1) },
  uCloudEm: { value: new THREE.Color(0.84, 0.90, 1.0) },
  uFogColor: { value: new THREE.Color() },
  uFogDensity: { value: 0.000044 },
};
const cloudMat = new THREE.ShaderMaterial({
  uniforms: cloudUniforms,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  vertexShader: /* glsl */`
    varying vec2 vUv;
    varying vec3 vWorld;
    void main(){
      vUv = uv;
      vec3 ip = instanceMatrix[3].xyz;
      float sx = length(instanceMatrix[0].xyz);
      float sy = length(instanceMatrix[1].xyz);
      vec4 mv = modelViewMatrix * vec4(ip, 1.0);
      mv.xy += position.xy * vec2(sx, sy);   // camera-facing puff
      vWorld = (modelMatrix * vec4(ip, 1.0)).xyz;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D uMap;
    uniform vec3 uCloud, uCloudEm, uFogColor;
    uniform float uFogDensity;
    varying vec2 vUv;
    varying vec3 vWorld;
    void main(){
      vec4 tx = texture2D(uMap, vUv);
      if (tx.a < 0.008) discard;
      vec3 col = tx.rgb * mix(uCloud, uCloudEm, 0.30);
      float dist = length(cameraPosition - vWorld);
      float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
      col = mix(col, uFogColor, clamp(f * 0.85, 0.0, 1.0));
      float nearFade = smoothstep(20.0, 190.0, dist);   // no white-out when flying through a puff
      gl_FragColor = vec4(col, tx.a * 0.97 * nearFade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const cloudData = [];
function addCloud(cx, cy, cz, width, thick, puffs) {
  for (let i = 0; i < puffs; i++) {
    const a = rng() * Math.PI * 2, rr = Math.pow(rng(), 0.62);
    const dx = Math.cos(a) * rr * width * 0.5, dz = Math.sin(a) * rr * width * 0.34;
    const edge = 1 - rr * 0.5;
    const s = thick * (0.30 + rng() * 0.40) * edge * 1.75 + 14;
    const dy = Math.floor(Math.pow(rng(), 1.8) * thick * 0.62 * edge) * 0.55 - thick * 0.10;
    cloudData.push([cx + dx, cy + dy, cz + dz, s, s * (0.6 + rng() * 0.22), s]);
  }
}
// hero clouds around Halla & the tour route
addCloud(-1900, 850, 1050, 1300, 200, 22);
addCloud(500, 740, -450, 1150, 175, 20);
addCloud(-3600, 700, 1500, 1200, 180, 20);
addCloud(2600, 820, 1300, 1250, 190, 20);
addCloud(5200, 760, -1900, 1250, 180, 20);
addCloud(7600, 720, -500, 1050, 160, 17);
addCloud(-6200, 760, 600, 1250, 190, 20);
addCloud(-800, 880, 3300, 1350, 200, 22);
addCloud(-1200, 820, 6800, 1300, 190, 20);
// random cloud field
for (let i = 0; i < 16; i++) {
  const ang = rng() * Math.PI * 2, rad = 1500 + rng() * 7800;
  const cx = CX + Math.cos(ang) * rad, cz = Math.sin(ang) * rad * 0.55;
  const cy = 630 + rng() * 290;
  addCloud(cx, cy, cz, 750 + rng() * 700, 125 + rng() * 100, 13 + Math.floor(rng() * 8));
}
const cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudData.length);
{
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < cloudData.length; i++) {
    const d = cloudData[i];
    rng(); // keep rng sequence stable for the rest of the world
    p.set(d[0], d[1], d[2]); s.set(d[3] * 2.9, d[4] * 2.9, 1);
    m.compose(p, q, s); cloudMesh.setMatrixAt(i, m);
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
  cloudMesh.frustumCulled = false;
  cloudMesh.renderOrder = 3;
}
scene.add(cloudMesh);

/* ---------------- forests (rounded multi-blob canopies + low shrubs) ---------------- */
function mergeGeosColored(parts) {
  let total = 0;
  const conv = parts.map(pt => { const g = pt.geo.index ? pt.geo.toNonIndexed() : pt.geo; total += g.attributes.position.count; return { g, c: pt.color }; });
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const { g, c } of conv) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < n; i++) { col[(o + i) * 3] = c[0]; col[(o + i) * 3 + 1] = c[1]; col[(o + i) * 3 + 2] = c[2]; }
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
const treeGeo = (() => {
  const parts = [];
  const blob = (r, x, y, z) => { const g = new THREE.SphereGeometry(r, 5, 3); g.translate(x, y, z); parts.push({ geo: g, color: [1, 1, 1] }); };
  blob(0.52, 0, 1.22, 0);
  blob(0.40, -0.40, 1.02, 0.12);
  blob(0.38, 0.44, 1.06, -0.10);
  blob(0.36, 0.06, 1.60, 0.04);
  const tr = new THREE.CylinderGeometry(0.07, 0.11, 0.88, 4); tr.translate(0, 0.44, 0);
  parts.push({ geo: tr, color: [0.45, 0.32, 0.20] });
  return mergeGeosColored(parts);
})();
const treeMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, emissive: 0x152b1b, emissiveIntensity: 0.4 });
const TREE_TONES = [0x2d6b39, 0x3b8145, 0x25552f, 0x48914f, 0x337040, 0x2f7a4d];
const treeList = [];
{
  let tries = 0;
  while (treeList.length < 1400 && tries < 60000) {
    tries++;
    const x = CX + (rng() * 2 - 1) * 8300, z = (rng() * 2 - 1) * 3800;
    const d = 1 - coastR(x, z);
    if (d < 0.10) continue;
    const h = terrainH(x, z);
    if (h < 45 || h > 640) continue;
    if (airportMask(x, z) > 0.05) continue;
    const fo = fbm(x * 0.0017 + 31, z * 0.0017 + 17, 3);
    if (fo < 0.50) continue;
    const dS = Math.hypot(x - SX, z - SZ); if (dS < 440) continue;
    const dB = Math.hypot(x - BX, z - BZ); if (dB < 440) continue;
    let can = 0;
    for (const f of CANOLA) { const dd = Math.pow((x - f.x) / f.rx, 2) + Math.pow((z - f.z) / f.rz, 2); can = Math.max(can, 1 - smoothstep(0.5, 1.0, dd)); }
    if (can > 0.25) continue;
    const s = 15 + rng() * 12;
    treeList.push([x, h - 1.2, z, s, s * (1.0 + rng() * 0.35), Math.floor(rng() * TREE_TONES.length)]);
  }
}
const treeMesh = new THREE.InstancedMesh(treeGeo, treeMat, treeList.length);
{
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  for (let i = 0; i < treeList.length; i++) {
    const t = treeList[i];
    e.set(0, rng() * Math.PI * 2, 0); q.setFromEuler(e);
    p.set(t[0], t[1], t[2]); s.set(t[3], t[4], t[3]);
    m.compose(p, q, s); treeMesh.setMatrixAt(i, m);
    treeMesh.setColorAt(i, new THREE.Color(TREE_TONES[t[5]]));
  }
  treeMesh.instanceMatrix.needsUpdate = true;
  treeMesh.instanceColor.needsUpdate = true;
}
scene.add(treeMesh);

/* low shrubs scattered across the lowland */
const bushList = [];
{
  let tries = 0;
  while (bushList.length < 480 && tries < 30000) {
    tries++;
    const x = CX + (rng() * 2 - 1) * 8600, z = (rng() * 2 - 1) * 3900;
    const d = 1 - coastR(x, z);
    if (d < 0.06 || d > 0.55) continue;
    const h = terrainH(x, z);
    if (h < 12 || h > 260) continue;
    if (airportMask(x, z) > 0.05) continue;
    if (Math.hypot(x - SX, z - SZ) < 420) continue;
    const s = 4 + rng() * 5;
    bushList.push([x, h + s * 0.15, z, s, s * (0.55 + rng() * 0.25), Math.floor(rng() * TREE_TONES.length)]);
  }
}
const bushGeo = new THREE.SphereGeometry(1, 5, 3);
const bushMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x142619, emissiveIntensity: 0.4 });
const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, bushList.length);
{
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < bushList.length; i++) {
    const t = bushList[i];
    p.set(t[0], t[1], t[2]); s.set(t[3], t[4], t[3]);
    m.compose(p, q, s); bushMesh.setMatrixAt(i, m);
    c.set(TREE_TONES[t[5]]).multiplyScalar(0.92); bushMesh.setColorAt(i, c);
  }
  bushMesh.instanceMatrix.needsUpdate = true; bushMesh.instanceColor.needsUpdate = true;
}
scene.add(bushMesh);

/* ---------------- villages (jeju houses: white walls + slate/blue roofs) ---------------- */
{
  const towns = [
    [AX + 200, AZ + 840, 760, 560], [-1750, 2450, 620, 360], [6450, -700, 460, 260], [-3300, -2300, 440, 230],
    [5500, -1350, 420, 230], [-6300, 2620, 420, 220], [-6800, -800, 400, 210], [1550, -2550, 420, 230],
    [4200, -1950, 360, 190], [8700, -1900, 300, 140], [-2500, 500, 420, 180], [800, -1500, 460, 220],
  ];
  const houses = [];
  const wallPal = [0xeef0f2, 0xd7dde3, 0xe9e2cf, 0xbccdda, 0xd9c7b4, 0xf2eee0];
  const roofPal = [0x3b4a5a, 0x4a5664, 0x2f6a8a, 0x8a4a3a, 0x515b65, 0x2e7d8f];
  for (const [tx, tz, R, n] of towns) {
    let placed = 0, guard = 0;
    while (placed < n && guard < n * 12) {
      guard++;
      const a = rng() * Math.PI * 2, r = Math.pow(rng(), 0.7) * R;
      const x = tx + Math.cos(a) * r, z = tz + Math.sin(a) * r;
      const d = 1 - coastR(x, z);
      if (d < 0.035) continue;
      if (airportMask(x, z) > 0.03) continue;
      const h = terrainH(x, z);
      if (h < 9 || h > 170) continue;
      if (Math.hypot(x - SX, z - SZ) < 460 || Math.hypot(x - BX, z - BZ) < 460) continue;
      const w = 15 + rng() * 17, hh = 6 + rng() * 7, dd = 13 + rng() * 14;
      const yaw = Math.round(rng() * 3.99) * (Math.PI / 2) + (rng() - 0.5) * 0.18;
      houses.push([x, h, z, w, hh, dd, yaw, wallPal[Math.floor(rng() * wallPal.length)], roofPal[Math.floor(rng() * roofPal.length)]]);
      placed++;
    }
  }
  const hbox = new THREE.BoxGeometry(1, 1, 1); hbox.translate(0, 0.5, 0);
  const hcone = new THREE.ConeGeometry(1, 1, 4, 1); hcone.rotateY(Math.PI / 4); hcone.translate(0, 0.5, 0);
  const hmWall = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const hmRoof = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const wallMesh = new THREE.InstancedMesh(hbox, hmWall, houses.length);
  const roofMesh = new THREE.InstancedMesh(hcone, hmRoof, houses.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler(), col = new THREE.Color();
  for (let i = 0; i < houses.length; i++) {
    const hs = houses[i];
    e.set(0, hs[6], 0); q.setFromEuler(e);
    p.set(hs[0], hs[1] - 1, hs[2]); s.set(hs[3], hs[4], hs[5]); m.compose(p, q, s); wallMesh.setMatrixAt(i, m);
    col.setHex(hs[7]); wallMesh.setColorAt(i, col);
    const roofH = 4 + (hs[4] - 6) * 0.7;
    p.set(hs[0], hs[1] - 1 + hs[4], hs[2]); s.set(hs[3] * 0.74, roofH, hs[5] * 0.74); m.compose(p, q, s); roofMesh.setMatrixAt(i, m);
    col.setHex(hs[8]); roofMesh.setColorAt(i, col);
  }
  wallMesh.instanceMatrix.needsUpdate = true; roofMesh.instanceMatrix.needsUpdate = true;
  scene.add(wallMesh); scene.add(roofMesh);
}

/* ---------------- helpers for canvas textures ---------------- */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

/* ---------------- Baengnokdam crater lake + rim rocks ---------------- */
{
  const lake = new THREE.Mesh(
    new THREE.CircleGeometry(232, 44),
    new THREE.MeshStandardMaterial({ color: 0x2a90c2, roughness: 0.10, metalness: 0.35, emissive: 0x134a6e, emissiveIntensity: 0.45 })
  );
  lake.rotation.x = -Math.PI / 2; lake.position.set(HX, LAKE_Y, HZ);
  scene.add(lake);
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x4b464c, roughness: 0.95 }), 95);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  for (let i = 0; i < 95; i++) {
    const a = rng() * Math.PI * 2, r = 265 + rng() * 90;
    const x = HX + Math.cos(a) * r, z = HZ + Math.sin(a) * r;
    p.set(x, terrainH(x, z) + 1, z);
    e.set(rng() * 3, rng() * 3, rng() * 3); q.setFromEuler(e);
    const sc = 3.5 + rng() * 5; s.set(sc, sc * (0.55 + rng() * 0.4), sc);
    m.compose(p, q, s); rocks.setMatrixAt(i, m);
  }
  scene.add(rocks);
}

/* ---------------- airport: runway, lights, terminal, tower ---------------- */
const airport = new THREE.Group();
airport.position.set(AX, GROUND_Y, AZ);
scene.add(airport);
{
  const rwTex = canvasTex(2048, 256, (g, w, h) => {
    g.fillStyle = '#2a2d33'; g.fillRect(0, 0, w, h);
    const r = mulberry32(7);
    for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${150 + r() * 60 | 0},${150 + r() * 60 | 0},${160 + r() * 60 | 0},${0.03 + r() * 0.05})`; g.fillRect(r() * w, r() * h, 2 + r() * 14, 1 + r() * 2); }
    // tire marks
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(10,10,12,.12)'; const x = w * (0.12 + r() * 0.76); g.fillRect(x, 70 + r() * 60, 60 + r() * 200, 3 + r() * 6); }
    g.fillStyle = '#e9edf2';
    g.fillRect(0, 10, w, 7); g.fillRect(0, h - 17, w, 7);
    for (let x = 150; x < w - 150; x += 90) g.fillRect(x, h / 2 - 5, 50, 10);
    // thresholds
    for (let k = 0; k < 7; k++) { const yy = 38 + k * 26; g.fillRect(26, yy, 70, 12); g.fillRect(w - 96, yy, 70, 12); }
    g.fillStyle = '#e9edf2'; g.font = '900 96px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.translate(190, h / 2); g.rotate(-Math.PI / 2); g.fillText('07', 0, 0); g.restore();
    g.save(); g.translate(w - 190, h / 2); g.rotate(Math.PI / 2); g.fillText('25', 0, 0); g.restore();
  });
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(1500, 66), new THREE.MeshStandardMaterial({ map: rwTex, roughness: 0.85, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  rw.rotation.x = -Math.PI / 2; rw.position.y = 0.35; airport.add(rw);
  const shoulder = new THREE.Mesh(new THREE.PlaneGeometry(1580, 88), new THREE.MeshStandardMaterial({ color: 0x6b6a58, roughness: 1 }));
  shoulder.rotation.x = -Math.PI / 2; shoulder.position.y = 0.2; airport.add(shoulder);
  const pave = new THREE.MeshStandardMaterial({ color: 0x33363c, roughness: 0.9 });
  const taxi = new THREE.Mesh(new THREE.PlaneGeometry(1360, 26), pave); taxi.rotation.x = -Math.PI / 2; taxi.position.set(0, 0.3, 108); airport.add(taxi);
  for (const cx of [-520, -160, 220, 560]) {
    const cn = new THREE.Mesh(new THREE.PlaneGeometry(26, 84), pave); cn.rotation.x = -Math.PI / 2; cn.position.set(cx, 0.3, 54); airport.add(cn);
  }
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(680, 96), new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.85 }));
  apron.rotation.x = -Math.PI / 2; apron.position.set(60, 0.3, 190); airport.add(apron);

  // terminal
  const term = new THREE.Group(); term.position.set(40, 0, 262); airport.add(term);
  const wall = new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 0.6, metalness: 0.2 });
  const main = new THREE.Mesh(new THREE.BoxGeometry(520, 24, 44), wall); main.position.y = 12; term.add(main);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(548, 3.5, 56), new THREE.MeshStandardMaterial({ color: 0x2b5f8e, roughness: 0.4, metalness: 0.5 })); roof.position.y = 26.5; term.add(roof);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(524, 11, 1.5), new THREE.MeshStandardMaterial({ color: 0x21506e, emissive: 0x1d4f6e, emissiveIntensity: 0.7, roughness: 0.2, metalness: 0.6 })); glass.position.set(0, 12, -22.5); term.add(glass);
  for (const jx of [-190, -65, 65, 190]) {
    const jb = new THREE.Mesh(new THREE.BoxGeometry(7, 8, 22), new THREE.MeshStandardMaterial({ color: 0xd7dde4, roughness: 0.5 })); jb.position.set(jx, 5, -36); term.add(jb);
  }
  // control tower
  const twr = new THREE.Group(); twr.position.set(400, 0, 246); airport.add(twr);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(7, 10, 62, 14), wall); shaft.position.y = 31; twr.add(shaft);
  const cabMat = new THREE.MeshStandardMaterial({ color: 0x1b3c52, emissive: 0x2a6f8f, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0.5 });
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(15, 12, 11, 16), cabMat); cab.position.y = 67; twr.add(cab);
  const croof = new THREE.Mesh(new THREE.ConeGeometry(17, 8, 16), new THREE.MeshStandardMaterial({ color: 0xc9d1d9 })); croof.position.y = 76.5; twr.add(croof);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 20, 6), wall); ant.position.y = 90; twr.add(ant);
  const radar = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 2), wall); radar.position.set(0, 84, 0); radar.rotation.y = 0.6; twr.add(radar);

  // runway lights (instanced emissive dots + additive glow points)
  const lp = [], lc = [];
  const C = (hex) => new THREE.Color(hex);
  for (let x = -750; x <= 750; x += 60) { lp.push([x, 2.5, -37]); lc.push(C(0xfff4d6)); lp.push([x, 2.5, 37]); lc.push(C(0xfff4d6)); }
  for (let z = -28; z <= 28; z += 14) { lp.push([-752, 2.5, z]); lc.push(C(0x33ff66)); lp.push([752, 2.5, z]); lc.push(C(0xff3b30)); }
  for (let i = 0; i < 7; i++) { lp.push([-800 - i * 46, 2.5, 0]); lc.push(C(0xfff0c0)); lp.push([800 + i * 46, 2.5, 0]); lc.push(C(0xfff0c0)); }
  for (let i = 0; i < 4; i++) { lp.push([-640 + i * 18, 2.5, -58]); lc.push(C(i < 2 ? 0xff3b30 : 0xffffff)); }
  for (let i = 0; i < 4; i++) { lp.push([640 - i * 18, 2.5, -58]); lc.push(C(i < 2 ? 0xffffff : 0xff3b30)); }
  lp.push([250, 3, 200]); lc.push(C(0x7fd8ff)); lp.push([-120, 3, 200]); lc.push(C(0x7fd8ff)); lp.push([400, 95, 246]); lc.push(C(0xff4438));
  const lgeo = new THREE.SphereGeometry(1.25, 6, 5);
  const lmat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const lights = new THREE.InstancedMesh(lgeo, lmat, lp.length);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < lp.length; i++) { m4.makeTranslation(lp[i][0], lp[i][1], lp[i][2]); lights.setMatrixAt(i, m4); lights.setColorAt(i, lc[i]); }
  lights.frustumCulled = false; airport.add(lights);
  const gpos = new Float32Array(lp.length * 3), gcol = new Float32Array(lp.length * 3);
  for (let i = 0; i < lp.length; i++) { gpos.set(lp[i], i * 3); gcol.set([lc[i].r, lc[i].g, lc[i].b], i * 3); }
  const ggeo = new THREE.BufferGeometry();
  ggeo.setAttribute('position', new THREE.BufferAttribute(gpos, 3));
  ggeo.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
  const pts = new THREE.Points(ggeo, new THREE.PointsMaterial({ size: 10, map: radialTex('rgba(255,255,255,.95)', 'rgba(255,255,255,.25)'), vertexColors: true, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false }));
  pts.frustumCulled = false; airport.add(pts);
}

/* ---------------- wind turbines (rotating blades) ---------------- */
const turbineRotors = [];
{
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f4f7, roughness: 0.55, metalness: 0.15 });
  const towerGeo = new THREE.CylinderGeometry(2.6, 5.2, 150, 10); towerGeo.translate(0, 75, 0);
  const nacGeo = new THREE.BoxGeometry(9, 8, 15);
  const bladeGeo = new THREE.BoxGeometry(4.4, 70, 1.1); bladeGeo.translate(0, 35, 0);
  const hubGeo = new THREE.SphereGeometry(3.6, 8, 6);
  for (const [x, z] of TURBINES) {
    const y = terrainH(x, z);
    if (y < 4) continue;
    const g = new THREE.Group(); g.position.set(x, y, z);
    const tw = new THREE.Mesh(towerGeo, white); g.add(tw);
    const nc = new THREE.Mesh(nacGeo, white); nc.position.set(0, 152, -1.5); g.add(nc);
    const rotor = new THREE.Group(); rotor.position.set(0, 152, -10);
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(bladeGeo, white); b.rotation.z = (i * Math.PI * 2) / 3; rotor.add(b); }
    const hub = new THREE.Mesh(hubGeo, white); hub.scale.set(1, 1, 1.4); rotor.add(hub);
    rotor.rotation.z = rng() * 6.28; rotor.userData.spd = 0.75 + rng() * 0.5;
    g.add(rotor); turbineRotors.push(rotor);
    g.rotation.y = 0.35 + (rng() - 0.5) * 0.5;
    scene.add(g);
  }
}

/* ---------------- lighthouses ---------------- */
const lightBeams = [];
function makeLighthouse(x, z, height, bands, beamCol) {
  const y = Math.max(terrainH(x, z), 4);
  const g = new THREE.Group(); g.position.set(x, y, z);
  const n = bands.length;
  for (let i = 0; i < n; i++) {
    const h = height / n;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(lerp(10, 6.4, (i + 1) / n), lerp(10, 6.4, i / n), h, 12), new THREE.MeshStandardMaterial({ color: bands[i], roughness: 0.7 }));
    m.position.y = h * i + h / 2; g.add(m);
  }
  const gal = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 3, 12), new THREE.MeshStandardMaterial({ color: 0x2a2e35 })); gal.position.y = height + 1.5; g.add(gal);
  const lan = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.4, 10, 12), new THREE.MeshBasicMaterial({ color: 0xfff2b8, toneMapped: false })); lan.position.y = height + 8; g.add(lan);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(7, 7, 12), new THREE.MeshStandardMaterial({ color: 0xb3261e })); roof.position.y = height + 16.5; g.add(roof);
  // rotating double beam
  const beamMat = new THREE.MeshBasicMaterial({ color: beamCol, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const bg = new THREE.Group(); bg.position.y = height + 8;
  for (const s of [0, Math.PI]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(18, 260, 12, 1, true), beamMat);
    cone.rotation.z = s === 0 ? -Math.PI / 2 : Math.PI / 2;
    cone.position.x = s === 0 ? 135 : -135;
    bg.add(cone);
  }
  g.add(bg); lightBeams.push(bg);
  scene.add(g);
}
makeLighthouse(7600, -1130, 44, [0xd9382e, 0xf5f1e8, 0xd9382e, 0xf5f1e8], 0xfff0b0);   // Seongsan
makeLighthouse(9320, -1880, 36, [0xf5f1e8, 0xf5f1e8, 0xf5f1e8], 0xfff6d0);            // Udo
makeLighthouse(-3700, 3220, 46, [0xd9382e, 0xf5f1e8, 0xd9382e], 0xfff0b0);            // Moseulpo

/* ---------------- hot-air balloons ---------------- */
const balloons = [];
{
  const stripeTex = (cols) => canvasTex(128, 128, (g, w, h) => {
    for (let i = 0; i < 8; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect((i * w) / 8, 0, w / 8 + 1, h); }
  });
  const palettes = [['#e53935', '#ffffff'], ['#1e88e5', '#ffd400', '#ffffff'], ['#fb8c00', '#fff3c4'], ['#43a047', '#ffffff', '#e53935'],
    ['#8e24aa', '#ffd400', '#ffffff'], ['#00acc1', '#ffffff', '#ffca28'], ['#f4511e', '#ffe082', '#ffffff'], ['#3949ab', '#ffffff', '#ff8a65']];
  const spots = [
    [6850, 235, -880], [7250, 310, -1380], [6450, 190, -1500], [8780, 250, -1750], [8560, 330, -2100],
    [-1700, 420, 760], [-2050, 265, 2250], [5150, 290, -1380], [-2600, 250, -1850], [150, 350, 1500],
    [150, 270, -2900], [1450, 330, -2560], [2950, 300, -2320], [4250, 420, -2000], [5600, 400, -1720],
    [7550, 430, -1280], [8300, 380, -2450], [4600, 480, 900], [1800, 520, 1850], [-1100, 560, 2150],
  ];
  const basketMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9 });
  for (let i = 0; i < spots.length; i++) {
    const [x, y0, z] = spots[i];
    const y = Math.max(y0, terrainH(x, z) + 95);
    const g = new THREE.Group(); g.position.set(x, y, z);
    const sc = 14 + (i % 3) * 2.5;
    const env = new THREE.Mesh(new THREE.SphereGeometry(sc, 14, 10), new THREE.MeshStandardMaterial({ map: stripeTex(palettes[i % palettes.length]), roughness: 0.8 }));
    env.scale.set(1, 1.18, 1); env.position.y = sc * 0.95; g.add(env);
    const bk = new THREE.Mesh(new THREE.BoxGeometry(6, 5, 6), basketMat); bk.position.y = -sc * 0.48; g.add(bk);
    g.userData = { baseY: y, ph: i * 1.7 };
    balloons.push(g); scene.add(g);
  }
}

/* ---------------- advertising airships ---------------- */
const airships = [];
function makeBlimp(text, bg, fg, cx, cz, R, alt, w, ph, accent) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.4, metalness: 0.35 }));
  body.scale.set(19, 19, 52); g.add(body);
  const finMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 });
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 18, 24), finMat);
    const a = (i * Math.PI) / 2;
    fin.position.set(Math.cos(a) * 18, Math.sin(a) * 18, 36);
    fin.rotation.z = a + Math.PI / 2; g.add(fin);
  }
  const gond = new THREE.Mesh(new THREE.BoxGeometry(9, 6.5, 25), new THREE.MeshStandardMaterial({ color: 0x2a303b, roughness: 0.6 })); gond.position.y = -21; g.add(gond);
  const tex = canvasTex(1024, 168, (c, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 10; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = fg; c.font = '900 96px "Noto Sans KR","Malgun Gothic",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 6);
  });
  const bmat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false });
  const bgeo = new THREE.PlaneGeometry(96, 15.5);
  const p1 = new THREE.Mesh(bgeo, bmat); p1.rotation.y = Math.PI / 2; p1.position.set(0.3, -31, 0); g.add(p1);
  const p2 = new THREE.Mesh(bgeo, bmat); p2.rotation.y = -Math.PI / 2; p2.position.set(-0.3, -31, 0); g.add(p2);
  // struts
  for (const sx of [-28, 28]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.6, 20, 0.6), finMat); st.position.set(0, -20, sx); st.scale.set(1, 1, 1); g.add(st);
  }
  g.userData = { cx, cz, R, alt, w, ph };
  airships.push(g); scene.add(g);
}
makeBlimp('제주 3D 비행', '#0d2b5e', '#ffe066', -900, 200, 3700, 430, 0.020, 0.6, 0x2a5fa8);
makeBlimp('지게차 정비 문의', '#ffd400', '#151515', 4300, -600, 2300, 360, -0.026, 2.1, 0xd4a900);
makeBlimp('광고 자리 문의', '#0b7a75', '#ffffff', -2500, 1300, 2100, 500, 0.024, 4.2, 0x0b7a75);
makeBlimp('하늘의 지게차 MK-1', '#b3261e', '#ffffff', 700, -700, 2900, 560, -0.019, 1.3, 0xb3261e);
makeBlimp('제주 하늘 비행 3D', '#1f7ae0', '#ffffff', 500, -2300, 1300, 300, 0.030, 0.4, 0x1f7ae0);
makeBlimp('제주 3D 비행', '#0d2b5e', '#ffe066', 2600, -2000, 1700, 430, -0.024, 3.4, 0x2a5fa8);

/* ---------------- gold rings (flight course) ---------------- */
const RING_POS = [
  [200, 140, -3050], [1500, 180, -2700], [2900, 220, -2300], [4300, 260, -2100], [5600, 320, -1750],
  [6700, 360, -1300], [7150, 420, -1130], [8000, 340, -1500], [8850, 300, -1900], [8300, 420, -2500],
  [6800, 520, -2400], [5400, 620, -1500], [5300, 320, 900], [3800, 360, 1500], [2000, 420, 2100],
  [0, 480, 2200], [-1900, 420, 2400], [-3000, 460, 2500], [-3900, 480, 2300], [-4800, 560, 1500],
  [-5600, 620, 400], [-4200, 660, 800], [-2600, 760, 500], [-1500, 880, 200], [-900, 990, 120],
  [-300, 900, -600], [600, 760, -1300], [-1500, 700, -1700],
];
const rings = [];
{
  const rgeo = new THREE.TorusGeometry(26, 2.9, 10, 30);
  const rmat = new THREE.MeshStandardMaterial({ color: 0xffd75e, emissive: 0xffb61a, emissiveIntensity: 1.5, metalness: 0.5, roughness: 0.3 });
  for (let i = 0; i < RING_POS.length; i++) {
    const p = new THREE.Vector3(...RING_POS[i]);
    const mesh = new THREE.Mesh(rgeo, rmat);
    mesh.position.copy(p);
    const nx = RING_POS[(i + 1) % RING_POS.length];
    mesh.lookAt(new THREE.Vector3(...nx));
    mesh.userData = { idx: i, got: false, base: 1 };
    scene.add(mesh);
    rings.push({ pos: p, mesh, got: false });
  }
}
const beam = new THREE.Mesh(
  new THREE.CylinderGeometry(3.5, 3.5, 300, 10, 1, true),
  new THREE.MeshBasicMaterial({ color: 0x5fe0ff, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
);
beam.geometry.translate(0, 150, 0);
scene.add(beam);
document.getElementById('h-ring-tot').textContent = '/' + rings.length;

/* =====================================================================
   AIRCRAFT BUILDERS
   ===================================================================== */
function wingGeo(halfSpan, rootChord, tipChord, thick, sweep) {
  // polygon in XZ plane (forward = -Z), thickness in Y
  const P = [
    [0, -rootChord / 2], [halfSpan, sweep - tipChord / 2], [halfSpan, sweep + tipChord / 2],
    [0, rootChord / 2], [-halfSpan, sweep + tipChord / 2], [-halfSpan, sweep - tipChord / 2],
  ];
  const v = [];
  const tri = (a, b, c, y) => { v.push(P[a][0], y, P[a][1], P[b][0], y, P[b][1], P[c][0], y, P[c][1]); };
  const t = thick / 2;
  // top (+Y) — order chosen for upward normal with DoubleSide fallback
  tri(0, 2, 1, t); tri(0, 3, 2, t); tri(0, 4, 3, t); tri(0, 5, 4, t);
  // bottom
  tri(0, 1, 2, -t); tri(0, 2, 3, -t); tri(0, 3, 4, -t); tri(0, 4, 5, -t);
  // sides
  for (let i = 0; i < 6; i++) {
    const a = P[i], b = P[(i + 1) % 6];
    v.push(a[0], t, a[1], b[0], -t, b[1], b[0], t, b[1]);
    v.push(a[0], t, a[1], a[0], -t, a[1], b[0], -t, b[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

const MAT = {
  white: new THREE.MeshStandardMaterial({ color: 0xf5f7fa, roughness: 0.35, metalness: 0.45, side: THREE.DoubleSide }),
  red: new THREE.MeshStandardMaterial({ color: 0xd9382e, roughness: 0.4, metalness: 0.35 }),
  blue: new THREE.MeshStandardMaterial({ color: 0x1d4f9e, roughness: 0.35, metalness: 0.45 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.6, metalness: 0.3 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x153a55, roughness: 0.08, metalness: 0.85, emissive: 0x0a2236, emissiveIntensity: 0.4 }),
  gray: new THREE.MeshStandardMaterial({ color: 0x8f9aa6, roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide }),
  steel: new THREE.MeshStandardMaterial({ color: 0xb8c0c9, roughness: 0.35, metalness: 0.75 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xffc812, roughness: 0.42, metalness: 0.2 }),
  yellowD: new THREE.MeshStandardMaterial({ color: 0xe0a800, roughness: 0.5, metalness: 0.15 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.95 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x20242b, roughness: 0.9 }),
  black: new THREE.MeshStandardMaterial({ color: 0x0e1014, roughness: 0.7 }),
  flame: new THREE.MeshBasicMaterial({ color: 0xffa22a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
};

function addCylinder(parent, rt, rb, h, seg, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
}

function buildPropPlane() {
  const g = new THREE.Group();
  // fuselage
  const fus = new THREE.Mesh(new THREE.CapsuleGeometry(1.15, 7.4, 6, 14), MAT.white);
  fus.rotation.x = Math.PI / 2; g.add(fus);
  // nose cone
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.1, 14), MAT.red);
  nose.rotation.x = -Math.PI / 2; nose.position.z = -5.75; g.add(nose);
  // red stripes
  for (const z of [-1.4, 1.2]) {
    const st = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.13, 8, 20), MAT.red);
    st.position.z = z; g.add(st);
  }
  // wings
  const wing = new THREE.Mesh(wingGeo(8.2, 3.0, 1.5, 0.34, 1.0), MAT.white);
  wing.position.set(0, -0.35, -0.4); g.add(wing);
  for (const sx of [-3.6, 3.6]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 2.5), MAT.red); stripe.position.set(sx, -0.35, 0.15); stripe.rotation.y = 0.12 * Math.sign(sx); g.add(stripe);
  }
  // tail
  const hstab = new THREE.Mesh(wingGeo(2.9, 1.6, 0.8, 0.24, 0.55), MAT.white); hstab.position.set(0, 0.25, 4.9); g.add(hstab);
  const fin = new THREE.Mesh(wingGeo(2.1, 2.2, 1.0, 0.26, 0.8), MAT.red); fin.rotation.z = Math.PI / 2; fin.position.set(0, 1.1, 4.4); g.add(fin);
  // canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 10), MAT.glass); canopy.scale.set(0.86, 0.8, 1.75); canopy.position.set(0, 1.05, -1.1); g.add(canopy);
  // landing gear
  addCylinder(g, 0.1, 0.1, 1.4, 6, MAT.steel, -1.6, -1.1, -0.6);
  addCylinder(g, 0.1, 0.1, 1.4, 6, MAT.steel, 1.6, -1.1, -0.6);
  addCylinder(g, 0.22, 0.22, 0.3, 3, MAT.steel, 0, -0.9, 4.4);
  const wg = new THREE.CylinderGeometry(0.55, 0.55, 0.36, 12);
  for (const sx of [-1.6, 1.6]) { const w = new THREE.Mesh(wg, MAT.tire); w.rotation.z = Math.PI / 2; w.position.set(sx, -1.75, -0.6); g.add(w); }
  // propeller
  const prop = new THREE.Group(); prop.position.set(0, 0, -6.95); g.add(prop);
  const spin = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 10), MAT.red); spin.rotation.x = -Math.PI / 2; spin.position.z = -0.35; prop.add(spin);
  const bladeGeo = new THREE.BoxGeometry(0.24, 2.12, 0.09); bladeGeo.translate(0, 1.06, 0);
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(bladeGeo, MAT.dark); b.rotation.z = (i * Math.PI * 2) / 3; prop.add(b); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.2, 24), new THREE.MeshBasicMaterial({ color: 0xdde6f0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
  disc.position.z = -0.05; prop.add(disc);
  // ground = distance from group origin down to the lowest tyre contact point (selection showcase)
  return { group: g, prop, propDisc: disc, flames: [], ground: 2.30, shadow: [16.5, 13.0] };
}

function buildForklift() {
  const g = new THREE.Group();
  // body
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.3, 2.0, 4.4), MAT.yellow); body.position.set(0, 1.3, 0.1); g.add(body);
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.5, 4.5), MAT.yellowD); skirt.position.set(0, 0.45, 0.1); g.add(skirt);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.7, 0.7), MAT.yellowD); counter.position.set(0, 1.35, 2.55); g.add(counter);
  // side stripes
  for (const sx of [-1.67, 1.67]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 3.6), MAT.black); s.position.set(sx, 1.55, 0.1); g.add(s); }
  // face (smiling) on front
  const faceZ = -2.12;
  for (const sx of [-0.72, 0.72]) {
    const eyeW = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), new THREE.MeshBasicMaterial({ color: 0xffffff })); eyeW.position.set(sx, 1.92, faceZ - 0.01); eyeW.rotation.y = Math.PI; g.add(eyeW);
    const pup = new THREE.Mesh(new THREE.CircleGeometry(0.21, 16), new THREE.MeshBasicMaterial({ color: 0x111111 })); pup.position.set(sx + 0.06, 1.88, faceZ - 0.03); pup.rotation.y = Math.PI; g.add(pup);
  }
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.1, 8, 20, Math.PI), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  smile.position.set(0, 1.5, faceZ - 0.03); smile.rotation.z = Math.PI; g.add(smile);
  // mast + carriage + forks
  for (const sx of [-0.9, 0.9]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.8, 0.28), MAT.dark); rail.position.set(sx, 2.7, -2.38); g.add(rail); }
  const topbar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.24, 0.24), MAT.dark); topbar.position.set(0, 5.05, -2.38); g.add(topbar);
  const carr = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.0, 0.16), MAT.dark); carr.position.set(0, 0.9, -2.55); g.add(carr);
  for (const sx of [-0.62, 0.62]) {
    const f1 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 2.4), MAT.steel); f1.position.set(sx, 0.34, -3.8); g.add(f1);
    const f2 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.9, 0.12), MAT.steel); f2.position.set(sx, 0.68, -2.66); g.add(f2);
  }
  // wheels
  const wf = new THREE.CylinderGeometry(0.86, 0.86, 0.62, 16), wr = new THREE.CylinderGeometry(0.68, 0.68, 0.56, 16), wh = new THREE.CylinderGeometry(0.36, 0.36, 0.66, 10);
  for (const sx of [-1.62, 1.62]) {
    const w = new THREE.Mesh(wf, MAT.tire); w.rotation.z = Math.PI / 2; w.position.set(sx, 0.86, -1.25); g.add(w);
    const h = new THREE.Mesh(wh, MAT.steel); h.rotation.z = Math.PI / 2; h.position.set(sx, 0.86, -1.25); g.add(h);
  }
  for (const sx of [-1.5, 1.5]) {
    const w = new THREE.Mesh(wr, MAT.tire); w.rotation.z = Math.PI / 2; w.position.set(sx, 0.68, 1.5); g.add(w);
    const h = new THREE.Mesh(wh, MAT.steel); h.rotation.z = Math.PI / 2; h.position.set(sx, 0.68, 1.5); h.scale.set(1, 0.8, 1); g.add(h);
  }
  // cabin
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.3, 3.5), MAT.yellowD); roof.position.set(0, 4.35, 0.35); g.add(roof);
  for (const [sx, sz] of [[-1.58, -1.15], [1.58, -1.15], [-1.58, 1.85], [1.58, 1.85]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.75, 0.22), MAT.dark); post.position.set(sx, 2.95, sz); g.add(post);
  }
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 1.2), MAT.seat); seat.position.set(0, 2.35, 0.95); g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.3, 0.28), MAT.seat); back.position.set(0, 3.15, 1.6); g.add(back);
  const sw = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.08, 8, 16), MAT.black); sw.position.set(0, 3.1, -0.55); sw.rotation.x = -1.1; g.add(sw);
  // headlights
  for (const sx of [-1.05, 1.05]) { const hl = new THREE.Mesh(new THREE.CircleGeometry(0.24, 12), new THREE.MeshBasicMaterial({ color: 0xfff3b0, toneMapped: false })); hl.position.set(sx, 0.85, -2.14); hl.rotation.y = Math.PI; g.add(hl); }
  // wings + tail (white, gold accents)
  const wing = new THREE.Mesh(wingGeo(9.2, 3.4, 1.7, 0.4, 1.2), MAT.white); wing.position.set(0, 3.55, 0.2); g.add(wing);
  for (const sx of [-4.2, 4.2]) { const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.46, 2.9), MAT.yellow); stripe.position.set(sx, 3.55, 0.75); stripe.rotation.y = 0.13 * Math.sign(sx); g.add(stripe); }
  const hstab = new THREE.Mesh(wingGeo(3.0, 1.8, 0.9, 0.26, 0.6), MAT.yellow); hstab.position.set(0, 0.9, 2.9); g.add(hstab);
  const fin = new THREE.Mesh(wingGeo(2.2, 2.2, 1.0, 0.28, 0.8), MAT.yellow); fin.rotation.z = Math.PI / 2; fin.position.set(0, 1.4, 2.5); g.add(fin);
  // rear prop
  const prop = new THREE.Group(); prop.position.set(0, 2.7, 3.15); g.add(prop);
  const spin = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.0, 10), MAT.steel); spin.rotation.x = Math.PI / 2; spin.position.z = 0.35; prop.add(spin);
  const bladeGeo = new THREE.BoxGeometry(0.32, 4.2, 0.1); bladeGeo.translate(0, 2.1, 0);
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(bladeGeo, MAT.dark); b.rotation.z = (i * Math.PI * 2) / 3; prop.add(b); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.4, 24), new THREE.MeshBasicMaterial({ color: 0xdde6f0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
  disc.position.z = 0.02; prop.add(disc);
  return { group: g, prop, propDisc: disc, flames: [], ground: 0.0, shadow: [16.5, 12.0] };
}

function buildJet() {
  const g = new THREE.Group();
  const fus = new THREE.Mesh(new THREE.CapsuleGeometry(1.05, 8.6, 6, 16), MAT.gray); fus.rotation.x = Math.PI / 2; g.add(fus);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.05, 3.4, 16), MAT.gray); nose.rotation.x = -Math.PI / 2; nose.position.z = -6.6; g.add(nose);
  const radome = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), MAT.dark); radome.position.z = -8.3; radome.scale.z = 1.8; g.add(radome);
  // delta wings
  const wing = new THREE.Mesh(wingGeo(6.8, 5.4, 1.1, 0.34, 2.3), MAT.gray); wing.position.set(0, -0.1, 0.8); g.add(wing);
  for (const sx of [-2.9, 2.9]) { const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 3.0), MAT.red); stripe.position.set(sx, -0.1, 2.0); stripe.rotation.y = 0.32 * Math.sign(sx); g.add(stripe); }
  const hstab = new THREE.Mesh(wingGeo(2.7, 1.8, 0.7, 0.24, 0.8), MAT.gray); hstab.position.set(0, 0.1, 5.0); g.add(hstab);
  // twin canted fins
  for (const sx of [-1.0, 1.0]) {
    const fin = new THREE.Mesh(wingGeo(2.3, 2.4, 1.0, 0.24, 1.0), MAT.gray);
    fin.rotation.z = Math.PI / 2; fin.rotation.y = -0.22 * Math.sign(sx); fin.position.set(sx, 0.9, 3.9); g.add(fin);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.9, 1.1), MAT.red); tip.position.set(sx * 1.52, 2.55, 4.86); tip.rotation.y = -0.22 * Math.sign(sx); g.add(tip);
  }
  // canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 10), MAT.glass); canopy.scale.set(0.74, 0.7, 2.0); canopy.position.set(0, 0.82, -2.6); g.add(canopy);
  // intakes
  for (const sx of [-1.25, 1.25]) { const ik = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.05, 2.8), MAT.dark); ik.position.set(sx, -0.25, -0.9); g.add(ik); }
  // nozzles + flames
  const flames = [];
  for (const sx of [-0.66, 0.66]) {
    addCylinder(g, 0.62, 0.72, 2.4, 14, MAT.dark, sx, 0, 4.9, Math.PI / 2);
    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.55, 3.4, 12, 1, true), MAT.flame);
    fl.rotation.x = Math.PI / 2; fl.position.set(sx, 0, 7.2); fl.visible = false; g.add(fl); flames.push(fl);
  }
  // tricycle landing gear (so the jet sits on the runway too)
  addCylinder(g, 0.085, 0.085, 0.95, 6, MAT.steel, 0, -1.42, -4.5);
  { const nw = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.22, 12), MAT.tire); nw.rotation.z = Math.PI / 2; nw.position.set(0, -1.87, -4.5); g.add(nw);
    const nh = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.24, 10), MAT.steel); nh.rotation.z = Math.PI / 2; nh.position.set(0, -1.87, -4.5); g.add(nh); }
  for (const sx of [-1.45, 1.45]) {
    addCylinder(g, 0.10, 0.10, 1.05, 6, MAT.steel, sx, -1.34, 0.5);
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.30, 14), MAT.tire); w.rotation.z = Math.PI / 2; w.position.set(sx, -1.75, 0.5); g.add(w);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.32, 10), MAT.steel); h.rotation.z = Math.PI / 2; h.position.set(sx, -1.75, 0.5); g.add(h);
  }
  return { group: g, prop: null, propDisc: null, flames, ground: 2.20, shadow: [14.0, 15.0] };
}

const SPECS = [
  { id: 'prop', name: '프로펠러기', desc: '안정적인 기본 기체. 프로펠러가 돌고 천천히 순항한다.', min: 62, max: 190, boostMul: 1.55, pitchRate: 1.05, turnRate: 1.05, rollRate: 3.6, cockpit: [0, 1.35, -0.7], stats: [55, 62, 50], tint: 0xffe066, build: buildPropPlane },
  { id: 'forklift', name: '하늘의 지게차 MK-1', desc: '웃는 노란 지게차에 날개를 달았다. 묵직하고 안정적인 시그니처.', min: 58, max: 170, boostMul: 1.45, pitchRate: 0.95, turnRate: 1.2, rollRate: 3.3, cockpit: [0, 2.75, 0.35], stats: [46, 55, 42], tint: 0xffc400, build: buildForklift },
  { id: 'jet', name: '제트기', desc: '고속 기동. 부스트를 켜면 애프터버너 불꽃이 뿜어져 나온다.', min: 100, max: 300, boostMul: 1.65, pitchRate: 1.15, turnRate: 0.88, rollRate: 4.2, cockpit: [0, 0.95, -1.5], stats: [95, 74, 86], tint: 0x7fdcff, build: buildJet },
];

const playerModels = SPECS.map(s => s.build());
const showModels = SPECS.map(s => s.build());
playerModels.forEach(m => { m.group.visible = false; scene.add(m.group); });
showModels.forEach(m => { m.group.visible = false; scene.add(m.group); });

/* soft contact shadow disc under the showcase aircraft on the tarmac */
const shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0.0, 'rgba(0,0,0,0.78)');
  gr.addColorStop(0.40, 'rgba(0,0,0,0.50)');
  gr.addColorStop(0.74, 'rgba(0,0,0,0.16)');
  gr.addColorStop(1.0, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const selectShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0, depthWrite: false, color: 0x000000, fog: false })
);
selectShadow.rotation.x = -Math.PI / 2;
selectShadow.visible = false;
selectShadow.renderOrder = 2;
scene.add(selectShadow);

/* ---------------- cockpit (fly.pieter style: cream canopy bow, black glareshield, analog six-pack panel) ---------------- */
const cockpitFrame = new THREE.Group();
cockpitFrame.visible = false;
camera.add(cockpitFrame);

const ckMat = {
  bow: new THREE.MeshBasicMaterial({ color: 0xd9d5c9, fog: false }),          // light cream canopy frame
  bowEdge: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, fog: false }),
  bowShade: new THREE.MeshBasicMaterial({ color: 0x5b564b, transparent: true, opacity: 0.5, fog: false }),
  hood: new THREE.MeshBasicMaterial({ color: 0x121519, fog: false }),          // matte black glareshield
  rim: new THREE.MeshBasicMaterial({ color: 0x484d55, fog: false }),
  reflection: new THREE.MeshBasicMaterial({
    map: canvasTex(256, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      let gr = g.createLinearGradient(0, 0, 0, h * 0.5);
      gr.addColorStop(0, 'rgba(205,232,255,0.22)'); gr.addColorStop(1, 'rgba(205,232,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.5);
      g.save(); g.translate(w * 0.32, -h * 0.1); g.rotate(-0.62);
      gr = g.createLinearGradient(0, 0, w * 0.30, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.20)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w * 0.30, h * 1.5);
      g.restore();
      g.save(); g.translate(w * 0.60, -h * 0.1); g.rotate(-0.62);
      gr = g.createLinearGradient(0, 0, w * 0.12, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.09)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w * 0.12, h * 1.5);
      g.restore();
    }),
    transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
  }),
};

/* analog six-pack instrument panel texture (redrawn live while in cockpit view) */
const panelCanvas = document.createElement('canvas'); panelCanvas.width = 1200; panelCanvas.height = 160;
const panelCtx = panelCanvas.getContext('2d');
const panelTex = new THREE.CanvasTexture(panelCanvas);
panelTex.colorSpace = THREE.SRGBColorSpace;
panelTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const panelMat = new THREE.MeshBasicMaterial({ map: panelTex, toneMapped: false, fog: false });

function drawAttitude(g, cx, cy, R) {
  g.save();
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
  g.translate(cx, cy);
  g.rotate(-ac.roll);
  const off = clamp(ac.pitch, -0.9, 0.9) * R * 1.05;
  g.fillStyle = '#3f92dc'; g.fillRect(-R * 2, -R * 2 + off, R * 4, R * 2);
  g.fillStyle = '#7a5a3c'; g.fillRect(-R * 2, off, R * 4, R * 2);
  g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-R, off); g.lineTo(R, off); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.2;
  for (const pd of [-20, -10, 10, 20]) {
    const yy = off - (pd * Math.PI / 180) * R * 2.6;
    const hw = pd % 20 === 0 ? R * 0.42 : R * 0.26;
    g.beginPath(); g.moveTo(-hw, yy); g.lineTo(hw, yy); g.stroke();
  }
  g.restore();
  // fixed aircraft symbol
  g.strokeStyle = '#ffd34d'; g.lineWidth = 3.4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx - 20, cy); g.lineTo(cx - 7, cy); g.moveTo(cx + 7, cy); g.lineTo(cx + 20, cy);
  g.moveTo(cx, cy - 5); g.lineTo(cx, cy + 5); g.stroke();
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.strokeStyle = '#20242a'; g.lineWidth = 3; g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.8)'; g.font = '700 12px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ATT', cx, 149);
}

function drawPanel() {
  const g = panelCtx, W = panelCanvas.width, H = panelCanvas.height;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#262b33'); bg.addColorStop(0.10, '#1b1f26'); bg.addColorStop(1, '#0c0f13');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, 0, W, 2);
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 2, W, 4);

  const kmh = ac.speed * 3.6, alt = ac.pos.y;
  const vs = ac.speed * Math.sin(ac.pitch);
  _v1.set(0, 0, -1).applyQuaternion(ac.quat);
  let hdg = Math.atan2(_v1.x, -_v1.z) * 180 / Math.PI; if (hdg < 0) hdg += 360;
  const rpm = 500 + ac.throttle * 2250 + ac.boost * 350;

  const dials = [
    { label: 'SPEED', frac: clamp(kmh / 360, 0, 1), num: String(Math.round(kmh)), unit: 'km/h' },
    { label: 'ALT', frac: clamp((alt - 0) / 1200, 0, 1), num: String(Math.round(alt)), unit: 'm' },
    { type: 'att' },
    { label: 'V/S', frac: clamp((vs + 30) / 60, 0, 1), num: (vs >= 0 ? '+' : '') + Math.round(vs), unit: 'm/s' },
    { label: 'HDG', frac: hdg / 360, num: String(Math.round(hdg) % 360).padStart(3, '0'), unit: '°' },
    { label: 'RPM', frac: clamp(rpm / 3200, 0, 1), num: String(Math.round(rpm)), unit: '' },
  ];
  // v2.2: 다이얼을 텍스처에 꽉 채워(R 52→57) 얇아진 패널에서도 계기가 또렷하게 보이게
  const R = 57, cy = 73, x0 = 150, dx = 190;
  for (let i = 0; i < 6; i++) {
    const cx = x0 + i * dx, d = dials[i];
    g.beginPath(); g.arc(cx, cy, R + 8, 0, Math.PI * 2); g.fillStyle = '#080a0d'; g.fill();
    g.beginPath(); g.arc(cx, cy, R + 3, 0, Math.PI * 2); g.fillStyle = '#333a44'; g.fill();
    if (d.type === 'att') { drawAttitude(g, cx, cy, R); continue; }
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = '#e9e6dc'; g.fill();
    g.beginPath(); g.arc(cx, cy, R - 1, 0, Math.PI * 2); g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1; g.stroke();
    // scale ticks
    g.strokeStyle = '#1b1e23';
    for (let t = 0; t <= 10; t++) {
      const a = (-225 + t * 27) * Math.PI / 180;
      const major = t % 5 === 0;
      const r0 = R - (major ? 12 : 7), r1 = R - 2;
      g.lineWidth = major ? 2.2 : 1.1;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
    }
    // needle
    const ang = (-225 + d.frac * 270) * Math.PI / 180;
    g.strokeStyle = '#df5a22'; g.lineWidth = 3.8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - Math.cos(ang) * 9, cy - Math.sin(ang) * 9); g.lineTo(cx + Math.cos(ang) * (R - 12), cy + Math.sin(ang) * (R - 12)); g.stroke();
    g.beginPath(); g.arc(cx, cy, 4.5, 0, Math.PI * 2); g.fillStyle = '#1a1d22'; g.fill();
    // digital readout (v2.2: 얇아진 패널에서도 읽히게 14→18px 볼드)
    g.fillStyle = '#13161b'; g.font = '800 18px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillText(d.num, cx, cy + R - 7);
    g.fillStyle = 'rgba(255,255,255,0.82)'; g.font = '700 11px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(d.label, cx, 149);
  }
  // yoke / control column rising from the bottom center between the center gauges
  const yd = '#14171c', ye = '#2d333c';
  g.fillStyle = yd; g.strokeStyle = ye; g.lineWidth = 2;
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); g.stroke(); };
  rr(614, 96, 22, 62, 7);
  rr(604, 58, 16, 50, 8);
  rr(630, 58, 16, 50, 8);
  rr(607, 80, 36, 12, 5);
  g.fillStyle = 'rgba(255,255,255,0.10)';
  g.beginPath(); g.roundRect(606, 61, 4, 36, 2); g.fill();
  g.beginPath(); g.roundRect(632, 61, 4, 36, 2); g.fill();
  panelTex.needsUpdate = true;
}

const ck = { nose: null, noseMat: null, prop: null, propDisc: null, spinner: null, ref: null, panel: null };

function buildCockpit() {
  for (const c of [...cockpitFrame.children]) { cockpitFrame.remove(c); if (c.geometry) c.geometry.dispose(); }
  const aspect = Math.max(0.6, window.innerWidth / Math.max(1, window.innerHeight));
  const TAN = Math.tan(THREE.MathUtils.degToRad(78 / 2)); // cockpit base fov
  const P = (fx, fy, z) => { const hh = TAN * z, hw = hh * aspect; return new THREE.Vector3(fx * hw, fy * hh, -z); };

  // canopy bow: slim continuous tube — low top arc + thin A-pillars hugging the screen edges
  // v2.2 슬림화: 파이프 두께를 거의 절반으로 줄이고, 상단 아크를 화면 맨 위(fy 0.935)·양옆으로 밀어 개방감 확보
  const zF = 1.16;
  const bowFrac = [
    [-1.10, -0.62], [-1.07, -0.10], [-1.035, 0.22], [-1.000, 0.50], [-0.945, 0.73],
    [-0.79, 0.875], [-0.44, 0.918], [0, 0.936], [0.44, 0.918], [0.79, 0.875],
    [0.945, 0.73], [1.000, 0.50], [1.035, 0.22], [1.07, -0.10], [1.10, -0.62],
  ];
  const bowCurve = new THREE.CatmullRomCurve3(bowFrac.map(([fx, fy]) => P(fx, fy, zF)), false, 'catmullrom', 0.35);
  cockpitFrame.add(new THREE.Mesh(new THREE.TubeGeometry(bowCurve, 72, 0.0042, 6, false), ckMat.bow));
  cockpitFrame.add(new THREE.Mesh(new THREE.TubeGeometry(bowCurve, 72, 0.0011, 4, false), ckMat.bowEdge));
  cockpitFrame.add(new THREE.Mesh(new THREE.TubeGeometry(bowCurve, 72, 0.0058, 6, false), ckMat.bowShade)); // v2.2: closed=true였을 때 마지막 점→첫 점을 잇는 대각선 관이 화면을 가로질러 그어지던 것 수정(열린 관)

  // low flat glareshield / dashboard — v2.2: 화면 하단 ~15% 로 대폭 얇아진 블랙 후드
  // 주의: 후드는 0.18 만큼 뒤로 돌출된 입체라서 화면에 보이는 윗선은 ‘뒤쪽 윗모서리’(z 1.08→1.26)다.
  // 그래서 앞면 fy를 그만큼(×1.26/1.08) 더 내려 잡아야 화면에서 15%가 된다.
  const zD = 1.08;
  const shieldTop = [
    [-1.50, -1.100], [-1.30, -1.030], [-1.00, -0.933], [-0.60, -0.852], [0, -0.817],
    [0.60, -0.852], [1.00, -0.933], [1.30, -1.030], [1.50, -1.100],
  ];
  const shShape = new THREE.Shape();
  const p0 = P(shieldTop[0][0], shieldTop[0][1], zD);
  shShape.moveTo(p0.x, p0.y);
  for (let i = 1; i < shieldTop.length; i++) { const p = P(shieldTop[i][0], shieldTop[i][1], zD); shShape.lineTo(p.x, p.y); }
  shShape.lineTo(1.5 * TAN * zD * aspect, -1.5 * TAN * zD);
  shShape.lineTo(-1.5 * TAN * zD * aspect, -1.5 * TAN * zD);
  shShape.closePath();
  const hoodGeo = new THREE.ExtrudeGeometry(shShape, { depth: 0.18, bevelEnabled: false, curveSegments: 4 });
  hoodGeo.translate(0, 0, -0.18);
  const hood = new THREE.Mesh(hoodGeo, ckMat.hood);
  hood.position.z = -zD;
  cockpitFrame.add(hood);
  // rim: 후드가 화면에 보이는 윗선(뒤쪽 윗모서리)에만 얹는다 — 앞면에 그리면 얇아진 계기판을 가로질러 버린다
  const rimCurve = new THREE.CatmullRomCurve3(shieldTop.map(([fx, fy]) => P(fx, fy, zD + 0.176)), false, 'catmullrom', 0.4);
  cockpitFrame.add(new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 40, 0.0024, 4, false), ckMat.rim));

  // analog six-pack instrument panel laid on the dashboard face
  // v2.2: 높이 0.42→0.245 (화면 높이의 ~12.5%), 후드 윗선 바로 아래에 넣어 전체 점유를 하단 15% 안쪽으로
  const panelFy = 0.245;
  const panelH = panelFy * TAN * zD;
  const panelW = panelH * (panelCanvas.width / panelCanvas.height);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), panelMat);
  panel.position.set(0, (-0.725 - panelFy / 2) * TAN * zD, -(zD - 0.022));
  cockpitFrame.add(panel); ck.panel = panel;

  // nose cowling + spinning propeller peeking over the glareshield — v2.2: lowered below the horizon so the centre view stays open
  const noseMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, emissive: 0xf2f4f7, emissiveIntensity: 0.32, roughness: 0.45, metalness: 0.3 });
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.40, 2.9, 22), noseMat);
  nose.rotation.x = -Math.PI / 2; nose.position.set(0, -1.66, -3.30);
  cockpitFrame.add(nose);
  ck.nose = nose; ck.noseMat = noseMat;
  const propG = new THREE.Group(); propG.position.set(0, -1.66, -5.05); cockpitFrame.add(propG);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.72, 28), new THREE.MeshBasicMaterial({ color: 0xdfe8f2, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  propG.add(disc);
  const bladeMat = new THREE.MeshBasicMaterial({ color: 0x10151d, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const bGeo = new THREE.BoxGeometry(0.085, 0.72, 0.04); bGeo.translate(0, 0.36, 0);
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(bGeo, bladeMat); b.rotation.z = (i * Math.PI * 2) / 3; propG.add(b); }
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 12), new THREE.MeshStandardMaterial({ color: 0xd9382e, emissive: 0x7a1a14, emissiveIntensity: 0.4, roughness: 0.35, metalness: 0.4 }));
  spinner.rotation.x = -Math.PI / 2; spinner.position.set(0, 0, -0.22); propG.add(spinner);
  ck.prop = propG; ck.propDisc = disc; ck.spinner = spinner;

  // subtle glass reflection sheet across the windshield (v2.2: dimmer so the sky reads clearer)
  const ref = new THREE.Mesh(new THREE.PlaneGeometry(2.6 * TAN * 1.30 * aspect, 2.6 * TAN * 1.30), ckMat.reflection);
  ref.position.set(0, 0, -1.30);
  cockpitFrame.add(ref); ck.ref = ref;
}

function setCockpitCraft(i) {
  if (!ck.noseMat) return;
  const id = SPECS[i].id;
  const col = id === 'forklift' ? 0xffc812 : id === 'jet' ? 0x9aa4ae : 0xf2f4f7;
  ck.noseMat.color.setHex(col); ck.noseMat.emissive.setHex(col);
  ck.noseMat.metalness = id === 'forklift' ? 0.15 : id === 'jet' ? 0.6 : 0.35;
  ck.prop.visible = id === 'prop';
}

buildCockpit();
setCockpitCraft(0);

/* =====================================================================
   GAME STATE / FLIGHT
   ===================================================================== */
let state = 'title';           // title | select | play | pause
let craftIdx = 0;
let mode = 0;                  // 0 chase, 1 cockpit, 2 cinematic
const MODE_NAMES = ['3인칭 추적', '1인칭 조종석', '시네마틱 와이드'];
const ac = {
  pos: new THREE.Vector3(-1250, 26, AZ), quat: new THREE.Quaternion(),
  pitch: 0, yaw: -Math.PI / 2, roll: 0, speed: 60, throttle: 0.55,
  inPitch: 0, inBank: 0, boost: 0, spec: SPECS[0], rings: 0, fireCd: 0, hitCd: 0,
};
let flightTime = 0;
let titleT = 0, selectT = 0, showcaseRot = 0, showcaseDrag = 0, dragging = false, lastPX = 0;
/* free-look (drag the empty sky to orbit / turn your head; finger: holds 3.0 s, mouse: 2.2 s after release)
   src: 'pointer' (mouse·pen) | 'touch' (finger) — see DRAG INPUT section */
const look = { yaw: 0, pitch: 0, dragging: false, src: null, id: null, sens: 1, hold: 2200, lastX: 0, lastY: 0, lastMove: 0, lastTap: 0 };
let showcaseLerp = 0, prevCraft = 0;
const camFrom = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 66 };
let transT = 1;   // 0..1 camera transition
let transDur = 1.4;
let cineAng = 0;

/* camera working vars */
const chasePos = new THREE.Vector3(), chaseLook = new THREE.Vector3();
let chaseInit = false;
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _m1 = new THREE.Matrix4(), _e1 = new THREE.Euler(0, 0, 0, 'YXZ');
const desiredPos = new THREE.Vector3(), desiredQuat = new THREE.Quaternion();
let desiredFov = 66;

const keys = { up: false, down: false, left: false, right: false, thrUp: false, thrDown: false, boost: false, fire: false };
const touch = { stickActive: false, sx: 0, sy: 0, boost: false, fire: false, thr: null };

/* ---------------- bolts ---------------- */
const bolts = [];
{
  const bgeo = new THREE.SphereGeometry(1, 8, 6);
  for (let i = 0; i < 22; i++) {
    const m = new THREE.Mesh(bgeo, new THREE.MeshBasicMaterial({ color: 0xffe066, toneMapped: false, transparent: true, opacity: 0.95 }));
    m.visible = false; m.userData = { vel: new THREE.Vector3(), life: 0 };
    scene.add(m); bolts.push(m);
  }
}
let boltIdx = 0;
function fireBolt() {
  if (ac.fireCd > 0) return;
  ac.fireCd = 0.13;
  const b = bolts[boltIdx]; boltIdx = (boltIdx + 1) % bolts.length;
  const fwd = _v1.set(0, 0, -1).applyQuaternion(ac.quat);
  b.position.copy(ac.pos).addScaledVector(fwd, 10);
  b.userData.vel.copy(fwd).multiplyScalar(ac.speed + 520);
  b.userData.life = 1.5; b.visible = true;
  b.material.color.setHex(ac.spec.tint);
  b.scale.setScalar(craftIdx === 1 ? 1.5 : 1.0);
  sfxPew();
}

/* =====================================================================
   AUDIO (WebAudio synth — optional, starts on user gesture)
   ===================================================================== */
let audioCtx = null, engineOsc = null, engineGain = null, engineFilter = null;
function initAudio() {
  if (audioCtx) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    audioCtx = new AC();
    engineOsc = audioCtx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 70;
    engineFilter = audioCtx.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 320;
    engineGain = audioCtx.createGain(); engineGain.gain.value = 0.0;
    engineOsc.connect(engineFilter); engineFilter.connect(engineGain); engineGain.connect(audioCtx.destination);
    engineOsc.start();
  } catch (e) { audioCtx = null; }
}
function sfxTone(freq, dur, type = 'triangle', vol = 0.12) {
  if (!audioCtx) return;
  try {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.value = vol;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur); o.stop(audioCtx.currentTime + dur);
  } catch (e) { }
}
function sfxPew() { sfxTone(660, 0.08, 'square', 0.035); }
function sfxRing() { sfxTone(880, 0.12, 'triangle', 0.12); setTimeout(() => sfxTone(1320, 0.18, 'triangle', 0.1), 90); }

/* =====================================================================
   UI refs & helpers
   ===================================================================== */
const $ = id => document.getElementById(id);
const titleEl = $('title'), selectEl = $('select'), hudEl = $('hud'), pauseEl = $('pause'), fadeEl = $('fade');
const msgEl = $('msg');
let msgTimer = 0;
function showMsg(text, dur = 1.8) { msgEl.textContent = text; msgEl.classList.add('on'); msgTimer = dur; }

function fadeSwitch(fn) {
  fadeEl.classList.add('on');
  setTimeout(() => { fn(); requestAnimationFrame(() => fadeEl.classList.remove('on')); }, 330);
}

/* =====================================================================
   STATE SWITCHES
   ===================================================================== */
function enterTitle() {
  state = 'title'; titleT = 0;
  titleEl.classList.remove('hide'); selectEl.classList.add('hide'); hudEl.classList.add('hide'); pauseEl.classList.add('hide');
  playerModels.forEach(m => m.group.visible = false);
  showModels.forEach((m, i) => m.group.visible = i === craftIdx);
  cockpitFrame.visible = false;
  selectShadow.visible = false;
  look.yaw = 0; look.pitch = 0; look.dragging = false; look.src = null; look.id = null;
  snapTime('day');
}
function enterSelect() {
  state = 'select'; selectT = 0; showcaseLerp = 1; prevCraft = craftIdx;
  titleEl.classList.add('hide'); selectEl.classList.remove('hide'); hudEl.classList.add('hide'); pauseEl.classList.add('hide');
  playerModels.forEach(m => m.group.visible = false);
  showModels.forEach((m, i) => m.group.visible = i === craftIdx);
  cockpitFrame.visible = false;
  snapTime('day');
  updateSelectUI();
}
function selectCraft(i) {
  if (i === craftIdx) return;
  prevCraft = craftIdx; craftIdx = i; showcaseLerp = 0;
  showModels.forEach((m, k) => m.group.visible = k === i);
  showcaseRot = 0;
  updateSelectUI();
}
function updateSelectUI() {
  const s = SPECS[craftIdx];
  $('s-name').textContent = s.name;
  $('s-desc').textContent = s.desc;
  $('st-speed').style.width = s.stats[0] + '%';
  $('st-agi').style.width = s.stats[1] + '%';
  $('st-bst').style.width = s.stats[2] + '%';
  document.querySelectorAll('#s-tabs button').forEach(b => b.classList.toggle('on', +b.dataset.craft === craftIdx));
}
function startFlight() {
  state = 'play'; flightTime = 0;
  titleEl.classList.add('hide'); selectEl.classList.add('hide'); pauseEl.classList.add('hide'); hudEl.classList.remove('hide');
  showModels.forEach(m => m.group.visible = false);
  selectShadow.visible = false;
  ac.spec = SPECS[craftIdx];
  playerModels.forEach((m, i) => m.group.visible = i === craftIdx);
  // spawn at runway threshold facing east
  ac.pos.set(AX - 640, GROUND_Y + 8, AZ); ac.pitch = 0; ac.yaw = -Math.PI / 2; ac.roll = 0;
  ac.speed = 58; ac.throttle = 0.62; ac.inPitch = 0; ac.inBank = 0; ac.boost = 0; ac.rings = 0; ac.hitCd = 0;
  _e1.set(0, ac.yaw, 0, 'YXZ'); ac.quat.setFromEuler(_e1);
  // reset rings
  rings.forEach((r, i) => { r.got = false; r.mesh.visible = true; r.mesh.scale.setScalar(1); });
  $('h-ring').textContent = '0';
  mode = 0; updateModeUI();
  setCockpitCraft(craftIdx);
  look.yaw = 0; look.pitch = 0; look.dragging = false; look.src = null; look.id = null; look.lastMove = 0;
  chaseInit = false;
  // camera fly-in transition from selection view to chase
  camFrom.pos.copy(camera.position); camFrom.quat.copy(camera.quaternion); camFrom.fov = camera.fov;
  transT = 0; transDur = 1.8;
  initAudio();
  sfxTone(520, 0.15, 'triangle', 0.08);
}
function togglePause(force) {
  if (state === 'play' && force !== false) { state = 'pause'; pauseEl.classList.remove('hide'); }
  else if (state === 'pause' && force !== true) { state = 'play'; pauseEl.classList.add('hide'); }
}
function cycleTime() {
  const order = ['day', 'sunset', 'sunrise'];
  const next = order[(order.indexOf(curTime.key) + 1) % order.length];
  curTime.key = next;
  document.querySelectorAll('#time-seg button').forEach(b => b.classList.toggle('on', b.dataset.time === next));
  showMsg(TIMES[next].label, 1.2);
}
function setTime(key) { if (TIMES[key]) { curTime.key = key; document.querySelectorAll('#time-seg button').forEach(b => b.classList.toggle('on', b.dataset.time === key)); } }
function setMode(m) {
  if (m === mode) return;
  mode = m;
  look.yaw = 0; look.pitch = 0; look.dragging = false; look.src = null; look.id = null;
  camFrom.pos.copy(camera.position); camFrom.quat.copy(camera.quaternion); camFrom.fov = camera.fov;
  transT = 0; transDur = m === 1 ? 1.35 : 1.25;
  chaseInit = false;
  updateModeUI();
}
function updateModeUI() {
  $('cam-label').textContent = MODE_NAMES[mode];
  const ck = mode === 1;
  document.body.classList.toggle('ck', ck);   // cockpit mode: lift #actions above the 6-pack dashboard panel
  $('cockpit-hud').classList.add('hide');   // replaced by the analog six-pack panel in 3D
  $('cross').classList.toggle('hide', !ck);
  $('compass').classList.toggle('hide', !ck);
}
function cycleCraft() {
  craftIdx = (craftIdx + 1) % SPECS.length;
  ac.spec = SPECS[craftIdx];
  playerModels.forEach((m, i) => m.group.visible = i === craftIdx);
  setCockpitCraft(craftIdx);
  ac.speed = clamp(ac.speed, ac.spec.min, ac.spec.max);
  showMsg(ac.spec.name, 1.4);
}
function resetOnRunway() {
  ac.pos.set(AX - 640, GROUND_Y + 8, AZ); ac.pitch = 0; ac.yaw = -Math.PI / 2; ac.roll = 0;
  ac.speed = 58; ac.throttle = 0.62; ac.boost = 0; ac.inPitch = 0; ac.inBank = 0; chaseInit = false;
  _e1.set(0, ac.yaw, 0, 'YXZ'); ac.quat.setFromEuler(_e1);
}

/* =====================================================================
   INPUT
   ===================================================================== */
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar'].includes(k)) e.preventDefault();
  if (k === 'ArrowUp') keys.up = true;
  else if (k === 'ArrowDown') keys.down = true;
  else if (k === 'ArrowLeft') keys.left = true;
  else if (k === 'ArrowRight') keys.right = true;
  else if (k === 'w' || k === 'W') keys.thrUp = true;
  else if (k === 's' || k === 'S') keys.thrDown = true;
  else if (k === 'a' || k === 'A') keys.left = true;
  else if (k === 'd' || k === 'D') keys.right = true;
  else if (k === 'Shift') keys.boost = true;
  else if (k === ' ') keys.fire = true;
  else if (e.repeat) return;
  else if (k === 'c' || k === 'C') { if (state === 'play') setMode((mode + 1) % 3); }
  else if (k === 't' || k === 'T') cycleTime();
  else if (k === 'n' || k === 'N') { if (state === 'play') cycleCraft(); }
  else if (k === 'p' || k === 'P' || k === 'Escape') { if (state === 'play' || state === 'pause') togglePause(); }
  else if (k === 'Enter') {
    if (state === 'title') enterSelect(); else if (state === 'select') startFlight(); else if (state === 'pause') togglePause();
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'ArrowUp') keys.up = false;
  else if (k === 'ArrowDown') keys.down = false;
  else if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
  else if (k === 'w' || k === 'W') keys.thrUp = false;
  else if (k === 's' || k === 'S') keys.thrDown = false;
  else if (k === 'Shift') keys.boost = false;
  else if (k === ' ') keys.fire = false;
});

/* joystick */
const stickEl = $('stick'), stickKnob = $('stick-knob');
function stickMove(e) {
  const r = stickEl.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = (e.clientX - cx) / (r.width * 0.42), dy = (e.clientY - cy) / (r.height * 0.42);
  dx = clamp(dx, -1, 1); dy = clamp(dy, -1, 1);
  touch.sx = dx; touch.sy = dy; touch.stickActive = true;
  stickKnob.style.transform = `translate(${dx * r.width * 0.24}px, ${dy * r.height * 0.24}px)`;
}
stickEl.addEventListener('pointerdown', (e) => { stickEl.setPointerCapture(e.pointerId); stickMove(e); e.preventDefault(); });
stickEl.addEventListener('pointermove', (e) => { if (touch.stickActive) stickMove(e); });
const stickEnd = () => { touch.stickActive = false; touch.sx = 0; touch.sy = 0; stickKnob.style.transform = ''; };
stickEl.addEventListener('pointerup', stickEnd); stickEl.addEventListener('pointercancel', stickEnd);

/* throttle drag */
const thrEl = $('throttle');
let thrDrag = false;
function thrMove(e) {
  const r = thrEl.getBoundingClientRect();
  const t = 1 - clamp((e.clientY - r.top - 10) / (r.height - 20), 0, 1);
  touch.thr = t; ac.throttle = t;
}
thrEl.addEventListener('pointerdown', (e) => { thrDrag = true; thrEl.setPointerCapture(e.pointerId); thrMove(e); e.preventDefault(); });
thrEl.addEventListener('pointermove', (e) => { if (thrDrag) thrMove(e); });
thrEl.addEventListener('pointerup', () => { thrDrag = false; });
thrEl.addEventListener('pointercancel', () => { thrDrag = false; });

/* HUD buttons */
document.querySelectorAll('[data-act]').forEach(btn => {
  const act = btn.dataset.act;
  if (act === 'boost' || act === 'fire') {
    btn.addEventListener('pointerdown', (e) => { e.preventDefault(); touch[act] = true; btn.classList.add('on'); if (act === 'fire') keys.fire = true; });
    const off = () => { touch[act] = false; btn.classList.remove('on'); if (act === 'fire') keys.fire = false; };
    btn.addEventListener('pointerup', off); btn.addEventListener('pointerleave', off); btn.addEventListener('pointercancel', off);
  } else {
    btn.addEventListener('click', () => {
      if (act === 'cam') setMode((mode + 1) % 3);
      else if (act === 'craft') cycleCraft();
      else if (act === 'pause') togglePause();
    });
  }
});
document.querySelectorAll('#time-seg button').forEach(b => b.addEventListener('click', () => setTime(b.dataset.time)));

/* title / select buttons */
$('to-select').addEventListener('click', () => { initAudio(); fadeSwitch(enterSelect); });
$('back-title').addEventListener('click', () => fadeSwitch(enterTitle));
$('takeoff').addEventListener('click', () => { initAudio(); fadeSwitch(startFlight); });
document.querySelectorAll('#s-tabs button').forEach(b => b.addEventListener('click', () => selectCraft(+b.dataset.craft)));
$('resume').addEventListener('click', () => togglePause(false));
$('to-select2').addEventListener('click', () => { pauseEl.classList.add('hide'); fadeSwitch(enterSelect); });

/* =====================================================================
   DRAG INPUT — 쇼케이스 턴테이블 회전 / 비행 자유 시점(free-look)
   · 마우스·펜   : Pointer Events (window 레벨)
   · 손가락 터치 : Touch Events (passive:false + preventDefault)
     → Android WebView/Chrome 이 스크롤·풀투리프레시 제스처로 가져가
       pointercancel 을 쏘아도 끊기지 않는다. HUD 컨트롤(버튼·조이스틱·쓰로틀)만 제외.
   ===================================================================== */
const CONTROL_SEL = 'button, a, input, #stick, #throttle';
function isControlTarget(t) { return !!(t && t.closest && t.closest(CONTROL_SEL)); }
/* 자유 시점 시작 조건: 비행 중(3인칭 추적·1인칭 조종석)이고, 터치가 실제 canvas에 닿은 경우뿐.
   HUD의 상태 라벨·링정보·컴퍼스·조준선은 pointer-events:none이라 target 자체가 canvas로 빠진다.
   (= 셋째 줄: 컨트롤(버튼·스틱·스로틀) 위에서 시작한 손가락만 제외) */
function canFreeLook(target) { return state === 'play' && mode !== 2 && (target === canvas || !isControlTarget(target)); }

function lookStart(x, y, src, id, sens) {
  const now = performance.now();
  if (now - look.lastTap < 320) { look.yaw = 0; look.pitch = 0; look.lastMove = 0; look.lastTap = 0; } // double-tap = recenter
  else look.lastTap = now;
  look.dragging = true; look.src = src; look.id = id; look.sens = sens;
  look.hold = src === 'touch' ? 3000 : 2200;   // 손가락은 손 뗀 뒤 3초까지 시점 유지
  look.lastX = x; look.lastY = y; look.lastMove = now;
}
function lookMove(x, y) {
  const dx = x - look.lastX, dy = y - look.lastY;
  look.lastX = x; look.lastY = y;
  const k = look.sens || 1;
  look.yaw = clamp(look.yaw - dx * 0.0052 * k, -1.95, 1.95);
  look.pitch = clamp(look.pitch - dy * 0.0042 * k, -1.0, 1.0);
  look.lastMove = performance.now();
}
function lookEnd() {
  if (look.dragging) { look.dragging = false; look.src = null; look.id = null; look.lastMove = performance.now(); }
}

/* --- 마우스 / 펜: Pointer Events --- */
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;                 // 손가락은 아래 Touch Events 경로에서 처리
  if (state === 'select') { if (!isControlTarget(e.target)) { dragging = true; lastPX = e.clientX; } return; }
  if (!canFreeLook(e.target) || look.dragging) return;
  lookStart(e.clientX, e.clientY, 'pointer', e.pointerId, 1);
  try { e.target.setPointerCapture && e.target.setPointerCapture(e.pointerId); } catch (_) { }
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  if (dragging && state === 'select') { showcaseDrag += (e.clientX - lastPX) * 0.01; lastPX = e.clientX; return; }
  if (look.src === 'pointer' && e.pointerId === look.id) lookMove(e.clientX, e.clientY);
});
const ptrEnd = (e) => {
  if (e.pointerType === 'touch') return;
  if (dragging) dragging = false;
  if (look.src === 'pointer' && (look.id === null || e.pointerId === look.id)) lookEnd();
};
window.addEventListener('pointerup', ptrEnd);
window.addEventListener('pointercancel', ptrEnd);

/* --- 손가락 터치: Touch Events (제스처 가로채기 차단 + pointercancel과 무관하게 동작) --- */
let showTouchId = null, showTouchX = 0;
window.addEventListener('touchstart', (e) => {
  const t = e.changedTouches && e.changedTouches[0]; if (!t) return;
  if (state === 'select') {
    if (e.target === canvas) { showTouchId = t.identifier; showTouchX = t.clientX; if (e.cancelable) e.preventDefault(); }
    return;
  }
  if (state !== 'play' || mode === 2) return;
  if (e.target !== canvas && isControlTarget(e.target)) return;   // 조이스틱·쓰로틀·버튼은 각자 처리
  if (look.dragging) return;                             // 이미 다른 손가락으로 드래그 중
  // 손가락 감도 2.6x: 가로 120px 스와이프 ≈ 93° (시원하게 한 번에 돌아감)
  lookStart(t.clientX, t.clientY, 'touch', t.identifier, 2.6);
  if (e.cancelable) e.preventDefault();                  // 스크롤·풀투리프레시·더블탭 줌 가로채기 방지
}, { passive: false });
window.addEventListener('touchmove', (e) => {
  if (state === 'select' && showTouchId !== null) {
    for (const t of e.changedTouches) if (t.identifier === showTouchId) { showcaseDrag += (t.clientX - showTouchX) * 0.01; showTouchX = t.clientX; }
    if (e.cancelable) e.preventDefault();
    return;
  }
  if (look.src !== 'touch') return;
  let hit = false;
  for (const t of e.changedTouches) if (t.identifier === look.id) { lookMove(t.clientX, t.clientY); hit = true; }
  if (hit && e.cancelable) e.preventDefault();
}, { passive: false });
const touchEnd = (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === showTouchId) showTouchId = null;
    if (look.src === 'touch' && t.identifier === look.id) lookEnd();
  }
};
window.addEventListener('touchend', touchEnd, { passive: true });
window.addEventListener('touchcancel', touchEnd, { passive: true });

/* =====================================================================
   FLIGHT UPDATE
   ===================================================================== */
function updateFlight(dt) {
  const spec = ac.spec;
  flightTime += dt;
  // throttle
  const tIn = (keys.thrUp ? 1 : 0) - (keys.thrDown ? 1 : 0);
  if (tIn !== 0) ac.throttle = clamp(ac.throttle + tIn * 0.5 * dt, 0, 1);
  else if (touch.thr !== null && thrDrag) ac.throttle = touch.thr;
  const boosting = (keys.boost || touch.boost) && ac.throttle > 0.2;
  ac.boost = lerp(ac.boost, boosting ? 1 : 0, 1 - Math.exp(-dt * 4.5));
  const targetSpeed = (spec.min + (spec.max - spec.min) * ac.throttle) * (1 + (spec.boostMul - 1) * ac.boost);
  ac.speed = lerp(ac.speed, targetSpeed, 1 - Math.exp(-dt * 1.25));

  // inputs (▲/↑ = climb — never inverted)
  let pin = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
  let bin = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (touch.stickActive) { bin = touch.sx; pin = -touch.sy; }
  ac.inPitch = lerp(ac.inPitch, pin, 1 - Math.exp(-dt * 6.5));
  ac.inBank = lerp(ac.inBank, bin, 1 - Math.exp(-dt * 6.5));
  // roll
  const rollT = -ac.inBank * 0.92;
  ac.roll = lerp(ac.roll, rollT, 1 - Math.exp(-dt * spec.rollRate));
  // pitch + gentle auto-level
  ac.pitch += ac.inPitch * spec.pitchRate * dt * (0.72 + 0.45 * ac.speed / spec.max);
  if (Math.abs(ac.inPitch) < 0.05) ac.pitch -= ac.pitch * 0.4 * dt;
  ac.pitch = clamp(ac.pitch, -0.82, 0.92);
  // coordinated turn from bank
  ac.yaw += Math.sin(ac.roll) * spec.turnRate * dt * (0.55 + 0.45 * ac.throttle);

  _e1.set(ac.pitch, ac.yaw, ac.roll, 'YXZ');
  ac.quat.setFromEuler(_e1);
  // move
  _v1.set(0, 0, -1).applyQuaternion(ac.quat);
  ac.pos.addScaledVector(_v1, ac.speed * dt);

  // altitude limits 0–1200 m
  if (ac.pos.y < 5) { ac.pos.y = 5; ac.pitch = Math.max(ac.pitch, 0.06); }
  if (ac.pos.y > 1200) { ac.pos.y = 1200; ac.pitch = Math.min(ac.pitch, -0.08); }

  // terrain collision (soft bounce)
  const th = terrainH(ac.pos.x, ac.pos.z);
  if (ac.pos.y < th + 7) {
    if (ac.hitCd <= 0) { showMsg('⚠ 지형 충돌!', 1.2); ac.hitCd = 1.6; sfxTone(110, 0.3, 'sawtooth', 0.12); }
    ac.pos.y = th + 7; ac.pitch = Math.max(ac.pitch, 0.22);
  }
  ac.hitCd -= dt;

  // aircraft visual
  const pm = playerModels[craftIdx];
  pm.group.position.copy(ac.pos); pm.group.quaternion.copy(ac.quat);
  if (pm.prop) pm.prop.rotation.z += (4 + ac.speed * 0.05 + ac.throttle * 16) * dt;
  if (pm.propDisc) pm.propDisc.material.opacity = 0.06 + 0.14 * Math.min(1, ac.speed / 120);
  pm.flames.forEach((fl, i) => {
    const on = ac.boost > 0.04;
    fl.visible = on;
    if (on) { const s = 0.5 + ac.boost * 1.5 + Math.random() * 0.35; fl.scale.set(0.9 + Math.random() * 0.25, s, 0.9 + Math.random() * 0.25); fl.material.opacity = 0.55 + ac.boost * 0.35; }
  });

  // fire
  ac.fireCd -= dt;
  if (keys.fire || touch.fire) fireBolt();
  for (const b of bolts) {
    if (!b.visible) continue;
    b.userData.life -= dt;
    if (b.userData.life <= 0) { b.visible = false; continue; }
    b.position.addScaledVector(b.userData.vel, dt);
    b.scale.setScalar(b.scale.x * (1 - dt * 0.4));
  }

  // rings
  let nextIdx = -1;
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    if (r.got) continue;
    if (nextIdx < 0) nextIdx = i;
    const s = 1 + 0.07 * Math.sin(flightTime * 3 + i);
    r.mesh.scale.setScalar(s);
    if (r.pos.distanceToSquared(ac.pos) < 44 * 44) {
      r.got = true; r.mesh.visible = false; ac.rings++;
      $('h-ring').textContent = ac.rings;
      showMsg('✦ 링 통과!  ' + ac.rings + ' / ' + rings.length, 1.1);
      sfxRing();
    }
  }
  if (nextIdx >= 0) {
    const np = rings[nextIdx].pos;
    beam.position.copy(np); beam.visible = true;
    $('ring-dist').textContent = Math.round(np.distanceTo(ac.pos)) + ' m';
  } else { beam.visible = false; $('ring-dist').textContent = '완주 ✓'; }

  // audio engine hum
  if (audioCtx && engineOsc) {
    const f = 55 + ac.speed * 0.45 + ac.throttle * 55 + ac.boost * 40;
    engineOsc.frequency.setTargetAtTime(f, audioCtx.currentTime, 0.08);
    engineFilter.frequency.setTargetAtTime(240 + ac.throttle * 500 + ac.boost * 400, audioCtx.currentTime, 0.1);
    engineGain.gain.setTargetAtTime(0.028 + ac.throttle * 0.02, audioCtx.currentTime, 0.15);
  }
}

/* =====================================================================
   CAMERA
   ===================================================================== */
function desiredCamera(dt) {
  const q = ac.quat;
  if (mode === 0) {
    // 3rd person chase with spring lag and bank-following roll + free-look orbit around the aircraft
    const ly = look.yaw, lp = look.pitch;
    if (Math.abs(ly) < 0.0008 && Math.abs(lp) < 0.0008) {
      _v1.set(0, 4.4, 22.5).applyQuaternion(q).add(ac.pos);
    } else {
      const R = 22.9, el = clamp(0.193 + lp * 0.85, 0.012, 1.25), ce = Math.cos(el);
      _v1.set(Math.sin(ly) * ce * R, Math.sin(el) * R, Math.cos(ly) * ce * R).applyQuaternion(q).add(ac.pos);
    }
    if (!chaseInit) { chasePos.copy(_v1); chaseLook.copy(ac.pos); chaseInit = true; }
    const lag = (Math.abs(ly) + Math.abs(lp) > 0.0008) ? 9.0 : 3.4;
    chasePos.lerp(_v1, 1 - Math.exp(-dt * lag));
    // never dip below the terrain while orbiting
    const floorY = terrainH(chasePos.x, chasePos.z) + 3.5;
    if (chasePos.y < floorY) chasePos.y = floorY;
    // look target: ahead of the aircraft, easing onto it when orbiting round to the side
    const ahead = 30 * Math.max(0.12, Math.cos(clamp(ly, -1.5, 1.5)));
    _v2.set(0, 1.9, -ahead).applyQuaternion(q).add(ac.pos);
    chaseLook.lerp(_v2, 1 - Math.exp(-dt * 4.6));
    _v3.set(0, 1, 0).lerp(_v1.set(0, 1, 0).applyQuaternion(q), 0.42).normalize();
    _m1.lookAt(chasePos, chaseLook, _v3);
    desiredPos.copy(chasePos); desiredQuat.setFromRotationMatrix(_m1);
    desiredFov = 66 + ac.boost * 11 + (ac.speed - ac.spec.min) / (ac.spec.max - ac.spec.min) * 4;
  } else if (mode === 1) {
    // cockpit + head-look (yaw / pitch offsets from the aircraft frame)
    desiredPos.set(ac.spec.cockpit[0], ac.spec.cockpit[1], ac.spec.cockpit[2]).applyQuaternion(q).add(ac.pos);
    if (Math.abs(look.yaw) > 0.0005 || Math.abs(look.pitch) > 0.0005) {
      _q1.setFromEuler(_e1.set(look.pitch, look.yaw, 0, 'YXZ'));
      desiredQuat.copy(q).multiply(_q1);
    } else desiredQuat.copy(q);
    desiredFov = 78 + ac.boost * 5;
  } else {
    // cinematic wide orbit
    cineAng += dt * 0.17;
    const r = 34;
    _v1.set(Math.sin(cineAng) * r, 7 + Math.sin(cineAng * 0.63) * 4.5, Math.cos(cineAng) * r).applyQuaternion(q).add(ac.pos);
    _m1.lookAt(_v1, ac.pos, _v2.set(0, 1, 0));
    desiredPos.copy(_v1); desiredQuat.setFromRotationMatrix(_m1);
    desiredFov = 50;
  }
}

function updateCamera(dt) {
  if (state === 'title') {
    // sea-level coastal vista from the south-west, looking north-east at Halla & its crater lake
    titleT += dt;
    const cx = -3950 + Math.sin(titleT * 0.045) * 140, cy = 735 + Math.sin(titleT * 0.11) * 12, cz = 3600 - titleT * 4;
    camera.position.set(cx, cy, cz);
    _m1.lookAt(camera.position, _v1.set(-850, 610, 60), _v2.set(0, 1, 0));
    camera.quaternion.setFromRotationMatrix(_m1);
    if (Math.abs(camera.fov - 46) > 0.01) { camera.fov = 46; camera.updateProjectionMatrix(); }
    // flyby aircraft across the foreground
    const vd = _v1.set(-850, 610, 60).sub(camera.position).normalize();
    const rv = _v2.set(-vd.z, 0, vd.x).normalize();
    const s = ((titleT * 80 + 640) % 1280) - 640;
    const sm = showModels[craftIdx];
    sm.group.position.copy(camera.position).addScaledVector(vd, 235).addScaledVector(rv, s);
    sm.group.position.y = camera.position.y - 35 + Math.sin(titleT * 0.8) * 2;
    const yy = Math.atan2(-rv.x, -rv.z);
    _e1.set(0.02, yy, -0.16 + Math.sin(titleT * 0.5) * 0.06, 'YXZ');
    sm.group.quaternion.setFromEuler(_e1);
    if (sm.prop) sm.prop.rotation.z += dt * 18;
    if (sm.propDisc) sm.propDisc.material.opacity = 0.18;
    sm.flames.forEach(fl => { fl.visible = false; });
    return;
  }
  if (state === 'select') {
    selectT += dt;
    showcaseRot += dt * 0.42;
    // showcase pad on the runway — tyres planted on the asphalt, camera low to the south
    const bx = AX + 80, bz = AZ;
    const gy = GROUND_Y + 0.36;   // runway surface (airport y 16 + strip 0.35 + hair)
    const camX = bx - 11.5 + Math.sin(selectT * 0.25) * 2.2, camY = gy + 2.75 + Math.sin(selectT * 0.33) * 0.22, camZ = bz + 30;
    camera.position.set(camX, camY, camZ);
    _m1.lookAt(camera.position, _v1.set(bx + 1.2, gy + 2.7, bz), _v2.set(0, 1, 0));
    camera.quaternion.setFromRotationMatrix(_m1);
    if (Math.abs(camera.fov - 44) > 0.01) { camera.fov = 44; camera.updateProjectionMatrix(); }
    // turntable (no hover bob — only the short drop-in when switching craft)
    const sm = showModels[craftIdx];
    showcaseLerp = Math.min(1, showcaseLerp + dt * 2.4);
    const e = 1 - Math.pow(1 - showcaseLerp, 3);
    const yaw = showcaseRot + showcaseDrag + (1 - e) * 1.4 + 1.15;
    sm.group.position.set(bx, gy + sm.ground + (1 - e) * 26, bz);
    sm.group.rotation.set(0, yaw, 0);
    sm.group.scale.setScalar(0.94 + 0.06 * e);
    // soft contact shadow under the wheels
    const sh = sm.shadow || [14, 12];
    selectShadow.visible = true;
    selectShadow.position.set(bx, gy + 0.07, bz);
    selectShadow.rotation.set(-Math.PI / 2, 0, yaw);
    selectShadow.scale.set(sh[0] * (0.72 + 0.28 * e), sh[1] * (0.72 + 0.28 * e), 1);
    selectShadow.material.opacity = 0.78 * e;
    if (sm.prop) sm.prop.rotation.z += dt * (10 + Math.sin(selectT) * 2);
    if (sm.propDisc) sm.propDisc.material.opacity = 0.16;
    sm.flames.forEach(fl => { fl.visible = craftIdx === 2; if (fl.visible) { fl.scale.set(1, 0.7 + Math.random() * 0.3, 1); fl.material.opacity = 0.6; } });
    return;
  }

  if (state !== 'play') return; // paused: keep camera

  // free-look auto recenter: 3.0 s after the finger leaves the screen (2.2 s for mouse)
  if (!look.dragging && (Math.abs(look.yaw) > 0.0004 || Math.abs(look.pitch) > 0.0004) && performance.now() - look.lastMove > (look.hold || 2200)) {
    const k = 1 - Math.exp(-dt * 4.0);
    look.yaw = lerp(look.yaw, 0, k); look.pitch = lerp(look.pitch, 0, k);
  }
  desiredCamera(dt);
  if (transT < 1) {
    transT = Math.min(1, transT + dt / transDur);
    const b = transT < 0.5 ? 4 * transT * transT * transT : 1 - Math.pow(-2 * transT + 2, 3) / 2;
    camera.position.copy(camFrom.pos).lerp(desiredPos, b);
    camera.quaternion.copy(camFrom.quat).slerp(desiredQuat, b);
    camera.fov = lerp(camFrom.fov, desiredFov, b);
    camera.updateProjectionMatrix();
    // hide plane only near the end of zoom-in to cockpit; canopy appears with it
    playerModels[craftIdx].group.visible = !(mode === 1 && transT > 0.70);
    cockpitFrame.visible = mode === 1 && transT > 0.70;
  } else {
    if (mode === 0) {
      camera.position.copy(desiredPos); camera.quaternion.copy(desiredQuat);
      if (Math.abs(camera.fov - desiredFov) > 0.01) { camera.fov = lerp(camera.fov, desiredFov, 1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
    } else if (mode === 1) {
      camera.position.copy(desiredPos); camera.quaternion.copy(desiredQuat);
      if (Math.abs(camera.fov - desiredFov) > 0.01) { camera.fov = lerp(camera.fov, desiredFov, 1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
    } else {
      camera.position.copy(desiredPos); camera.quaternion.copy(desiredQuat);
      if (Math.abs(camera.fov - 50) > 0.01) { camera.fov = lerp(camera.fov, 50, 1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
    }
    // visibility
    playerModels[craftIdx].group.visible = mode !== 1;
    cockpitFrame.visible = mode === 1;
  }
}

/* =====================================================================
   WORLD ANIMATION (always)
   ===================================================================== */
let worldT = 0;
function updateWorld(dt) {
  worldT += dt;
  waterUniforms.uTime.value = worldT;
  if (ck.prop && ck.prop.visible) ck.prop.rotation.z = worldT * 24;
  // sky & sun follow camera
  sky.position.copy(camera.position);
  sunSprite.position.copy(camera.position).addScaledVector(curTime.sunDir, 40000);
  // turbines
  for (let i = 0; i < turbineRotors.length; i++) turbineRotors[i].rotation.z += dt * turbineRotors[i].userData.spd;
  // light beams
  for (let i = 0; i < lightBeams.length; i++) lightBeams[i].rotation.y += dt * 0.8;
  // balloons bob
  for (const b of balloons) b.position.y = b.userData.baseY + Math.sin(worldT * 0.6 + b.userData.ph) * 4;
  // airships circle
  for (const a of airships) {
    const u = a.userData; const ang = worldT * u.w + u.ph;
    const x = u.cx + Math.cos(ang) * u.R, z = u.cz + Math.sin(ang) * u.R;
    a.position.set(x, u.alt + Math.sin(worldT * 0.3 + u.ph) * 8, z);
    const sgn = Math.sign(u.w);
    const dx = -Math.sin(ang) * sgn, dz = Math.cos(ang) * sgn;
    a.rotation.y = Math.atan2(-dx, -dz);
  }
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) msgEl.classList.remove('on'); }
}

/* =====================================================================
   HUD UPDATE (throttled)
   ===================================================================== */
let hudAcc = 0;
const CIRC = 2 * Math.PI * 42;
function setGauge(el, v) { el.style.strokeDasharray = `${clamp(v, 0, 1) * CIRC} ${CIRC}`; }
function updateHUD(dt) {
  hudAcc += dt; if (hudAcc < 0.08) return; hudAcc = 0;
  const kmh = Math.round(ac.speed * 3.6), alt = Math.round(ac.pos.y);
  $('h-speed').textContent = kmh;
  $('h-alt').textContent = alt;
  $('thr-fill').style.height = (ac.throttle * 100).toFixed(1) + '%';
  $('thr-knob').style.bottom = `calc(${(ac.throttle * 100).toFixed(1)}% - 3px)`;
  // heading
  _v1.set(0, 0, -1).applyQuaternion(ac.quat);
  let hdg = Math.atan2(_v1.x, -_v1.z) * 180 / Math.PI; if (hdg < 0) hdg += 360;
  const card = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(hdg / 45) % 8];
  $('compass').textContent = `HDG ${String(Math.round(hdg)).padStart(3, '0')}° ${card}`;
  if (mode === 1) {
    $('g-spd-v').textContent = kmh;
    $('g-alt-v').textContent = alt;
    $('g-hdg-v').textContent = Math.round(hdg);
    $('g-thr-v').textContent = Math.round(ac.throttle * 100);
    setGauge($('g-spd'), (ac.speed - 40) / 320);
    setGauge($('g-alt'), ac.pos.y / 1200);
    setGauge($('g-hdg'), hdg / 360);
    setGauge($('g-thr'), ac.throttle);
    drawPanel();
  }
}

/* =====================================================================
   MAIN LOOP
   ===================================================================== */
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.0001, (now - lastT) / 1000));
  lastT = now;

  // time-of-day transition
  updateTime(dt);

  if (state === 'play') {
    updateFlight(dt);
    updateHUD(dt);
  }
  updateCamera(dt);
  updateWorld(dt);

  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  buildCockpit();
});

/* ---------------- boot ---------------- */
snapTime('day');
enterTitle();

/* ---------------- debug / capture API ---------------- */
window.__kf = {
  state: () => ({ state, mode, time: curTime.key, craft: craftIdx, pos: ac.pos.toArray().map(v => Math.round(v)), speed: Math.round(ac.speed), rings: ac.rings, fov: Math.round(camera.fov), pitch: +ac.pitch.toFixed(3), yaw: +ac.yaw.toFixed(3), roll: +ac.roll.toFixed(3), thr: +ac.throttle.toFixed(2), boost: +ac.boost.toFixed(2), alt: Math.round(ac.pos.y), trans: +transT.toFixed(2) }),
  toTitle: enterTitle, toSelect: enterSelect, takeoff: startFlight, setTime, selectCraft, setMode, cycleCraft, togglePause,
  snapTime,
  setTitleT: (v) => { titleT = v; },
  setSelectT: (v) => { selectT = v; showcaseRot = v * 0.42; showcaseDrag = 0; },
  setCraft: (i) => { craftIdx = (i % SPECS.length + SPECS.length) % SPECS.length; ac.spec = SPECS[craftIdx]; setCockpitCraft(craftIdx); playerModels.forEach((m, k) => m.group.visible = state === 'play' && k === craftIdx); showModels.forEach((m, k) => m.group.visible = state !== 'play' && k === craftIdx); },
  fov: (f) => { camera.fov = f; camera.updateProjectionMatrix(); },
  snapFov: () => { camera.fov = desiredFov; camera.updateProjectionMatrix(); },
  tp: (x, y, z, yaw, pitch, roll, thr, spd) => {
    ac.pos.set(x, y, z); ac.yaw = yaw; ac.pitch = pitch; ac.roll = roll;
    if (thr !== undefined) ac.throttle = thr;
    if (spd !== undefined) ac.speed = spd;
    _e1.set(ac.pitch, ac.yaw, ac.roll, 'YXZ'); ac.quat.setFromEuler(_e1);
    chaseInit = false; transT = 1; camera.fov = 66; camera.updateProjectionMatrix();
  },
  setCam: (x, y, z, tx, ty, tz, fov) => {
    camera.position.set(x, y, z); _m1.lookAt(camera.position, _v1.set(tx, ty, tz), _v2.set(0, 1, 0));
    camera.quaternion.setFromRotationMatrix(_m1); if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  },
  rotateShow: (r) => { showcaseDrag = r; },
  look: () => ({ yaw: +look.yaw.toFixed(3), pitch: +look.pitch.toFixed(3), dragging: look.dragging, src: look.src, hold: look.hold }),
  version: KF_VERSION,
  show: () => ({ rot: +showcaseRot.toFixed(3), drag: +showcaseDrag.toFixed(3) }),
  dbg: { scene, water, terrain, cloudMesh, camera, renderer, rings },
};
