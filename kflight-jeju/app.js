import * as THREE from './vendor/three.module.min.js';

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

const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0 });
const terrain = new THREE.Mesh(tGeo, terrainMat);
scene.add(terrain);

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
    float waveH(vec2 p, float t){
      return sin(p.x*0.016 + p.y*0.009 + t*1.1)*0.60
           + sin(p.y*0.021 - p.x*0.007 - t*0.9 + 1.3)*0.55
           + sin((p.x + p.y)*0.038 + t*1.7)*0.30
           + sin((p.x*0.8 - p.y)*0.061 - t*2.3)*0.18;
    }
    float ripH(vec2 p, float t){
      return sin(p.x*0.11 + t*2.1)*0.5 + sin(p.y*0.13 - t*1.8 + 1.0)*0.5
           + sin((p.x - p.y)*0.19 + t*2.7)*0.35;
    }
    void main(){
      float depth = max(terrainDepth(vWorld.xz), 0.0);
      float dist = length(cameraPosition - vWorld);
      float near = exp(-dist * 0.00055);
      float h0 = waveH(vWorld.xz, uTime);
      float hx = waveH(vWorld.xz + vec2(24.0, 0.0), uTime);
      float hz = waveH(vWorld.xz + vec2(0.0, 24.0), uTime);
      float amp = 1.25 * (0.16 + 0.84 * near) * (0.45 + 0.55 * smoothstep(0.0, 30.0, depth));
      vec3 N = normalize(vec3(-(hx - h0) * amp, 1.0, -(hz - h0) * amp));
      float r0 = ripH(vWorld.xz, uTime);
      float rx = ripH(vWorld.xz + vec2(5.0, 0.0), uTime);
      float rz = ripH(vWorld.xz + vec2(0.0, 5.0), uTime);
      vec3 Nf = normalize(vec3(-(rx - r0) * 0.85 * near, 1.0, -(rz - r0) * 0.85 * near));
      vec3 V = normalize(cameraPosition - vWorld);
      vec3 col = uShallow;
      col = mix(col, uMid, smoothstep(1.5, 24.0, depth));
      col = mix(col, uDeep, smoothstep(26.0, 100.0, depth));
      col *= 0.96 + 0.06 * h0 * (0.2 + 0.8 * near);
      float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
      vec3 sky = mix(uSkyHorizon, uSkyZenith, 0.4);
      col = mix(col, sky, clamp(fres * 0.32, 0.0, 1.0));
      vec3 L = normalize(uSunDir);
      vec3 Hv = normalize(L + V);
      float dn = max(dot(N, Hv), 0.0);
      float df = max(dot(Nf, Hv), 0.0);
      float spec = pow(df, 240.0) * 2.4 + pow(dn, 48.0) * 0.16 + pow(dn, 10.0) * 0.04;
      col += uSunColor * spec;
      // shoreline foam bands
      float fn = sin(depth * 0.9 - uTime * 2.2 + waveH(vWorld.xz * 0.6, uTime * 0.6) * 3.0);
      float foam = smoothstep(14.0, 1.0, depth) * smoothstep(0.15, 0.8, 0.5 + 0.5 * fn);
      foam += smoothstep(2.6, 0.0, depth) * 0.85;
      col = mix(col, uFoam, clamp(foam, 0.0, 1.0) * 0.85);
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
    zenith: [0.07, 0.30, 0.82], horizon: [0.62, 0.84, 1.0],
    fog: [0.66, 0.83, 0.97], fogD: 0.000044,
    sunDir: [0.42, 0.80, 0.42], sunColor: [1.0, 0.96, 0.86], sunInt: 3.2,
    hemiSky: [0.62, 0.80, 1.0], hemiGround: [0.36, 0.42, 0.30], hemiInt: 1.15,
    wShallow: [0.03, 0.95, 0.84], wMid: [0.02, 0.58, 0.78], wDeep: [0.015, 0.19, 0.50], foam: [1.0, 1.0, 1.0],
    cloud: [1.0, 1.0, 1.0], cloudEm: [0.84, 0.90, 1.0], exposure: 1.05, sunScale: 1.0, amb: 0.16,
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
  if (cloudMat) { cloudMat.color.copy(C.cloud); cloudMat.emissive.copy(C.cloudEm); }
}

/* ---------------- clouds (instanced 3D cumulus layer 560–950 m) ---------------- */
const cloudGeo = new THREE.SphereGeometry(1, 9, 7);
const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.62, transparent: false });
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
addCloud(-1900, 850, 1050, 1300, 200, 32);
addCloud(500, 740, -450, 1150, 175, 30);
addCloud(-3600, 700, 1500, 1200, 180, 30);
addCloud(2600, 820, 1300, 1250, 190, 30);
addCloud(5200, 760, -1900, 1250, 180, 30);
addCloud(7600, 720, -500, 1050, 160, 26);
addCloud(-6200, 760, 600, 1250, 190, 30);
addCloud(-800, 880, 3300, 1350, 200, 32);
addCloud(-1200, 820, 6800, 1300, 190, 30);
// random cloud field
for (let i = 0; i < 30; i++) {
  const ang = rng() * Math.PI * 2, rad = 1500 + rng() * 7800;
  const cx = CX + Math.cos(ang) * rad, cz = Math.sin(ang) * rad * 0.55;
  const cy = 630 + rng() * 290;
  addCloud(cx, cy, cz, 750 + rng() * 700, 125 + rng() * 100, 18 + Math.floor(rng() * 10));
}
const cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudData.length);
{
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < cloudData.length; i++) {
    const d = cloudData[i];
    const ry = rng() * Math.PI * 2; q.setFromEuler(new THREE.Euler(0, ry, 0));
    p.set(d[0], d[1], d[2]); s.set(d[3], d[4], d[3]);
    m.compose(p, q, s); cloudMesh.setMatrixAt(i, m);
    const v = 0.94 + rng() * 0.06; c.setRGB(v, v, v * 1.01); cloudMesh.setColorAt(i, c);
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
  cloudMesh.frustumCulled = false;
}
scene.add(cloudMesh);

/* ---------------- forests (instanced conifers) ---------------- */
const treeGeo = new THREE.ConeGeometry(1, 1, 6);
treeGeo.translate(0, 0.5, 0);
const treeMat = new THREE.MeshLambertMaterial({ color: 0x3a7346, emissive: 0x15291b, emissiveIntensity: 0.55 });
const treeList = [];
{
  let tries = 0;
  while (treeList.length < 3600 && tries < 60000) {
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
    const s = 12 + rng() * 12;
    treeList.push([x, h - 1, z, s, s * (2.0 + rng() * 1.1)]);
  }
}
const treeMesh = new THREE.InstancedMesh(treeGeo, treeMat, treeList.length);
{
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < treeList.length; i++) {
    const t = treeList[i];
    p.set(t[0], t[1], t[2]); s.set(t[3], t[4], t[3]);
    m.compose(p, q, s); treeMesh.setMatrixAt(i, m);
  }
  treeMesh.instanceMatrix.needsUpdate = true;
}
scene.add(treeMesh);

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
  const palettes = [['#e53935', '#ffffff'], ['#1e88e5', '#ffd400', '#ffffff'], ['#fb8c00', '#fff3c4'], ['#43a047', '#ffffff', '#e53935']];
  const spots = [
    [6850, 235, -880], [7250, 310, -1380], [6450, 190, -1500], [8780, 250, -1750], [8560, 330, -2100],
    [-1700, 420, 760], [-2050, 265, 2250], [5150, 290, -1380], [-2600, 250, -1850], [150, 350, 1500],
  ];
  const basketMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9 });
  for (let i = 0; i < spots.length; i++) {
    const [x, y, z] = spots[i];
    const g = new THREE.Group(); g.position.set(x, y, z);
    const env = new THREE.Mesh(new THREE.SphereGeometry(15, 14, 10), new THREE.MeshStandardMaterial({ map: stripeTex(palettes[i % palettes.length]), roughness: 0.8 }));
    env.scale.set(1, 1.18, 1); env.position.y = 14; g.add(env);
    const bk = new THREE.Mesh(new THREE.BoxGeometry(6, 5, 6), basketMat); bk.position.y = -7; g.add(bk);
    g.userData = { baseY: y, ph: i * 1.7 };
    balloons.push(g); scene.add(g);
  }
}

/* ---------------- advertising airships ---------------- */
const airships = [];
function makeBlimp(text, bg, fg, cx, cz, R, alt, w, ph, accent) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.4, metalness: 0.35 }));
  body.scale.set(16, 16, 44); g.add(body);
  const finMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 });
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 15, 20), finMat);
    const a = (i * Math.PI) / 2;
    fin.position.set(Math.cos(a) * 15, Math.sin(a) * 15, 30);
    fin.rotation.z = a + Math.PI / 2; g.add(fin);
  }
  const gond = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 22), new THREE.MeshStandardMaterial({ color: 0x2a303b, roughness: 0.6 })); gond.position.y = -18; g.add(gond);
  const tex = canvasTex(1024, 168, (c, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 10; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = fg; c.font = '900 96px "Noto Sans KR","Malgun Gothic",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 6);
  });
  const bmat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false });
  const bgeo = new THREE.PlaneGeometry(80, 13);
  const p1 = new THREE.Mesh(bgeo, bmat); p1.rotation.y = Math.PI / 2; p1.position.set(0.3, -27, 0); g.add(p1);
  const p2 = new THREE.Mesh(bgeo, bmat); p2.rotation.y = -Math.PI / 2; p2.position.set(-0.3, -27, 0); g.add(p2);
  // struts
  for (const sx of [-24, 24]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.6, 18, 0.6), finMat); st.position.set(0, -17, sx); st.scale.set(1, 1, 1); g.add(st);
  }
  g.userData = { cx, cz, R, alt, w, ph };
  airships.push(g); scene.add(g);
}
makeBlimp('제주 3D 비행', '#0d2b5e', '#ffe066', -900, 200, 3700, 430, 0.020, 0.6, 0x2a5fa8);
makeBlimp('지게차 정비 문의', '#ffd400', '#151515', 4300, -600, 2300, 360, -0.026, 2.1, 0xd4a900);
makeBlimp('광고 자리 문의', '#0b7a75', '#ffffff', -2500, 1300, 2100, 500, 0.024, 4.2, 0x0b7a75);
makeBlimp('하늘의 지게차 MK-1', '#b3261e', '#ffffff', 700, -700, 2900, 560, -0.019, 1.3, 0xb3261e);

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
  const bladeGeo = new THREE.BoxGeometry(0.3, 4.4, 0.1); bladeGeo.translate(0, 2.2, 0);
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(bladeGeo, MAT.dark); b.rotation.z = (i * Math.PI * 2) / 3; prop.add(b); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.5, 24), new THREE.MeshBasicMaterial({ color: 0xdde6f0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
  disc.position.z = -0.05; prop.add(disc);
  return { group: g, prop, propDisc: disc, flames: [] };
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
  return { group: g, prop, propDisc: disc, flames: [] };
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
  return { group: g, prop: null, propDisc: null, flames };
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

/* ---------------- cockpit canopy frame (attached to camera) ---------------- */
const cockpitFrame = new THREE.Group();
cockpitFrame.visible = false;
camera.add(cockpitFrame);
{
  const fm = new THREE.MeshBasicMaterial({ color: 0x3d4a5c });
  const fm2 = new THREE.MeshBasicMaterial({ color: 0x252e3b });
  // top arch
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.05, 0.09), fm); top.position.set(0, 0.54, -1.15); cockpitFrame.add(top);
  // side pillars
  for (const sx of [-0.82, 0.82]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 0.09), fm); pil.position.set(sx, 0.02, -1.15); pil.rotation.z = sx > 0 ? 0.16 : -0.16; cockpitFrame.add(pil);
  }
  // center divider (thin)
  const mid = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.52, 0.045), fm2); mid.position.set(0, 0.29, -1.16); cockpitFrame.add(mid);
  // glareshield / dashboard cowl
  const cowl = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.30, 0.85), fm2); cowl.position.set(0, -0.43, -0.95); cowl.rotation.x = 0.12; cockpitFrame.add(cowl);
  const cowlTop = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.045, 0.9), fm); cowlTop.position.set(0, -0.275, -0.95); cowlTop.rotation.x = 0.12; cockpitFrame.add(cowlTop);
  // subtle glass tint
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.9), new THREE.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.03, depthWrite: false, side: THREE.DoubleSide }));
  glass.position.set(0, 0.1, -1.3); cockpitFrame.add(glass);
}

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
  camFrom.pos.copy(camera.position); camFrom.quat.copy(camera.quaternion); camFrom.fov = camera.fov;
  transT = 0; transDur = m === 1 ? 1.35 : 1.25;
  chaseInit = false;
  updateModeUI();
}
function updateModeUI() {
  $('cam-label').textContent = MODE_NAMES[mode];
  const ck = mode === 1;
  $('cockpit-hud').classList.toggle('hide', !ck);
  $('cross').classList.toggle('hide', !ck);
  $('compass').classList.toggle('hide', !ck);
}
function cycleCraft() {
  craftIdx = (craftIdx + 1) % SPECS.length;
  ac.spec = SPECS[craftIdx];
  playerModels.forEach((m, i) => m.group.visible = i === craftIdx);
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

/* drag to rotate showcase (on canvas while in select) */
canvas.addEventListener('pointerdown', (e) => { if (state === 'select') { dragging = true; lastPX = e.clientX; } });
window.addEventListener('pointermove', (e) => { if (dragging && state === 'select') { showcaseDrag += (e.clientX - lastPX) * 0.01; lastPX = e.clientX; } });
window.addEventListener('pointerup', () => { dragging = false; });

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
    // 3rd person chase with spring lag and bank-following roll
    _v1.set(0, 4.4, 22.5).applyQuaternion(q).add(ac.pos);
    if (!chaseInit) { chasePos.copy(_v1); chaseLook.copy(ac.pos); chaseInit = true; }
    chasePos.lerp(_v1, 1 - Math.exp(-dt * 3.4));
    _v2.set(0, 1.9, -30).applyQuaternion(q).add(ac.pos);
    chaseLook.lerp(_v2, 1 - Math.exp(-dt * 4.6));
    _v3.set(0, 1, 0).lerp(_v1.set(0, 1, 0).applyQuaternion(q), 0.42).normalize();
    _m1.lookAt(chasePos, chaseLook, _v3);
    desiredPos.copy(chasePos); desiredQuat.setFromRotationMatrix(_m1);
    desiredFov = 66 + ac.boost * 11 + (ac.speed - ac.spec.min) / (ac.spec.max - ac.spec.min) * 4;
  } else if (mode === 1) {
    // cockpit
    desiredPos.set(ac.spec.cockpit[0], ac.spec.cockpit[1], ac.spec.cockpit[2]).applyQuaternion(q).add(ac.pos);
    desiredQuat.copy(q);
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
    // showcase pad on the runway, camera south of it looking north over the runway to the sea & sky
    const bx = AX + 80, by = GROUND_Y + 11, bz = AZ;
    const camX = bx - 13 + Math.sin(selectT * 0.25) * 3, camY = by + 3.2 + Math.sin(selectT * 0.33) * 0.8, camZ = AZ + 44;
    camera.position.set(camX, camY, camZ);
    _m1.lookAt(camera.position, _v1.set(bx + 2, by + 3.4, bz), _v2.set(0, 1, 0));
    camera.quaternion.setFromRotationMatrix(_m1);
    if (Math.abs(camera.fov - 44) > 0.01) { camera.fov = 44; camera.updateProjectionMatrix(); }
    // turntable
    const sm = showModels[craftIdx];
    showcaseLerp = Math.min(1, showcaseLerp + dt * 2.4);
    const e = 1 - Math.pow(1 - showcaseLerp, 3);
    sm.group.position.set(bx, by + 1.4 + Math.sin(selectT * 1.3) * 1.1 - (1 - e) * 30, bz);
    sm.group.rotation.set(0, showcaseRot + showcaseDrag + (1 - e) * 1.4 + 1.15, 0);
    sm.group.scale.setScalar(0.94 + 0.06 * e);
    if (sm.prop) sm.prop.rotation.z += dt * (10 + Math.sin(selectT) * 2);
    if (sm.propDisc) sm.propDisc.material.opacity = 0.16;
    sm.flames.forEach(fl => { fl.visible = craftIdx === 2; if (fl.visible) { fl.scale.set(1, 0.7 + Math.random() * 0.3, 1); fl.material.opacity = 0.6; } });
    return;
  }

  if (state !== 'play') return; // paused: keep camera

  desiredCamera(dt);
  if (transT < 1) {
    transT = Math.min(1, transT + dt / transDur);
    const b = transT < 0.5 ? 4 * transT * transT * transT : 1 - Math.pow(-2 * transT + 2, 3) / 2;
    camera.position.copy(camFrom.pos).lerp(desiredPos, b);
    camera.quaternion.copy(camFrom.quat).slerp(desiredQuat, b);
    camera.fov = lerp(camFrom.fov, desiredFov, b);
    camera.updateProjectionMatrix();
    // hide plane only near the end of zoom-in to cockpit
    playerModels[craftIdx].group.visible = !(mode === 1 && transT > 0.72);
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
});

/* ---------------- boot ---------------- */
snapTime('day');
enterTitle();

/* ---------------- debug / capture API ---------------- */
window.__kf = {
  state: () => ({ state, mode, time: curTime.key, craft: craftIdx, pos: ac.pos.toArray().map(v => Math.round(v)), speed: Math.round(ac.speed), rings: ac.rings, fov: Math.round(camera.fov), pitch: +ac.pitch.toFixed(3), yaw: +ac.yaw.toFixed(3), roll: +ac.roll.toFixed(3), thr: +ac.throttle.toFixed(2), boost: +ac.boost.toFixed(2), alt: Math.round(ac.pos.y) }),
  toTitle: enterTitle, toSelect: enterSelect, takeoff: startFlight, setTime, selectCraft, setMode, cycleCraft, togglePause,
  snapTime,
  setTitleT: (v) => { titleT = v; },
  setSelectT: (v) => { selectT = v; showcaseRot = v * 0.42; showcaseDrag = 0; },
  setCraft: (i) => { craftIdx = (i % SPECS.length + SPECS.length) % SPECS.length; ac.spec = SPECS[craftIdx]; playerModels.forEach((m, k) => m.group.visible = state === 'play' && k === craftIdx); showModels.forEach((m, k) => m.group.visible = state !== 'play' && k === craftIdx); },
  fov: (f) => { camera.fov = f; camera.updateProjectionMatrix(); },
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
  dbg: { scene, water, terrain, cloudMesh, camera, renderer, rings },
};
