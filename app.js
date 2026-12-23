import * as THREE from 'three';
import { INSIDE, LINKS, OPEN, SIDE, blocksOf, buildInterior } from './interiors.js';
// Campus coordinates are metres east (x) and north (y) of a point just south of the SSC; the 3D scene uses z = -y.
const $ = id => document.getElementById(id);
const touch = matchMedia('(pointer:coarse)').matches;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const V = (x, h, y) => new THREE.Vector3(x, h, -y);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const WORLD = { x0: -370, x1: 340, y0: -260, y1: 330 };
const BIG = { x0: -460, x1: 430, y0: -340, y1: 410 };

// door = where a route ends; label = height of the floating name
const PLACES = [
  { k: 'BIC', n: 'Berg Instructional Center', door: [142, 75], label: 15, t: 'COD’s first permanent building. Most general education classrooms are here, along with labs, workshops and faculty offices.' },
  { k: 'SRC', n: 'Student Resource Center', door: [-19, 47], label: 20, t: 'Home of the library, bookstore, tutoring and the academic support center. Opened in 1983.' },
  { k: 'SCC', n: 'Seaton Computing Center', door: [12, -48], label: 14, t: 'Computer classrooms plus networking and simulation labs. Built in 1990.' },
  { k: 'HSC', n: 'Health and Science Center', door: [-260, 134.5], label: 21, t: 'Science and health programs, with a simulation hospital, an operating room, a dental lab and imaging.' },
  { k: 'SSC', n: 'Student Services Center', door: [37.1, 117.4], label: 15, t: 'Admissions, registration, financial aid and counseling. It joins the SRC to the BIC.' },
  { k: 'Plaza', n: 'Fountain plaza', door: [142, 118], label: 14, t: 'The loop-and-spire sculpture fountain on the north side of the BIC.' },
  { k: 'Prairie', n: 'Russell R. Kirt Prairie', door: [-221, -100], label: 9, t: 'Restored tallgrass prairie with walking trails, right behind the HSC.' },
];
const STYLE = { // height in metres, facade
  BIC: { h: 10, f: 'bic', roof: '#d9dad5' }, SRC: { h: 15.5, f: 'src', roof: '#f1f2ee' }, SSC: { h: 9.6, f: 'ssc', roof: '#e6e7e2' },
  SCC: { h: 6.6, f: 'scc', roof: '#d5d3cb' }, HSC: { h: 13.5, f: 'hsc', roof: '#cfd6da' }, '': { h: 0, f: 'plain', roof: '#d3d1c8' },
};

/* ---------- renderer ---------- */
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: !touch, powerPreference: 'high-performance' }); }
catch (e) { $('load').textContent = 'This browser can’t show 3D graphics (WebGL is off). Try another browser or device.'; throw e; }
let dpr = Math.min(devicePixelRatio || 1, touch ? 1.5 : 2);
renderer.setPixelRatio(dpr);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, .3, 1600);
scene.fog = new THREE.Fog('#cfe3ee', 180, 780);
const hemi = new THREE.HemisphereLight('#dceeff', '#7f9160', 1.9), sun = new THREE.DirectionalLight('#fff1d6', 3.2);
sun.castShadow = true; sun.shadow.mapSize.setScalar(touch ? 1024 : 2048); sun.shadow.normalBias = .25; sun.shadow.bias = -.0004;
Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 1, far: 500 });
scene.add(hemi, sun, sun.target);
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < h ? 72 : 60; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

/* ---------- helpers ---------- */
// Pictures are drawn on a canvas, sent to the graphics chip and then let go: phones close a page that keeps both copies.
const drawn = new Set();
function tex(w, h, draw, rep = true, k = 1) { // k = share of the full size to keep
  const c = document.createElement('canvas'), redo = () => { c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const g = c.getContext('2d'); g.scale(c.width / w, c.height / h); draw(g, w, h); }; redo();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.onUpdate = () => { c.width = c.height = 0; }; drawn.add(redo); t.addEventListener('dispose', () => drawn.delete(redo));
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
$('view').addEventListener('webglcontextrestored', () => { for (const redo of drawn) redo(); renderer.shadowMap.needsUpdate = true; }); // the graphics chip was reset, for example while the phone slept
class Geo { // collects triangles that share one material
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  quad(a, b, c, d, n, uv, col) {
    for (const [v, t] of [[a, 0], [b, 1], [c, 2], [a, 0], [c, 2], [d, 3]]) {
      this.p.push(v.x, v.y, v.z); this.n.push(n.x, n.y, n.z); this.u.push(...(uv ? uv[t] : [0, 0])); this.c.push(col.r, col.g, col.b);
    }
  }
  add(g, col) { // any three geometry, already placed
    g = g.index ? g.toNonIndexed() : g; const P = g.attributes.position, N = g.attributes.normal; col = new THREE.Color(col);
    for (let i = 0; i < P.count; i++) { this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(N.getX(i), N.getY(i), N.getZ(i)); this.u.push(0, 0); this.c.push(col.r, col.g, col.b); }
  }
  box(x, h, y, w, t, d, col, ang = 0) { const g = new THREE.BoxGeometry(w, t, d); g.rotateY(ang); g.translate(x, h, -y); this.add(g, col); }
  mesh(mat, shadow = true) {
    const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('uv', f(this.u, 2)); g.setAttribute('color', f(this.c, 3));
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = shadow; scene.add(m); return m;
  }
}
const WHITE = new THREE.Color('#fff'), UP = new THREE.Vector3(0, 1, 0);
const area = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const shapeOf = rings => { const s = new THREE.Shape(rings[0].map(p => new THREE.Vector2(...p))); s.holes = rings.slice(1).map(r => new THREE.Path(r.map(p => new THREE.Vector2(...p)))); return s; };
const lift = (g, h = 0) => g.rotateX(-Math.PI / 2).translate(0, h, 0);

// Ground layers are painted in order with no depth, so they never flicker against each other.
let order = -50;
function flat(geo, opt) {
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ depthTest: false, depthWrite: false, ...opt }));
  m.renderOrder = order++; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m;
}
function ribbon(lines, w, g = new Geo()) {
  for (const L of lines) {
    let run = 0;
    for (let i = 0; i < L.length - 1; i++) {
      const [ax, ay] = L[i], [bx, by] = L[i + 1], d = Math.hypot(bx - ax, by - ay); if (d < .01) continue;
      const nx = -(by - ay) / d * w / 2, ny = (bx - ax) / d * w / 2;
      g.quad(V(ax - nx, 0, ay - ny), V(bx - nx, 0, by - ny), V(bx + nx, 0, by + ny), V(ax + nx, 0, ay + ny), UP, [[0, run / w], [0, (run + d) / w], [1, (run + d) / w], [1, run / w]], WHITE);
      run += d;
    }
    if (w > 1) for (const [x, y] of L) for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, b = a + Math.PI / 4, o = V(x, 0, y);
      g.quad(o, V(x + Math.cos(a) * w / 2, 0, y + Math.sin(a) * w / 2), V(x + Math.cos(b) * w / 2, 0, y + Math.sin(b) * w / 2), o, UP, null, WHITE);
    }
  }
  return g;
}
function geoOf(g) { const m = g.mesh(new THREE.MeshBasicMaterial(), false); scene.remove(m); return m.geometry; }

/* ---------- facades: one 24 m wide tile, full building height, with a matching night-lights tile ---------- */
function facade(kind, H) {
  const W = 1024, Hp = 512, m = Hp / H, sx = W / 24, lit = document.createElement('canvas'), lk = touch ? .5 : 1; lit.width = W * lk; lit.height = Hp * lk;
  const L = lit.getContext('2d'); L.scale(lk, lk); L.fillStyle = '#000'; L.fillRect(0, 0, W, Hp);
  const map = tex(W, Hp, g => {
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x * sx, Hp - (y + h) * m, w * sx, h * m); };
    const glass = (x, y, w, h, tint = ['#8fb9cf', '#3f6377'], p = .55) => {
      const a = g.createLinearGradient(0, Hp - (y + h) * m, 0, Hp - y * m); a.addColorStop(0, tint[0]); a.addColorStop(1, tint[1]);
      g.fillStyle = a; g.fillRect(x * sx, Hp - (y + h) * m, w * sx, h * m);
      g.fillStyle = '#ffffff1c'; g.beginPath(); g.moveTo(x * sx, Hp - y * m); g.lineTo((x + w * .45) * sx, Hp - (y + h) * m); g.lineTo((x + w * .75) * sx, Hp - (y + h) * m); g.lineTo((x + w * .3) * sx, Hp - y * m); g.fill();
      if (rnd() < p) { L.fillStyle = ['#ffd58a', '#ffe7b8', '#f6c56c'][rnd() * 3 | 0]; L.globalAlpha = .55 + rnd() * .45; L.fillRect(x * sx, Hp - (y + h) * m, w * sx, h * m); L.globalAlpha = 1; }
    };
    if (kind === 'bic' || kind === 'bicYard') { // white panels, orange base, amber band; the courtyards are nearly all glass
      const yard = kind === 'bicYard'; R(0, 0, 24, H, yard ? '#d98a26' : '#dcdbd4'); R(0, 0, 24, .35, '#a9a79d'); R(0, .35, 24, .95, '#d47d1f');
      if (yard) { for (const [y, h] of [[1.3, 2.4], [5.2, 2.7]]) { R(0, y - .1, 24, h + .2, '#eef0ee'); for (let i = 0; i < 10; i++) { glass(i * 2.4 + .06, y, 2.28, h * .66, ['#a9c9d3', '#5d8290'], .5); glass(i * 2.4 + .06, y + h * .7, 2.28, h * .3, ['#bcd8df', '#7ba0ac'], .3); } } R(0, 8, 24, H - 8, '#e9e8e2'); }
      else {
        for (const [x, w] of [[.3, 5], [6.6, 2.2], [9.4, 5.2], [15.6, 3], [19.2, 4.4]]) { R(x - .1, 1.35, w + .2, 2.3, '#f1f1ed'); const n = Math.round(w / 1.7) || 1; for (let i = 0; i < n; i++) { glass(x + i * w / n + .05, 1.45, w / n - .1, 1.45, ['#93b3bf', '#48616c'], .55); glass(x + i * w / n + .05, 3, w / n - .1, .55, ['#a9c5cf', '#6d8a95'], .3); } }
        R(0, 4, 24, 1.35, '#e6b455');
        for (const [x, w] of [[1.2, 3.4], [6.2, 5.4], [13, 2.2], [16.4, 6.4]]) { R(x - .1, 5.5, w + .2, 2.9, '#f1f1ed'); const n = Math.round(w / 1.7) || 1; for (let i = 0; i < n; i++) { glass(x + i * w / n + .05, 5.6, w / n - .1, 1.8, ['#93b7c6', '#4a6875'], .5); glass(x + i * w / n + .05, 7.5, w / n - .1, .8, ['#aecbd6', '#7394a1'], .3); } }
        for (let i = 0; i < 8; i++) R(i * 3, 1.3, .05, H, '#bdbcb4'); R(0, 8.55, 24, .05, '#bdbcb4');
      }
      R(0, H - .3, 24, .3, '#f2f2ee');
    } else if (kind === 'srcSouth') { // four floors of glass behind yellow sunshades
      R(0, 0, 24, H, '#e4e6e1'); for (let f = 0; f < 4; f++) for (let i = 0; i < 12; i++) { glass(i * 2 + .06, f * 3.7 + .2, 1.88, 2.2, ['#8fb3ad', '#3e5a57'], .7); glass(i * 2 + .06, f * 3.7 + 2.48, 1.88, 1.1, ['#c9d3b0', '#8d9a6c'], .7); }
      R(0, 14.8, 24, H, '#f2f2ee');
    } else if (kind === 'src') {
      R(0, 0, 24, H, '#eceeea');
      for (let i = 0; i < 12; i++) glass(i * 2 + .1, .3, 1.8, 3.6, ['#7fa7ba', '#304a57'], .7);
      R(0, 3.9, 24, 1, '#f7f7f3');
      for (const y of [4.9, 8.4]) { for (let i = 0; i < 12; i++) glass(i * 2 + .04, y, 1.92, 3.1, ['#7fb0cf', '#466f88'], .5); for (let s = 0; s < 4; s++) R(0, y + .5 + s * .75, 24, .16, '#d5dde0'); R(0, y + 3.1, 24, .4, '#c4ced1'); }
      R(0, 11.9, 24, H - 11.9, '#e3e7e6'); for (let i = 0; i < 6; i++) R(i * 4, 11.9, .06, H, '#c3c9c8');
    } else if (kind === 'ssc') { // terracotta panels
      R(0, 0, 24, H, '#c96a45'); for (let y = 0; y < H; y += 1.6) R(0, y, 24, .05, '#a9532f'); for (let i = 0; i < 8; i++) R(i * 3, 0, .05, H, '#a9532f');
      for (let b = 0; b < 4; b++) if (b % 2 === 0) for (let i = 0; i < 3; i++) glass(b * 6 + 1 + i * 1.5, 5.6, 1.42, 1.8, ['#a3c1cb', '#51707b']); for (let i = 0; i < 12; i++) glass(i * 2 + .1, .4, 1.8, 2.6, ['#7f9ca6', '#354a52']); R(0, 0, 24, .4, '#b9b2a4');
    } else if (kind === 'sscGlass') {
      R(0, 0, 24, H, '#eceeea'); for (let i = 0; i < 16; i++) { glass(i * 1.5 + .04, .5, 1.42, 3, ['#7fa5ae', '#2f4b54'], .7); glass(i * 1.5 + .04, 3.6, 1.42, 1.1, ['#9fc3c9', '#6b949d'], .4); glass(i * 1.5 + .04, 4.8, 1.42, 2.5, ['#8fc0cd', '#4a7f8f'], .6); glass(i * 1.5 + .04, 7.4, 1.42, 1.2, ['#b7d8df', '#86b1bd'], .3); }
      R(0, 0, 24, .5, '#a9a79d'); R(0, H - .95, 24, .95, '#c96a45');
    } else if (kind === 'scc') { // orange-red panels, a high strip of glass, white eaves
      for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) R(i * 3, j * .9, 3, .9, ['#cf4a24', '#d9572f', '#c2401d', '#de6238'][(i * 3 + j * 5) % 4]); R(0, 0, 24, .3, '#a39c90'); for (let j = 1; j < 3; j++) R(0, j * .9, 24, .04, '#96300f');
      R(0, 2.7, 24, H, '#f1f1ec'); for (let i = 0; i < 12; i++) { glass(i * 2 + .06, 2.8, 1.88, 1.1, ['#9cbac4', '#546f79'], .6); glass(i * 2 + .06, 4, 1.88, 1.6, ['#b5cfd8', '#7f9da8'], .5); } R(0, H - .8, 24, .8, '#f6f6f2');
    } else if (kind === 'sccTower') {
      R(0, 0, 24, H, '#eef0ed'); for (let i = 0; i < 16; i++) for (let y = 0; y < 4; y++) glass(i * 1.5 + .05, .2 + y * 2.7, 1.4, 2.5, ['#86a9ae', '#33505a'], .8); for (let y = 1; y < 4; y++) R(0, y * 2.7 - .02, 24, .2, '#dd9630');
    } else if (kind === 'hscDark') { // charcoal panels
      R(0, 0, 24, H, '#5b595b'); for (let y = 0; y < H; y += .9) R(0, y, 24, .05, '#474547'); for (let i = 0; i < 8; i++) R(i * 3, 0, .05, H, '#474547');
      for (const [x, w, y] of [[2, 14, 9], [2, 14, 5.2], [18, 4, 1.2], [4, 6, 1.2]]) for (let i = 0; i < w / 1.6 - .5; i++) glass(x + i * 1.6, y, 1.5, 1.9, ['#a5c4c8', '#54757c'], .6); R(0, H - .5, 24, .5, '#b9bcbd');
    } else if (kind === 'hscGlass') {
      R(0, 0, 24, H, '#2c3335'); for (let i = 0; i < 12; i++) for (let f = 0; f < 3; f++) { const y = .4 + f * 4; glass(i * 2 + .07, y, 1.86, 1, ['#6f979f', '#48707a'], .3); glass(i * 2 + .07, y + 1.1, 1.86, 1.9, ['#7fb0bd', '#35606c'], .7); glass(i * 2 + .07, y + 3.1, 1.86, .75, ['#8fbcc6', '#5d8a96'], .3); }
      R(0, 12.3, 24, H - 12.3, '#9fabb1');
    } else if (kind === 'hsc') {
      R(0, 0, 24, H, '#f1f2f1'); for (let f = 0; f < 3; f++) for (const [x, k] of [[.8, 0], [3.4, 1], [7.2, 0], [9.6, 1], [13.4, 0], [16.6, 1], [19, 0], [21.8, 1]]) { const q = x + (f % 2 ? .9 : 0), y = 1.1 + f * 4.1; R(q - .07, y - .07, 1.9, 2.3, '#33383a'); glass(q, y, .95, 2.16, ['#8fb0b6', '#3f5c63'], .6); if (k) R(q + 1, y, .78, 2.16, '#55585a'); else glass(q + 1, y, .78, 2.16, ['#8fb0b6', '#3f5c63'], .6); }
      for (let f = 1; f < 4; f++) R(0, f * 4.1 - .3, 24, .05, '#c5c8c8'); for (let i = 0; i < 12; i++) R(i * 2.4, 0, .04, H, '#d0d3d3'); R(0, 0, 24, .4, '#a9a79d'); R(0, H - .4, 24, .4, '#cfd3d4');
    } else { R(0, 0, 24, H, '#d6d1c4'); for (let b = 0; b < 4; b++) glass(b * 6 + 1, H * .3, 4, H * .3, ['#a7b7bd', '#7d9098'], .4); R(0, H - .6, 24, .6, '#c2bdb0'); }
  });
  const e = new THREE.CanvasTexture(lit); e.colorSpace = THREE.SRGBColorSpace; e.wrapS = e.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshLambertMaterial({ map, emissiveMap: e, emissive: '#fff', emissiveIntensity: 0 }); nightMats.push(mat); return mat;
}
const nightMats = [];

/* ---------- the raised walkway between the SCC, BIC and SRC ---------- */
const TH = 2.6, UH = 4.2, STEP = { x0: -13, x1: 1, x2: 5.6, y0: 44.2, y1: 51.2 }; // walkway height; the outdoor stairs up to SRC level 3
const DECK = [[2, -5.5], [8.85, -5.5], [8.85, -.3], [47.6, .25], [48, -2.3], [217, 2], [225, 2], [225, 9.8], [218.9, 9.72], [12.5, 4.65], [11.95, 51.5], [-44, 50.6], [-44, 29], [2, 29]];
const RAMPS = [[6.75, -46, 6.75, -5.5, 1.7], [-52, 47.2, -44, 47.2, 2.6], [-19, 15, 2, 18, 1.8], [54.95, -24, 54.2, -2.2, 1.9], [221.5, 22.2, 221.5, 9.8, 1.9], [221.6, -10, 221.6, 2, 1.9]]; // from the bottom to the top, half width
const inPoly = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
const onRamp = ([ax, ay, bx, by, w], x, y, e = 0) => { const d = Math.hypot(bx - ax, by - ay), t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / d, o = Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / d; return o <= w + e && t >= -e && t <= d + e ? Math.max(0, Math.min(1, t / d)) : -1; };
function groundAt(x, y) {
  if (x < -66 || x > 226 || y < -47 || y > 52) return 0;
  if (x > STEP.x0 && x < STEP.x2 && y > STEP.y0 && y < STEP.y1) return TH + UH * Math.min(1, (x - STEP.x0) / (STEP.x1 - STEP.x0));
  if (inPoly(DECK, x, y)) return TH; let h = 0; for (const r of RAMPS) { const t = onRamp(r, x, y); if (t > 0) h = Math.max(h, t * TH); } return h;
}
const nearDeck = (x, y, e = 2.4) => [[0, 0], [e, 0], [-e, 0], [0, e], [0, -e]].some(([a, b]) => groundAt(x + a, y + b) > 0);
const drape = (g, up = .05) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + groundAt(p.getX(i), -p.getZ(i)) + up); p.needsUpdate = true; return g; };
const dense = L => L.flatMap((p, i) => { if (!i) return [p]; const q = L[i - 1], n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 1.6) || 1; return groundAt(...p) + groundAt(...q) > 0 || nearDeck((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 9) ? Array.from({ length: n }, (_, k) => [q[0] + (p[0] - q[0]) * (k + 1) / n, q[1] + (p[1] - q[1]) * (k + 1) / n]) : [p]; });
function fixPaths() { // walk where the recording walks: up the ramps and round the outdoor stairs
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.6, has = (r, ...q) => q.every(o => r.p.some(p => near(p, o)));
  for (const r of D.roads) if (r.c === 'footway') {
    if (has(r, [8, -22], [4, 9], [10, 9])) r.p = [[6.75, -57.2], [6.75, -46], [6.75, -5.5], [6, 0], [6.5, 8], [10, 9]];
    else if (has(r, [70, -53], [8, -22], [-32, 4])) { const i = r.p.findIndex(p => near(p, [9, -52])), j = r.p.findIndex(p => near(p, [-32, 4])); r.p = [...r.p.slice(0, i), [9.7, -52], [9.7, -57.2], [6.75, -57.2], [2.4, -57.2], [1.6, -22], ...r.p.slice(j)]; }
    else if (has(r, [-32, 50], [8, 50])) { const i = r.p.findIndex(p => near(p, [-66, 48])); r.p = [...r.p.slice(0, i + 1), [-60, 47.2], [-52, 47.2], [-44, 47.2], [-30, 41], [-14, 41], [4, 41], [8.6, 41], [9, 18.6], [10, 9]]; D.roads.push({ ...r, p: [[-57, 183], [-57, 176], [-57, 169.4]] }, { ...r, p: [[8.6, 41], [8.6, 49.4]] }, { ...r, p: [[-19, 47.4], [-14, 41]] }); }
    else if (has(r, [-32, 4], [-12, 18], [12, 20])) r.p = [...r.p.slice(0, r.p.findIndex(p => near(p, [-19, 16]))), [-19, 15], [2, 18], [9, 18.6]];
  }
}

/* ---------- world ---------- */
let D, blocked, paved, lane, thread, tall; // half-metre grids
const GW = (BIG.x1 - BIG.x0) * 2, GH = (BIG.y1 - BIG.y0) * 2;
const cell = (x, y) => { const i = Math.round((x - BIG.x0) * 2), j = Math.round((BIG.y1 - y) * 2); return i < 0 || j < 0 || i >= GW || j >= GH ? -1 : j * GW + i; };
const at = (g, x, y) => { const c = cell(x, y); return c < 0 ? 0 : g[c]; };
function raster(draw) {
  const c = document.createElement('canvas'); c.width = GW; c.height = GH; const g = c.getContext('2d', { willReadFrequently: true });
  g.setTransform(2, 0, 0, -2, -BIG.x0 * 2, BIG.y1 * 2); g.lineCap = g.lineJoin = 'round'; draw(g);
  const d = g.getImageData(0, 0, GW, GH).data, o = new Uint8Array(GW * GH); for (let i = 0; i < o.length; i++) o[i] = d[i * 4 + 3] > 127 ? 1 : 0; c.width = c.height = 0; return o;
}
const trace = (g, rings) => { g.beginPath(); for (const r of rings) { r.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); } };
const stroke = (g, L, w) => { g.beginPath(); L.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.lineWidth = w; g.stroke(); };
const isFoot = r => ['footway', 'path', 'steps', 'pedestrian', 'cycleway'].includes(r.c);
const roadW = r => r.c === 'path' ? 2 : isFoot(r) ? 3 : r.c === 'residential' ? 9 : r.s === 'parking_aisle' ? 6 : r.s === 'driveway' ? 5.5 : 7;
const inPlaza = (x, y) => x > 84 && x < 194 && y > 74 && y < 124;
const brick = r => { const n = r.p.length, a = r.p[0], b = r.p[n - 1], m = n > 2 ? r.p[n >> 1] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return [a, b, m].filter(p => inPlaza(...p)).length > 1; };
const pits = { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }; // stair openings, cut out of the lawn while indoors
const spin = [], lampMats = []; let water, routeMesh, routeTex, tallGrass;

function buildGround() {
  const grass = tex(256, 256, (g, w, h) => {
    g.fillStyle = '#86a856'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) { g.fillStyle = ['#7fa350', '#8dae5d', '#83a653', '#91b261', '#7b9e4d'][rnd() * 5 | 0]; g.fillRect(rnd() * w, rnd() * h, 1.6, 2 + rnd() * 4); }
  });
  const pg = new THREE.PlaneGeometry(2400, 2400, 120, 120); lift(pg);
  const col = [], P = pg.attributes.position, U = pg.attributes.uv;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i), n = .93 + .07 * Math.sin(x * .031 + Math.sin(z * .02) * 2) * Math.cos(z * .027); col.push(n, n, n * .97); U.setXY(i, x / 11, z / 11); }
  pg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); const lawn = flat(pg, { map: grass, vertexColors: true }); lawn.material.onBeforeCompile = s => { s.uniforms.pits = pits; s.vertexShader = 'varying vec2 vPit;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPit = (modelMatrix * vec4(position, 1.)).xz;'); s.fragmentShader = 'varying vec2 vPit; uniform vec4 pits[4];\n' + s.fragmentShader.replace('void main() {', 'void main() {\nfor (int i = 0; i < 4; i++) if (all(greaterThan(vPit, pits[i].xy)) && all(lessThan(vPit, pits[i].zw))) discard;'); };
  const S = (list, opt) => { const g = lift(new THREE.ShapeGeometry(list.map(shapeOf))), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 12, p.getZ(i) / 12); return flat(g, opt); };
  S(D.prairie, { map: grass, color: '#e2c98a' });
  const asphalt = tex(128, 128, (g, w, h) => { g.fillStyle = '#6d7072'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1500; i++) { g.fillStyle = rnd() < .5 ? '#64676a' : '#777a7b'; g.fillRect(rnd() * w, rnd() * h, 2, 2); } });
  const line = (sel, w, opt) => { const L = D.roads.filter(sel).map(r => r.p); if (L.length) return flat(geoOf(ribbon(L, w)), opt); };
  for (const f of [r => r.c === 'residential', r => r.c === 'unclassified' || (r.c === 'service' && !r.s)]) line(f, roadW({ c: f({ c: 'residential' }) ? 'residential' : 'service' }) + .9, { color: '#cfccc2' }); // kerbs
  S(D.park.map(p => p.p), { map: asphalt });
  line(r => r.s === 'driveway', 5.5, { color: '#696c6e' });
  line(r => r.c === 'unclassified' || (r.c === 'service' && !r.s), 7, { color: '#66696b' });
  line(r => r.c === 'residential', 9, { color: '#626567' });
  // centre dashes
  const dash = []; for (const r of D.roads) if (r.c === 'unclassified' || r.n === 'Prairie Drive' || r.c === 'residential') for (let i = 0; i < r.p.length - 1; i++) { const [a, b] = [r.p[i], r.p[i + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 1; s + 3 < d; s += 8) dash.push([s, s + 3].map(t => [a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d])); }
  flat(geoOf(ribbon(dash, .18)), { color: '#e9c64a' });
  const slab = tex(64, 64, (g, w) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, w); for (let i = 0; i < 260; i++) { g.fillStyle = rnd() < .5 ? '#f3efe6' : '#eae6dc'; g.fillRect(rnd() * w, rnd() * w, 2, 2); } g.fillStyle = '#b5ad9c'; g.fillRect(0, 0, w, 1.5); });
  // concrete aprons in front of the doors, then paths; brick inside the plaza
  const apron = [[[-45, 38], [7, 38], [7, 52], [-45, 51]], [[28, 113], [62, 113.5], [62, 120], [28, 120]], [[125, 70], [159, 71], [159, 80], [125, 80]], [[-265, 124.5], [-251, 132.5], [-255, 142], [-270, 135.5]], [[6, -53], [22, -53], [22, -44], [6, -44]]];
  S(apron.map(a => [a]), { color: '#d6c6a4' });
  S([[[4, 163], [9.6, 156], [15, 160.4], [9.4, 167.4]].map(p => p)].map(a => [a]), { color: '#a5604a' });
  line(r => r.c === 'path', 2, { color: '#b89f78' });
  line(r => isFoot(r) && r.c !== 'path' && !brick(r), 3, { color: '#e2d2b0', map: slab });
  line(r => isFoot(r) && brick(r), 4, { color: '#c0897a' });
  for (const [a, b, x, y, c] of [[8.6, 13.4, 142, 93, '#5e4c3f'], [0, 5.2, 24, 175, '#cdbf9f'], [0, 4.8, 24, 175, '#84504a']]) { const ring = a ? new THREE.RingGeometry(a, b, 48) : new THREE.CircleGeometry(b, 40); lift(ring).translate(x, 0, -y); flat(ring, { color: c }); }
  const z = []; for (const r of D.roads) if (r.s === 'crosswalk') for (let i = 0; i < r.p.length - 1; i++) { const [a, b] = [r.p[i], r.p[i + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = .4; s + .5 < d; s += 1.1) z.push([s, s + .5].map(t => [a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d])); }
  if (z.length) flat(geoOf(ribbon(z, 3)), { color: '#f4f4f0' });
  // ponds, with a reedy rim
  flat(geoOf(ribbon(D.water.map(w => [...w[0], w[0][0]]), 4)), { color: '#7d8f4d' });
  const wt = tex(256, 256, (g, w, h) => { g.fillStyle = '#4f8fb0'; g.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { g.strokeStyle = rnd() < .5 ? '#6fabc8' : '#437f9f'; g.lineWidth = 1 + rnd() * 2; const x = rnd() * w, y = rnd() * h; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 14, y - 4, x + 28, y); g.stroke(); } });
  water = S(D.water, { map: wt }); water.receiveShadow = false;
}

function buildParking() {
  const cars = [], lines = [];
  const inPark = raster(g => { g.fillStyle = '#000'; for (const p of D.park) { trace(g, p.p); g.fill('evenodd'); } });
  for (const r of D.roads) if (r.s === 'parking_aisle') for (let i = 0; i < r.p.length - 1; i++) {
    const [a, b] = [r.p[i], r.p[i + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d; if (d < 25) continue;
    for (const s of [-1, 1]) for (let t = 9; t < d - 9; t += 2.75) {
      const x = a[0] + ux * t - uy * s * 5.7, y = a[1] + uy * t + ux * s * 5.7;
      if (!at(inPark, x - uy * s * 2.3, y + ux * s * 2.3) || !at(inPark, x, y)) continue; let hit = false; for (let q = -2.6; q <= 2.6; q += .5) for (const w of [-1, 0, 1]) hit ||= at(lane, x - uy * q + ux * w, y + ux * q + uy * w); if (hit) continue;
      const e = 1.37; lines.push([[x + ux * e + uy * s * 2.4, y + uy * e - ux * s * 2.4], [x + ux * e - uy * s * 2.4, y + uy * e + ux * s * 2.4]]);
      if (rnd() < .62) cars.push([x, y, Math.atan2(ux, -uy) + (rnd() < .5 ? Math.PI : 0)]);
    }
  }
  flat(geoOf(ribbon(lines, .12)), { color: '#e8e8e2' });
  const g = new Geo(); g.box(0, .72, 0, 4.5, .7, 1.82, '#fff'); // body along x
  const cab = new THREE.CylinderGeometry(1.0, 1.55, .62, 4, 1); cab.rotateY(Math.PI / 4); cab.scale(1.15, 1, .72); cab.translate(-.2, 1.36, 0); g.add(cab, '#2b3a44');
  for (const x of [-1.4, 1.4]) { const w = new THREE.CylinderGeometry(.34, .34, 1.86, 10); w.rotateX(Math.PI / 2); w.translate(x, .34, 0); g.add(w, '#1d1f20'); }
  g.box(2.24, .8, 0, .06, .18, 1.5, '#fdf6d8'); g.box(-2.24, .8, 0, .06, .18, 1.5, '#b3322b');
  const mesh = inst(geoOf(g), new THREE.MeshLambertMaterial({ vertexColors: true }), cars.length + 2), pal = ['#f2f2ef', '#d7dade', '#3a3f45', '#8b9299', '#1f2429', '#b2342c', '#2d5f94', '#5c6b52', '#c7b79a'], c = new THREE.Color();
  cars.push([6.9, -62.3, Math.PI / 2, '#a9aeb3'], [18.6, -62.3, Math.PI / 2, '#17191b']); // the van and the truck by the SCC door
  cars.forEach(([x, y, a, col], i) => { put(mesh, i, x, 0, y, a); mesh.setColorAt(i, c.set(col || pal[rnd() * pal.length | 0])); for (let s = -2; s <= 2; s += .5) for (let q = -.75; q <= .75; q += .5) { const k = cell(x + Math.cos(a) * s - Math.sin(a) * q, y + Math.sin(a) * s + Math.cos(a) * q); if (k >= 0 && !blocked[k]) blocked[k] = 2; } });
}
const dummy = new THREE.Object3D();
function inst(g, mat, n, shadow = true) { const m = new THREE.InstancedMesh(g, mat, n); m.castShadow = shadow; m.receiveShadow = shadow; m.frustumCulled = false; scene.add(m); return m; }
function put(m, i, x, h, y, a = 0, s = 1, sy = s) { dummy.position.set(x, h, -y); dummy.rotation.set(0, a, 0); dummy.scale.set(s, sy, s); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); }

const shells = {};
function sign(text, code, x, h, y, ang, w = 13, into = shells[code], bg = '#fff', fg = '#0f4a32') { // ang: direction the sign faces, radians from east
  const t = tex(1024, 128, (g, W, H) => { g.fillStyle = bg; g.fillRect(0, 0, W, H); g.fillStyle = '#b7e02f'; g.fillRect(0, H - 12, W, 12); g.fillStyle = fg; g.textBaseline = 'middle'; g.font = '800 62px Overpass,sans-serif'; g.fillText(text, 34, H / 2, 780); g.textAlign = 'right'; g.font = '900 72px Overpass,sans-serif'; g.fillText(code, W - 34, H / 2); }, false);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, w / 8, .25), [0, 1, 2, 3, 4, 5].map(i => i === 4 ? new THREE.MeshLambertMaterial({ map: t, emissive: '#fff', emissiveMap: t, emissiveIntensity: .12 }) : new THREE.MeshLambertMaterial({ color: '#dfe2de' })));
  m.position.set(x, h, -y); m.rotation.y = ang + Math.PI / 2; m.castShadow = true; (into || scene).add(m);
}
function doors(g, x, y, ang, n = 3) { // glass double doors on a wall that faces ang
  const c = Math.cos(ang), s = Math.sin(ang), rot = ang + Math.PI / 2, at2 = (o, k) => [x + c * o - s * k, y + s * o + c * k];
  for (let i = 0; i < n; i++) { const k = (i - (n - 1) / 2) * 2.5, [a, b] = at2(.15, k); g.box(a, 1.35, b, 2.4, 2.7, .3, '#eceeea', rot); const [p, q] = at2(.24, k); g.box(p, 1.3, q, 2.1, 2.4, .3, '#2c4552', rot); const [u, v] = at2(.3, k); g.box(u, 1.3, v, .1, 2.4, .3, '#eceeea', rot); }
}

function buildBuildings() {
  const mats = {}, walls = {}, tops = {}, N = new THREE.Vector3(); let top, cur; const part = k => { cur = k; shells[k] ??= new THREE.Group(); if (!shells[k].parent) scene.add(shells[k]); top = tops[k] ??= new Geo(); };
  for (const b of D.b) {
    part(b.k); const st = STYLE[b.k], H = b.H = st.h || Math.max(b.h, b.p[0].length > 12 ? 9 : 4), rings = b.p.map((r, i) => (area(r) > 0) === (i === 0) ? r : [...r].reverse());
    if (b.k === 'HSC') rings[0] = rings[0].flatMap((a, i, q) => { const c = q[(i + 1) % q.length]; return Math.hypot(c[0] - a[0], c[1] - a[1]) > 40 ? [a, [a[0] + (c[0] - a[0]) * .4, a[1] + (c[1] - a[1]) * .4]] : [a]; });
    for (const r of rings) r.forEach((a, i) => {
      const c = r[(i + 1) % r.length], d = Math.hypot(c[0] - a[0], c[1] - a[1]); if (d < .05) return;
      N.set((c[1] - a[1]) / d, 0, (c[0] - a[0]) / d); const north = -N.z;
      const mx0 = (a[0] + c[0]) / 2, my0 = (a[1] + c[1]) / 2, kind = b.k === 'BIC' && r !== rings[0] ? 'bicYard' : b.k === 'HSC' ? north > .3 && mx0 > -256 ? 'hscGlass' : Math.hypot(mx0 + 262, my0 - 104) < 34 && (north > .3 || mx0 > -262) || mx0 > -160 ? 'hscDark' : 'hsc' : b.k === 'SRC' && north < -.8 ? 'srcSouth' : b.k === 'SSC' && (north > .5 || (N.x > .5 && mx0 < 75)) ? 'sscGlass' : st.f, key = kind + H, wk = cur + '|' + key; mats[key] ??= facade(kind, H); walls[wk] ??= new Geo();
      const bay = kind === 'bic' || kind === 'ssc' || kind === 'hscDark' ? 6 : kind === 'hsc' || kind === 'scc' || kind === 'sscGlass' ? 3 : 2, u = Math.max(d >= bay ? Math.round(d / bay) * bay : d, .2) / 24;
      walls[wk].quad(V(a[0], 0, a[1]), V(c[0], 0, c[1]), V(c[0], H, c[1]), V(a[0], H, a[1]), N, [[0, 0], [u, 0], [u, 1], [0, 1]], WHITE);
      if (d > .6) top.box((a[0] + c[0]) / 2, H + .25, (a[1] + c[1]) / 2, d + .3, .7, .35, b.k ? '#f3f3ef' : '#c9c5b9', Math.atan2(c[1] - a[1], c[0] - a[0]));
    });
    top.add(lift(new THREE.ShapeGeometry(shapeOf(b.p)), H + .05), st.roof);
  }
  for (const k in walls) { const [b, m] = k.split('|'); shells[b].add(walls[k].mesh(mats[m])); }
  const T = (x, y, w, d, h, base, col = '#dfe1dd', a = 0) => top.box(x, base + h / 2, y, w, h, d, col, a);
  part('SRC'); // rooftop plant rooms, south canopy
  T(-60, 110, 34, 22, 4, 15.5, '#f3f4f1'); T(-18, 105, 16, 30, 3.2, 15.5, '#f3f4f1'); T(-60, 140, 16, 10, 3, 15.5, '#cfd5d6');
  for (const h of [6.3, 10.2, 13]) { const lo = h < 7; for (let i = 0; i < 4; i++) T(lo ? -45 : -31, lo ? 49.65 - i * .42 : 49.9 - i * .42, lo ? 56 : 86, .16, .12, h + i * .1, '#eaa437', .0174); for (let x = -72; x < (lo ? -17 : 12); x += 6) T(x, 49.9 + (x + 31) * .0174 - .6, .12, 1.7, .12, h - .1, '#d9dcdb'); } for (let x = -68; x < 10; x += 13) T(x, x > -14 ? 43.8 : 47.6 + (x + 31) * .0174, .28, .28, 14, 0, '#c3c9cb');
  sign('Student Resource Center', 'SRC', -19, 14.6, 50.3, -Math.PI / 2, 15);
  { const a = .688, X = (o, k) => [4.7 + Math.cos(a) * o - Math.sin(a) * k, 157.9 + Math.sin(a) * o + Math.cos(a) * k], tr = a + Math.PI / 2; const B = (o, k, w, d, h, base, col) => { const [x, y] = X(o, k); T(x, y, w, d, h, base, col, tr); }; // north entrance: white fascia on round columns
    B(1.6, 0, 17, 5.4, 1.7, 8, '#f3f4f1'); B(1.9, 0, 11, 3.6, .7, 3.2, '#f3f4f1'); for (let i = 0; i < 4; i++) B(2.4 + i * .5, 0, 13, .14, .12, 4.6 + i * .16, '#d9dcdb'); for (const k of [-5.6, 5.6]) { const [x, y] = X(3.2, k); top.add(new THREE.CylinderGeometry(.42, .42, 8, 16).translate(x, 4, -y), '#f5f5f2'); } doors(top, ...X(.2, 0), a, 4); sign('Student Resource Center', 'SRC', X(4.4, 0)[0], 8.85, X(4.4, 0)[1], a, 13.4); }
  part('BIC'); // roof units and north entrance
  for (const x of [40, 82, 125, 168, 200]) T(x, 62 + x * .02, 9, 5, 2, 10, '#bfc4c1');
  T(142, 73, 11, 3.6, .25, 3.3, '#dfe3e3');
  doors(top, 142, 71.3, Math.PI / 2, 4); sign('Berg Instructional Center', 'BIC', 142, 9, 71.7, Math.PI / 2, 17);
  sign('Berg Instructional Center', 'BIC', 108, 9, 6.9, -Math.PI / 2, 15);
  part('SSC'); // terracotta end box, long glass front, raised glass atrium roof
  const gx = 37.1, gy = 114.6; T(80, 107.5, 5.4, 15.4, 5.6, 4.2, '#c96a45'); // green-framed entrance, ivy on the SRC wall beside it
  for (const o of [-6, 6]) { T(gx + o, gy + 1, .8, 3.2, 9.8, 0, '#17784a'); T(gx + o, gy + 2.65, .9, .14, 9.9, 0, '#b9c6c6'); for (let q = 0; q < 3; q += .5) for (const e of [-.5, 0, .5]) { const k = cell(gx + o + e, gy + q); if (!at(lane, gx + o + e, gy + q)) blocked[k] ||= 1; } }
  T(gx, gy + 1, 12.8, 3.2, .8, 9.6, '#17784a'); T(gx, gy + 2.65, 13, .14, .9, 9.6, '#b9c6c6'); T(gx, gy + .5, 8, 1, .3, 3.3, '#e9ecec'); T(12.1, 128, .5, 22, 3.4, 0, '#5d8f35'); T(12.2, 126, .6, 9, .8, 3.3, '#6fa33f'); T(12.2, 135, .6, 5, .5, 3.3, '#558534');
  T(63, 85, 15, 32, 2.6, 9.6, '#dfe7e8'); T(63, 85, 18, 35, .4, 12.2, '#f4f4f1'); doors(top, gx, 114, Math.PI / 2, 4); sign('Student Services Center', 'SSC', 66, 9, 114.9, Math.PI / 2, 14);
  part('SCC'); // glass corner tower with the tipped white roof
  const gl = facade('sccTower', 11), tower = new THREE.Mesh(new THREE.BoxGeometry(15, 11, 17), gl); tower.position.set(16.2, 5.5, 35.8); tower.castShadow = tower.receiveShadow = true;
  { const u = tower.geometry.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * .66); } shells.SCC.add(tower);
  const rf = new THREE.BoxGeometry(23, .7, 21); rf.rotateZ(-.13); rf.translate(14.2, 12.6, 36.5); top.add(rf, '#fbfbf8');
  doors(top, 12.4, -44.7, -Math.PI / 2, 2); sign('Seaton Computing Center', 'SCC', 23.4, 4.75, -44.95, -Math.PI / 2, 9);
  T(31.9, -44.55, 31.6, .3, 2.7, 3.5, '#db6a47'); T(31.9, -44.5, 31.6, .2, 3.5, 0, '#e9e5dc'); T(16.6, -44.6, 1.1, .4, 6.2, 0, '#db6a47'); for (let x = 19; x < 47; x += 3.1) T(x, -44.72, .05, .04, 2.7, 3.5, '#b9512f');
  { // as in the recording: concrete apron, red paving strip, ramp with rails, planting bed, reserved parking signs
    const hold = (x0, y0, x1, y1, v) => { for (let x = x0; x <= x1; x += .4) for (let y = y0; y <= y1; y += .4) { const k = cell(x, y); if (!blocked[k] && !at(lane, x, y)) blocked[k] = v; } };
    T(13, -51.4, 15, 13.4, .05, 0, '#dccaa3'); for (let y = -56; y < -46; y += 2.6) T(13, y, 15, .05, .06, 0, '#b9a884'); T(13, -57.5, 20, 1.5, .07, 0, '#a5515b');
    for (const x of [5.05, 8.45]) { T(x, -51.2, .25, 9.6, .42, 0, '#cdbb93'); T(x, -51.2, .07, 9.6, .07, 1.05, '#8f9698'); T(x, -51.2, .05, 9.6, .05, .75, '#8f9698'); for (let y = -56; y < -46; y += 1.9) T(x, y, .07, .07, 1.1, 0, '#8f9698'); hold(x, -56, x, -46.6, 2); }
    T(17.7, -46, .6, .6, .95, 0, '#9aa09f'); hold(17.7, -46, 17.7, -46, 2); T(25, -46.6, 13.2, 3.4, .32, 0, '#cdbb93'); T(25, -46.6, 12.7, 2.9, .36, 0, '#5a4334'); hold(18.8, -48, 31, -45.2, 2);
    for (let i = 0; i < 21; i++) { const x = 19.3 + i * .55, r = .5 + (i * 7 % 5) * .1; top.add(new THREE.IcosahedronGeometry(r, 1).scale(1.2, .8, 1).translate(x, .65, 46.4 + (i * 5 % 4) * .4), ['#3f6b5f', '#58836f', '#7f8f3c', '#c9a23a', '#4a7a4a'][i % 5]); } for (const x of [21.5, 25, 29]) for (const [a, b, r] of [[0, 1.9, 1.3], [.8, 2.6, 1.1], [-.7, 2.7, 1]]) top.add(new THREE.IcosahedronGeometry(r, 1).translate(x + a, b, 45.9), ['#4f6b35', '#5d7a3a', '#465f33'][r * 10 % 3 | 0]);
    for (const x of [3.6, 10.6, 21.4]) { top.add(new THREE.CylinderGeometry(.18, .5, .7, 4).translate(x, .35, 58.9), '#2f4a9a'); T(x, -58.9, .1, .1, 2.6, 0, '#2f4a9a'); T(x, -58.97, .45, .05, .62, 2, '#f4f6f6'); T(x, -59, .3, .05, .32, 2.08, '#2f6fc0'); hold(x, -58.9, x, -58.9, 2); }
  }
  part('HSC'); // dark penthouse with stacks, north entrance
  const ax = .53; T(-262, 99, 62, 17, 5, 13.5, '#5f7787', ax); T(-196, 137, 40, 14, 3.4, 13.5, '#5f7787', .28);
  for (const [x, y] of [[-280, 88], [-276, 91], [-244, 109]]) { const c = new THREE.CylinderGeometry(.8, .8, 4, 12); c.translate(x, 20, -y); top.add(c, '#c3cbd0'); }
  const na = 2.09; T(-259, 132.4, 13, 7, 1, 4.4, '#a9bccb', na - Math.PI / 2); doors(top, -257.4, 129.5, na, 3);
  sign('Health and Science Center', 'HSC', -266, 16.4, 109.6, ax + Math.PI / 2, 19); sign('Health and Science Center', 'HSC', -257.5, 16.4, 91.2, ax - Math.PI / 2, 19);
  { const gm = mats['hscGlass' + 13.5], g = new Geo(), q = [[-255, 134.9], [-248.5, 138.9], [-240.5, 143.1]], hs = [18.5, 16.8, 14.9], n = new THREE.Vector3(-.5, 0, -.86); q.slice(1).forEach((b, i) => { const a = q[i], u = i / 3; g.quad(V(b[0], 0, b[1]), V(a[0], 0, a[1]), V(a[0], hs[i], a[1]), V(b[0], hs[i + 1], b[1]), n, [[u + .33, 0], [u, 0], [u, 1], [u + .33, 1]], WHITE); const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); const bar = new THREE.BoxGeometry(Math.hypot(L, hs[i + 1] - hs[i]), .35, .35); bar.rotateZ(Math.atan2(hs[i + 1] - hs[i], L)); bar.rotateY(Math.atan2(dy, dx)); bar.translate((a[0] + b[0]) / 2, (hs[i] + hs[i + 1]) / 2, -(a[1] + b[1]) / 2); top.add(bar, '#24292b'); }); T(-255, 134.9, .4, .4, 18.7, 0, '#24292b'); const m = g.mesh(gm); shells.HSC.add(m); }
  part(''); // BIC courtyards: brick paths, river rock, evergreens and picnic tables
  for (const r of D.b.find(b => b.k === 'BIC').p.slice(1)) { const xs = r.map(p => p[0]), ys = r.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; if (w < 8 || h < 8) continue;
    T(cx, cy, 2.2, h * .8, .06, 0, '#a5614d'); T(cx, cy, w * .7, 2.2, .07, 0, '#a5614d'); T(cx - w * .27, cy - h * .26, w * .22, 1.6, .1, 0, '#b9b2a4'); T(cx + w * .26, cy + h * .3, w * .26, .5, .55, 0, '#b8a88c');
    for (const [a, b, s] of [[-.32, .28, 1.1], [-.2, .34, .8], [.3, -.3, 1.2], [.2, -.2, .7], [-.34, -.34, .9]]) { const x = cx + a * w, y = cy + b * h; for (let i = 0; i < 3; i++) top.add(new THREE.ConeGeometry((1.7 - i * .4) * s, 2.4 * s, 8).translate(x, (1.5 + i * 1.3) * s, -y), ['#35603f', '#3f6f49', '#4a7c52'][i]); }
    for (let i = 0; i < 10; i++) top.add(new THREE.IcosahedronGeometry(.6 + (i % 3) * .15, 1).translate(cx + (i % 2 ? 1 : -1) * w * (.08 + i * .03), .4, -(cy + h * (i % 5 - 2) * .15)), ['#5f8f3c', '#7fa84a', '#8f4a5a'][i % 3]);
    for (const o of [-1, 1]) { const x = cx + o * 3, y = cy + o * h * .12; T(x, y, 1.8, .8, .07, .72, '#7a5a40'); for (const e of [-.75, .75]) T(x, y + e, 1.8, .3, .06, .42, '#7a5a40'); T(x, y, .2, 1.4, .7, 0, '#4a4f52'); } }
  // glass bridge from the HSC to the SRC, one floor up
  { const a = [-152, 149], b = [-97, 146], L = Math.hypot(55, 3), an = Math.atan2(-3, 55), cx = -124.5, cy = 147.5, g = new Geo(), hm = facade('hscGlass', 4); const br = new Geo(); br.box(cx, 4.65, cy, L, .7, 4.6, '#8f979a', an); br.box(cx, 8.9, cy, L, .6, 4.6, '#e3e6e5', an); for (const s of [-1, 1]) { const o = s * 2.1, A = V(a[0], 5, a[1] + o), B = V(b[0], 5, b[1] + o), C = V(b[0], 8.6, b[1] + o), D0 = V(a[0], 8.6, a[1] + o); g.quad(...(s < 0 ? [A, B, C, D0] : [B, A, D0, C]), new THREE.Vector3(0, 0, -s), [[0, 0], [2.3, 0], [2.3, .3], [0, .3]], WHITE); } (shells.BRG = new THREE.Group()).add(g.mesh(mats['hscGlass13.5'])); shells.BRG.add(br.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))); scene.add(shells.BRG); for (let x = -147; x < -98; x += 1) if (Math.abs(x % 12) < .5 && !at(paved, x, 147.5) && !at(lane, x, 147.5)) { T(x, 147.5, .7, 2.4, 4.3, 0, '#c9cccb'); const k = cell(x, 147.5); for (const o of [0, 1, -1, GW, -GW, 2 * GW, -2 * GW]) if (!blocked[k + o]) blocked[k + o] = 1; } }
  { // bronze roadrunner on a bed of red gravel, north of the SSC
    const X = 24, Y = 175, br = '#4a3527', S = (r, a, b, c, x, h, z, col = br) => top.add(new THREE.SphereGeometry(r, 14, 10).scale(a, b, c).translate(X + x, h, -Y + z), col), bar = (x0, h0, x1, h1, z, w, col = br) => { const l = Math.hypot(x1 - x0, h1 - h0), g = new THREE.CylinderGeometry(w * .7, w, l, 8); g.rotateZ(Math.atan2(h1 - h0, x1 - x0) - Math.PI / 2); g.translate(X + (x0 + x1) / 2, (h0 + h1) / 2, -Y + z); top.add(g, col); };
    S(.8, 1.5, .85, .8, 0, 2.1, 0); bar(-.7, 2.3, -1.35, 3.5, 0, .4); S(.36, 1.2, .9, .85, -1.45, 3.65, 0); bar(-1.7, 3.62, -2.5, 3.45, 0, .1); bar(-1.2, 3.8, -.8, 4.2, 0, .13); for (const z of [-.18, 0, .18]) bar(.9, 2.2, 3.1, 4 + z, z, .16); bar(-.2, 1.7, -.5, .9, -.3, .16); bar(-.5, .9, -.4, .1, -.3, .1); bar(.3, 1.7, .6, .9, .3, .16); bar(.6, .9, .4, .1, .3, .1); top.box(X - .7, .12, Y + .3, 1, .12, .3, br); top.box(X + .2, .12, Y - .3, 1, .12, .3, br);
    for (const [x, y, w, d, h] of [[-3, 1.5, 1.6, 1, .8], [3, -1.6, 1.8, 1.2, .5], [2.6, 2, 1.4, 1, 1], [-1.5, -2.6, 2, 1.1, .3], [-3.4, -1, 1.1, .8, .5]]) top.box(X + x, h / 2, Y + y, w, h, d, '#a9a69d', x);
    for (let i = -3; i < 4; i++) for (let j = -2; j < 3; j++) { const k = cell(X + i * .5, Y + j * .5); if (!blocked[k]) blocked[k] = 2; }
    for (const [i, x] of [[0, 36], [1, 39], [2, 42]]) { top.add(new THREE.CylinderGeometry(.06, .11, 11, 8).translate(x, 5.5, -188), '#e6e8e8'); top.box(x + .95, 10.1, 188, 1.9, 1.1, .05, ['#b5433c', '#2f5f9e', '#1f7a4d'][i]); }
  }
  // plaza: basin, plinth, sculpture
  const basin = (r1, r2, h, c, y = 0) => { const g = new THREE.CylinderGeometry(r1, r2, h, 40); g.translate(142, y + h / 2, -93); top.add(g, c); };
  basin(8.6, 8.8, .7, '#bcb09c'); basin(1.6, 2.2, .9, '#4b4d4b', .7);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(8, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#69b3cf' })); pool.position.set(142, .74, -93); scene.add(pool);
  const bronze = new THREE.MeshStandardMaterial({ color: '#4b4f4e', metalness: .5, roughness: .45, side: THREE.DoubleSide }), art = new THREE.Group();
  const fin = new THREE.Shape(); fin.moveTo(-.5, 0); fin.quadraticCurveTo(-2.1, 3.4, .9, 11.5); fin.quadraticCurveTo(.9, 5, 1.5, 3); fin.lineTo(.5, 0);
  for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(new THREE.ExtrudeGeometry(fin, { depth: .18, bevelEnabled: false }), bronze); f.rotation.y = i * 2.1; f.scale.setScalar(1 - i * .3); art.add(f); }
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(1.7, .26, 10, 44), bronze); hoop.position.set(1.7, 3.2, .3); hoop.scale.set(.8, 1.1, 1); art.add(hoop);
  art.position.set(142, 1.5, -93); art.traverse(o => o.castShadow = true); scene.add(art);
  const drops = new THREE.Mesh(new THREE.TorusGeometry(4.6, .5, 6, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .35 })); drops.position.set(142, .9, -93); scene.add(drops); spin.push(t => drops.scale.set(1 + Math.sin(t * 2) * .04, 1, 1 + Math.sin(t * 2) * .04));
  // benches, bus stop
  for (const [c, x, y] of D.pts) {
    if (c === 'bench') { const a = inPlaza(x, y) ? Math.atan2(y - 93, x - 142) + Math.PI / 2 : 0; top.box(x, .48, y, 1.8, .1, .5, '#8a5a35', a); top.box(x, .22, y, 1.4, .44, .3, '#54585a', a); }
    if (c === 'bus_stop') { top.box(x, 2.6, y + 1, 4.4, .15, 2, '#0f4a32'); for (const o of [-2, 2]) top.box(x + o, 1.3, y + 1.8, .12, 2.6, .12, '#5a6064'); top.box(x, .5, y + 1.6, 3, .1, .5, '#8a5a35'); }
  }
  const tm = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); for (const k in tops) shells[k].add(tops[k].mesh(tm));
}

const walkway = new THREE.Group(); scene.add(walkway);
const edgeOpen = (x, y) => RAMPS.some(r => onRamp(r, x, y, .35) >= 0);
const railEdges = () => [[0, 1, 'steel'], [3, 4, 'mesh'], [4, 5, 'mesh'], [5, 6, 'mesh'], [6, 7, 'mesh'], [7, 8, 'mesh'], [11, 12, 'black'], [12, 13, 'black'], [13, 0, 'steel']].map(([i, j, k]) => [DECK[i], DECK[j], k]);
function walkwayEdges() { // railings you cannot walk through
  const hold = (a, b, gaps) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .3); for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; if (gaps && edgeOpen(x, y)) continue; const k = cell(x, y); if (!blocked[k]) blocked[k] = 2; } };
  for (const [a, b] of railEdges()) hold(a, b, true);
  for (const [ax, ay, bx, by, w] of RAMPS) { const d = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / d * w, ny = (bx - ax) / d * w; for (const s of [-1, 1]) hold([ax + nx * s, ay + ny * s], [bx + nx * s, by + ny * s]); }
  hold([STEP.x0, STEP.y0], [STEP.x2, STEP.y0]); hold([STEP.x2, STEP.y0], [STEP.x2, STEP.y1]);
  for (const [x, y, r] of [...PLANTERS.map(([x, y]) => [x, y, .8]), ...TABLES.map(([x, y]) => [x, y, .9]), [-31, 45.5, .3], [-2, 32.6, 2.3], [212, 3.4, .7], [-70.4, 36, .5], [-70.4, 38, .5], [-70.4, 40, .5], [-64.6, 48.4, .4], [-55.4, 48.4, .4], [-55, 42.6, .3], ...[-68.5, -45.5].flatMap(x => [[x - 2, 175, 2.9], [x + 2, 175, 2.9]]), [-70, 169.6, .8], [-44, 169.6, .8], [-61.5, 168.3, .4], [-52.5, 168.3, .4]]) for (let i = -r; i <= r; i += .3) for (let j = -r; j <= r; j += .3) { const k = cell(x + i, y + j); if (!blocked[k]) blocked[k] = 2; }
}
const southEdge = x => -2.3 + (x - 48) * 4.3 / 169, PLANTERS = Array.from({ length: 11 }, (_, i) => 66 + i * 13.4).filter(x => Math.abs(x - 108) > 4).map(x => [x, southEdge(x) + 1.35]), TABLES = [[-37, 33], [-29.5, 36], [-22, 32.5], [-14, 35.5]];
function panels(H, draw) { return new THREE.MeshLambertMaterial({ map: tex(1024, 320, (g, W, Hp) => draw((x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x * W / 24, Hp - (y + h) * Hp / H, w * W / 24, h * Hp / H); })) }); }
function buildWalkway() {
  const up = base => ({ box: (x, h, y, w, t, d, col, an) => G.box(x, h + base, y, w, t, d, col, an) }), G = new Geo(), T = (x, y, w, d, h, base, col, a = 0) => G.box(x, base + h / 2, y, w, h, d, col, a), P2 = Math.PI / 2;
  // paving with joints
  const slab = tex(256, 256, (g, w) => { g.fillStyle = '#d8ccb2'; g.fillRect(0, 0, w, w); for (let i = 0; i < 900; i++) { g.fillStyle = ['#cfc2a6', '#dfd4bc', '#d2c6ac'][i % 3]; g.fillRect(rnd() * w, rnd() * w, 3, 3); } g.strokeStyle = '#a3977f'; g.lineWidth = 2; g.strokeRect(0, 0, w, w); g.strokeStyle = '#bcb096'; g.beginPath(); g.moveTo(0, w / 2); g.lineTo(w, w / 2); g.moveTo(w / 2, 0); g.lineTo(w / 2, w); g.stroke(); });
  const top = lift(new THREE.ShapeGeometry(shapeOf([DECK])), TH), uv = top.attributes.uv, tp = top.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, tp.getX(i) / 6, tp.getZ(i) / 6);
  const R = new Geo(); for (const [ax, ay, bx, by, w] of RAMPS) { if (ax === -52) continue; const d = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / d * w, ny = (bx - ax) / d * w; R.quad(V(ax - nx, .03, ay - ny), V(bx - nx, TH, by - ny), V(bx + nx, TH, by + ny), V(ax + nx, .03, ay + ny), UP, [[0, 0], [0, d / 6], [w / 3, d / 6], [w / 3, 0]], WHITE); }
  const pave = new THREE.MeshLambertMaterial({ map: slab, side: THREE.DoubleSide }); for (const g of [top, geoOf(R)]) { const m = new THREE.Mesh(g, pave); m.receiveShadow = true; walkway.add(m); }
  const wallFace = (a, b, ha, hb, col) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = new THREE.Vector3((b[1] - a[1]) / d, 0, (b[0] - a[0]) / d); G.quad(V(a[0], -.1, a[1]), V(b[0], -.1, b[1]), V(b[0], hb, b[1]), V(a[0], ha, a[1]), n, null, new THREE.Color(col)); };
  // railings: h0 and h1 are the heights of the floor at the two ends
  const rail = (a, b, h0, h1, kind) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < .3) return; const an = Math.atan2(b[1] - a[1], b[0] - a[0]), sl = Math.atan2(h1 - h0, d), L = Math.hypot(d, h1 - h0), bar = (h, t, w, col) => { const g = new THREE.BoxGeometry(L, t, w); g.rotateZ(sl); g.rotateY(an); g.translate((a[0] + b[0]) / 2, (h0 + h1) / 2 + h, -(a[1] + b[1]) / 2); G.add(g, col); }, at2 = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, h0 + (h1 - h0) * t];
    const C = { steel: ['#a9b0b2', '#8c9395'], mesh: ['#d98a26', '#c57a1f'], black: ['#26292b', '#26292b'] }[kind], n = Math.max(1, Math.round(d / (kind === 'mesh' ? 2.4 : 2)));
    bar(1.1, .07, .08, C[0]); bar(.12, .06, .06, C[0]); if (kind === 'steel') for (const h of [.38, .62, .86]) bar(h, .035, .035, C[0]); for (let i = 0; i <= n; i++) { const [x, y, h] = at2(i / n); T(x, y, .08, .08, 1.12, h, C[1], an); }
    if (kind === 'mesh') { for (const h of [.3, .46, .62, .78, .94]) bar(h, .02, .02, C[0]); for (let i = 0, m = Math.round(d / .24); i < m; i++) { const [x, y, h] = at2(i / m); T(x, y, .018, .018, .95, h + .12, C[0], an); } }
    if (kind === 'black') for (let i = 0, m = Math.round(d / .22); i < m; i++) { const [x, y, h] = at2(i / m); T(x, y, .03, .03, 1, h + .08, C[0], an); } };
  for (const [a, b, kind] of railEdges()) { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(d / .25), p = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; let st = null; for (let i = 0; i <= n; i++) { const o = edgeOpen(...p(i / n)); if (!o && st === null) st = i; if (st !== null && (o || i === n)) { rail(p(st / n), p((o ? i - 1 : i) / n), TH, TH, kind); st = null; } } }
  DECK.forEach((a, i) => { const b = DECK[(i + 1) % DECK.length]; wallFace(a, b, TH, TH, i === 4 ? '#b9b4a8' : '#c6bca6'); if ([0, 3, 4, 5, 6, 7, 11, 12, 13].includes(i)) { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); T((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d, .4, .22, TH - .215, '#cdbf9f', Math.atan2(b[1] - a[1], b[0] - a[0])); } });
  RAMPS.forEach(([ax, ay, bx, by, w], i) => { const d = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / d * w, ny = (bx - ax) / d * w; wallFace([ax - nx, ay - ny], [bx - nx, by - ny], .03, TH, '#c6bca6'); wallFace([bx + nx, by + ny], [ax + nx, ay + ny], TH, .03, '#c6bca6'); for (const s of [-1, 1]) rail([ax + nx * s, ay + ny * s], [bx + nx * s, by + ny * s], .03, TH, 'steel'); });
  for (let i = 0; i < 16; i++) T(-52 + 8 * (i + .5) / 16, 47.2, .5, 5.2, TH * (i + 1) / 16, 0, i % 2 ? '#d3c496' : '#cbbb8b'); rail([-52, 47.2], [-44, 47.2], .03, TH, 'steel');
  // the lower entrance, at the foot of those stairs: concrete, a paved circle edged in stone, yellow canopy
  T(-61, 45.4, 17, 8.6, .05, 0, '#d9cba8'); T(-64, 37, 12, 8, .045, 0, '#a89c8c'); for (let i = 0; i < 40; i++) T(-69.5 + i % 10 * 1.2, 34 + (i / 10 | 0) * 2, .55, .9, .055, 0, ['#978a7a', '#b8ab99'][i % 2]); T(-70.4, 38, .7, 7, .55, 0, '#b08a62'); T(-70.4, 38, .9, 7.2, .1, .55, '#d9cba8'); T(-60, 48.6, 10.5, 3.4, .75, 3.3, '#eaa437'); for (const x of [-64.6, -55.4]) T(x, 48.4, .7, .7, 3.3, 0, '#e9e7de'); doors(up(0), -60, 49.75, -P2, 3); G.add(new THREE.CylinderGeometry(.36, .36, .95, 14).translate(-55, .48, -42.6), '#9aa3a7');
  for (const [x0, y0, x1, y1] of [[2, -4.6, 12, 4.6], [60, 5.8, 60, -2], [118, 7.2, 118, -.5], [176, 8.6, 176, 1]]) { const d = Math.hypot(x1 - x0, y1 - y0); T((x0 + x1) / 2, (y0 + y1) / 2, d, .22, .03, TH, '#5d6a72', Math.atan2(y1 - y0, x1 - x0)); } // expansion joints
  // the BIC and SCC as they look from up here: two storeys over an orange base; red and orange panels under glass
  const glass = (r, x, y, w, h) => { r(x - .06, y - .06, w + .12, h + .12, '#eef0ee'); r(x, y, w, h, '#6f93a4'); r(x, y + h * .5, w, h * .5, '#8fb0bf'); };
  const bic = panels(7.4, r => { r(0, 0, 24, 7.4, '#dcdbd4'); r(0, 0, 24, .22, '#b4b1a6'); r(0, .22, 24, .85, '#d47d1f'); r(0, 3.75, 24, .95, '#e6b04a'); r(0, 7.1, 24, .3, '#c9c8c0'); for (let x = 0; x < 24; x += 4) { r(x, .22, .03, 7, '#a9a89f'); glass(r, x + .3, 1.15, 2.5, 1.75); glass(r, x + 2.95, 1.15, .85, 2.3); glass(r, x + .3, 5, 2.2, 1.7); glass(r, x + 2.65, 5, 1.1, 1.7); } });
  const scc = panels(4, r => { r(0, 0, 24, 4, '#e8e9e6'); r(0, 0, 24, 1.62, '#dd6a48'); r(0, 0, 24, .12, '#a9aaa4'); for (const [x, y, w, h] of [[0, 1.05, 4, .57], [0, .3, 4, .34], [9, .9, 3.4, .72], [12.4, .12, 2.6, .8], [17, .3, 3, .6], [20, .9, 4, .72]]) r(x, y, w, h, '#b8261e'); for (const y of [.62, 1.05]) r(0, y, 24, .025, '#8f3a26'); for (let x = 0; x < 24; x += 4) r(x, .1, .03, 1.5, '#8f3a26'); for (let x = 0; x < 24; x += 1.6) { glass(r, x + .08, 1.75, 1.44, .75); glass(r, x + .08, 2.6, 1.44, 1.05); } });
  const face = (a, b, h0, h1, mat, into, off = .14) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = new THREE.Vector3((b[1] - a[1]) / d, 0, (b[0] - a[0]) / d), o = [n.x * off, -n.z * off], g = new Geo(); g.quad(V(a[0] + o[0], h0, a[1] + o[1]), V(b[0] + o[0], h0, b[1] + o[1]), V(b[0] + o[0], h1, b[1] + o[1]), V(a[0] + o[0], h1, a[1] + o[1]), n, [[0, 0], [d / 24, 0], [d / 24, 1], [0, 1]], WHITE); const m = g.mesh(mat); into.add(m); };
  face([12.5, 4.6], [218.9, 9.7], TH, 10, bic, shells.BIC); face([11.9, 68.2], [12.5, 4.6], TH, 10, bic, shells.BIC); face([47.5, .3], [8.8, -.3], TH, 6.6, scc, shells.SCC); face([8.8, -.3], [9.2, -44.4], TH, 6.6, scc, shells.SCC);
  // doors with their numbers
  const tag = (text, x, y, h, a = 0) => { const t = tex(256, 96, (g, W, H) => { g.fillStyle = '#26343c'; g.fillRect(0, 0, W, H); g.fillStyle = '#eef0ee'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 68px Overpass,sans-serif'; g.fillText(text, W / 2, H / 2 + 4); }, false), m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, .56), new THREE.MeshLambertMaterial({ map: t })); m.position.set(x, h, -y); m.rotation.y = a; walkway.add(m); };
  doors(up(TH), -19, 51, -P2, 4); tag('SRC 6', -19, 50.52, TH + 3.05); doors(up(TH), 8.6, 51.3, -P2, 1); tag('SRC 5', 8.6, 50.82, TH + 3.05); doors(up(TH), 108, 6.85, -P2, 2); tag('BIC 7', 108, 6.38, TH + 3.05); doors(up(TH + UH), 3.2, 51.2, -P2, 1); tag('SRC 4', 3.2, 50.72, TH + UH + 3.05); tag('SRC 7', -60, 46.84, 3.68);
  // SRC 1 on the north side: brick forecourt, white porch under a glass canopy, beds with trees
  T(-57, 173.6, 15, 12, .05, 0, '#8a4a38'); for (let r = 0; r < 24; r++) for (let k = 0; k < 10; k++) if ((r * 7 + k * 3) % 4) T(-63.7 + k * 1.5 + r % 2 * .4, 167.9 + r * .49, 1.2, .4, .056, 0, ['#96533f', '#7d4132', '#a05c46'][(r + k) % 3]); T(-57, 181.2, 34, 3.4, .05, 0, '#d8c8b4');
  T(-57, 168, 9.6, 2, .7, 3, '#f1f1ee'); for (const x of [-61.5, -57, -52.5]) T(x, 168.2, x === -57 ? 1 : .6, 1.6, 3, 0, '#eef0ee'); doors(up(0), -59.2, 167.5, P2, 1); doors(up(0), -54.8, 167.5, P2, 1); for (const x of [-62.6, -51.4]) G.add(new THREE.CylinderGeometry(.42, .42, 12, 16).translate(x, 6, -168.1), '#f3f3ef'); tag('SRC 1', -57, 169.08, 3.35, Math.PI);
  for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(6.4, .06, 3); g.rotateZ(s * .16); g.translate(-57 + s * 3.15, 4.75, -169.2); G.add(g, '#bfe3dc'); for (const o of [-1.3, 0, 1.3]) { const b = new THREE.BoxGeometry(6.4, .12, .1); b.rotateZ(s * .16); b.translate(-57 + s * 3.15, 4.64, -169.2 - o); G.add(b, '#eef0ee'); } }
  for (const s of [-1, 1]) { const x = -57 + s * 11.5; T(x, 175, 7.4, 6, .5, 0, '#cdbfa4'); T(x, 175, 6.8, 5.4, .06, .48, '#4a382c'); for (let k = 0; k < 12; k++) G.add(new THREE.IcosahedronGeometry(.8, 1).scale(1.2, .55, 1).translate(x - 2.6 + k % 4 * 1.7, .8, -173.2 - (k / 4 | 0) * 1.7), ['#4f8a3a', '#5f9a45', '#6faa4f'][k % 3]); T(x, 175, .24, .24, 3.4, .5, '#5a4636'); for (let k = 0; k < 8; k++) G.add(new THREE.IcosahedronGeometry(1.5, 1).translate(x + Math.cos(k * 2.4) * 1.3, 4.3 + k * .24, -175 - Math.sin(k * 2.4) * 1.3), ['#6fa04a', '#7fb055', '#5f9040'][k % 3]); T(x + s * 1.5, 169.6, 1.6, .7, .07, .72, '#33373a'); for (const o of [-.65, .65]) T(x + s * 1.5, 169.6 + o, 1.6, .3, .06, .42, '#33373a'); T(x + s * 1.5, 169.6, .12, .12, .72, 0, '#33373a'); G.add(new THREE.CylinderGeometry(.34, .34, .95, 14).translate(x - s * 3, .48, -170.6), '#26292c'); }
  for (const x of [5.2, 11.6]) T(x, 51.05, x < 6 ? 1 : .5, .1, 3.2, TH, '#8fb0bf'); T(105.4, 6.6, .4, .8, 3, TH, '#dcdbd4'); T(110.6, 6.75, .4, .8, 3, TH, '#dcdbd4'); T(11.1, 50.6, .55, .55, .9, TH, '#26292b');
  // outdoor stairs along the SRC glass, up to level 3
  { const S = STEP, n = 26, w = S.x1 - S.x0, ym = (S.y0 + S.y1) / 2, D0 = S.y1 - S.y0; for (let i = 0; i < n; i++) { const h = UH * (i + 1) / n; T(S.x0 + w * (i + .5) / n, ym, w / n, D0, h, TH, i % 2 ? '#d3c496' : '#cbbb8b'); } T((S.x1 + S.x2) / 2, ym, S.x2 - S.x1, D0, UH, TH, '#d6cba9');
    const side = (pts, col, off) => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), g = new THREE.ExtrudeGeometry(s, { depth: .12, bevelEnabled: false }); g.translate(0, TH, -S.y0 + off); G.add(g, col); };
    side([[S.x0, 0], [S.x2, 0], [S.x2, UH + .35], [S.x1, UH + .35], [S.x0, .35]], '#e9e7de', .06); side([[S.x0, 0], [S.x2, 0], [S.x2, 1], [S.x0 + w * .65 / UH, 1]], '#d47d1f', .14); side([[S.x0, 0], [S.x2, 0], [S.x2, .3], [S.x0, .3]], '#c3bda9', .2);
    T(S.x2 + .06, ym, .12, D0, UH, TH, '#e9e7de'); for (const y of [S.y0, ym]) rail([S.x0, y], [S.x1, y], TH, TH + UH, 'steel'); rail([S.x1, S.y0], [S.x2, S.y0], TH + UH, TH + UH, 'steel'); rail([S.x2, S.y0], [S.x2, S.y1 - .3], TH + UH, TH + UH, 'steel');
    for (const x of [-6, -1.5]) { T(x, 43.4, 1.9, .5, .07, TH + .45, '#8a4a3a'); T(x, 43.7, 1.9, .07, .5, TH + .5, '#8a4a3a'); for (const o of [-.7, .7]) T(x + o, 43.45, .07, .5, .45, TH, '#6b7073'); } }
  // patio: glass umbrellas over picnic tables, a curved bed; the pond garden below the fence
  for (const [x, y] of TABLES) { T(x + 1.9, y + 1.6, .26, .26, 3.9, TH, '#aeb5b8'); G.add(new THREE.CylinderGeometry(2.9, 2.9, .08, 28).translate(x + 1.9, TH + 4.5, -y - 1.6), '#a9d5d2'); for (let k = 0; k < 3; k++) { const b = new THREE.CylinderGeometry(.06, .06, 2, 6); b.rotateZ(1.2); b.translate(-.9, 0, 0); b.rotateY(k * 2.1); b.translate(x + 1.9, TH + 4.15, -y - 1.6); G.add(b, '#aeb5b8'); } T(x, y, 1.3, 1.3, .07, TH + .72, '#8d8f91'); T(x, y, .15, .15, .72, TH, '#6b7073'); for (const [p, q] of [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]]) { T(x + p, y + q, .6, .6, .07, TH + .42, '#7a4a33'); T(x + p * 1.25, y + q * 1.25, p ? .07 : .6, q ? .07 : .6, .6, TH + .5, '#7a4a33'); } blocked[cell(x + 1.9, y + 1.6)] = 2; }
  const bush = (x, y, h, r, col) => G.add(new THREE.IcosahedronGeometry(r, 1).scale(1.1, .8, 1).translate(x, h, -y), col), fir = (x, y, h, s) => { for (let i = 0; i < 4; i++) G.add(new THREE.ConeGeometry((1.8 - i * .4) * s, 2.2 * s, 8).translate(x, h + (1.3 + i * 1.25) * s, -y), ['#2f5a3c', '#386545', '#41704d', '#4a7a55'][i]); };
  G.add(new THREE.CylinderGeometry(2.7, 2.7, .5, 24).translate(-2, TH + .25, -32.6), '#d3c496'); G.add(new THREE.CylinderGeometry(2.4, 2.4, .54, 24).translate(-2, TH + .27, -32.6), '#5a4334'); for (let i = 0; i < 9; i++) bush(-2 + Math.cos(i * 2.4) * (.4 + i * .19), 32.6 + Math.sin(i * 2.4) * (.4 + i * .19), TH + .8, .6, ['#4a7a3a', '#5f8f3c', '#8f4a5a'][i % 3]);
  { const X = -9, Y = 24.4; G.add(new THREE.CylinderGeometry(3, 3, .1, 28).scale(1.5, 1, .75).translate(X, .1, -Y), '#5f8fa8'); for (let i = 0; i < 22; i++) { const t = i / 22 * 6.283; T(X + Math.cos(t) * 4.7, Y + Math.sin(t) * 2.4, 1 + i % 3 * .3, .8, .5 + i % 4 * .18, 0, ['#b9a98a', '#a5967a', '#c8b999'][i % 3], t); } for (let i = 0; i < 6; i++) G.add(new THREE.ConeGeometry(.12, 1.5, 6).translate(X - 1.6 + i % 3 * 1.6, .8, -Y - (i > 2 ? .7 : -.7)), '#e8f3f7'); for (const [x, y, s] of [[-16.5, 26.2, 1], [-1.6, 25.6, 1.1], [-22, 24.6, 1.2], [-31, 26, .9], [-38, 25.4, 1.1]]) fir(x, y, 0, s); for (let i = 0; i < 14; i++) bush(-40 + i * 2.7, 27.4 - i % 3 * .7, .5, .7 + i % 3 * .2, ['#4a7a3a', '#6f8a3c', '#35603f'][i % 3]); for (let x = -44; x < 1; x += .5) for (const y of [23.5, 25, 26.5]) { const k = cell(x, y); if (!blocked[k] && !at(thread, x, y)) blocked[k] = 2; } }
  for (const [x, y] of PLANTERS) { T(x, y, 1.7, 1.7, .95, TH, '#94786a'); T(x, y, 1.45, 1.45, .06, TH + .92, '#3d3027'); const i = Math.round(x); if (i % 2) for (let k = 0; k < 6; k++) bush(x + Math.cos(k * 2.4) * .5, y + Math.sin(k * 2.4) * .5, TH + 1.3 + k % 2 * .2, .45, ['#6f8a6a', '#7f9a78'][k % 2]); else { T(x, y, .12, .12, 1.4, TH + .9, '#5a4636'); for (let k = 0; k < 5; k++) bush(x + Math.cos(k * 2.4) * .55, y + Math.sin(k * 2.4) * .55, TH + 2.6 + k * .22, .65, ['#4f6b45', '#5d7a4e'][k % 2]); } }
  for (const [x, y] of [[13.4, 2.6], [70, southEdge(70) + .9], [120, southEdge(120) + .9]]) { G.add(new THREE.CylinderGeometry(.36, .36, .95, 14).translate(x, TH + .48, -y), '#9aa3a7'); for (let k = 0; k < 12; k++) T(x + Math.cos(k * .524) * .37, y + Math.sin(k * .524) * .37, .06, .06, .8, TH + .08, '#5f676a', k * .524); }
  G.add(new THREE.CylinderGeometry(.75, .75, 13, 20).translate(212, TH + 6.5, -3.4), '#f3f3ef'); // the white column by the BIC's corner
  walkway.add(G.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
}

function buildPlants() {
  const far = (g, x, y, r) => { for (let a = 0; a < 8; a++) if (at(g, x + Math.cos(a * .785) * r, y + Math.sin(a * .785) * r)) return false; return !at(g, x, y); };
  const spots = [], keep = (x, y) => PLACES.every(p => Math.hypot(p.door[0] - x, p.door[1] - y) > 13) && !(x > -70 && x < 10 && y > 22 && y < 52) && !(x > 84 && x < 194 && y > 74 && y < 126);
  for (const [x, y] of D.trees) if (!nearDeck(x, y) && far(blocked, x, y, 1.5) && !at(lane, x, y)) spots.push([x, y, 1]);
  const inW = (x, y) => x > WORLD.x0 && x < WORLD.x1 && y > WORLD.y0 && y < WORLD.y1;
  for (let i = 0; i < 9000 && spots.length < (touch ? 620 : 900); i++) {
    const x = BIG.x0 + rnd() * 890, y = BIG.y0 + rnd() * 750, inside = inW(x, y), n = Math.sin(x * .05 + 2) * Math.cos(y * .043) + Math.sin((x - y) * .021);
    if (inside && (n < .55 || at(tall, x, y))) continue;
    if (!far(blocked, x, y, 4.5) || !far(paved, x, y, 2.4) || !keep(x, y) || nearDeck(x, y, 3)) continue; spots.push([x, y, 1]);
  }
  for (let i = 0; i < 24; i++) { const s = i < 12 ? -1 : 1, t = i % 12; spots.push([s < 0 ? 93 + (t % 6) * 4 : 171 + (t % 6) * 4, t < 6 ? 84 + (t % 6) * (s < 0 ? -1 : 1) : 113, .6]); } // small plaza trees
  const seen = spots.filter(([x, y], i) => i % 6 || !inW(x, y)), pines = spots.filter(([x, y], i) => !(i % 6) && inW(x, y));
  const trunk = inst(new THREE.CylinderGeometry(.16, .28, 3, 6).translate(0, 1.5, 0), new THREE.MeshLambertMaterial({ color: '#6b5240' }), spots.length);
  const lump = new Geo(), blob = (r, x, h, z, c) => { const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + .1 * Math.sin(p.getX(i) * 9 + p.getY(i) * 7 + p.getZ(i) * 5); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * .9, p.getZ(i) * k); } g.computeVertexNormals(); g.translate(x, h, z); lump.add(g, c); };
  blob(2.1, 0, 4.6, 0, '#e9e9e9'); blob(1.5, 1.1, 3.8, .5, '#cfcfcf'); blob(1.4, -1, 4, -.6, '#d8d8d8'); blob(1.3, .1, 6, .1, '#fff');
  const crown = inst(geoOf(lump), new THREE.MeshLambertMaterial({ vertexColors: true }), seen.length), cone = new Geo();
  for (const [r, h, y] of [[1.9, 3, 2.4], [1.5, 2.8, 4], [1, 2.4, 5.6]]) cone.add(new THREE.ConeGeometry(r, h, 8).translate(0, y, 0), '#fff');
  const pine = inst(geoOf(cone), new THREE.MeshLambertMaterial({ vertexColors: true }), pines.length), c = new THREE.Color(), pal = ['#5f8f3c', '#6f9f45', '#4f8038', '#7fa84a', '#8bb052', '#58883f'];
  let ti = 0; const T = (x, y, s) => { put(trunk, ti++, x, 0, y, 0, s); const k = cell(x, y); for (const o of [0, 1, -1, GW, -GW]) if (k + o >= 0 && k + o < blocked.length && !blocked[k + o]) blocked[k + o] = 2; };
  seen.forEach(([x, y, q], i) => { const s = q * (.8 + rnd() * .65), pink = q < 1; T(x, y, s); put(crown, i, x, 0, y, rnd() * 6, s, s * (.9 + rnd() * .3)); crown.setColorAt(i, c.set(pink ? ['#d8b544', '#b9b04a', '#c9a23a'][i % 3] : rnd() < .1 ? ['#c79a3d', '#a8763a'][i % 2] : pal[rnd() * 6 | 0])); });
  pines.forEach(([x, y], i) => { const s = .8 + rnd() * .6; T(x, y, s); put(pine, i, x, 0, y, rnd() * 6, s); pine.setColorAt(i, c.set(rnd() < .5 ? '#3f6b45' : '#4a774b')); });
  // flower beds and hedges
  const bed = []; for (let i = 0; i < 900; i++) { const a = i / 900 * 6.283, r = 9.7 + rnd() * 3.2; bed.push([142 + Math.cos(a) * r, 93 + Math.sin(a) * r * 1.0, (i % 9 ? .22 + rnd() * .22 : .75), i % 9 ? ['#b8806a', '#c99c82', '#6f8a45', '#a9685a', '#7c9150'][rnd() * 5 | 0] : '#4c7040']); }
  for (let x = 95; x < 190; x += .8) if (Math.abs(x - 142) > 11) bed.push([x, 74.2 + (x - 95) * .01, .75, '#567f3c']);
  for (let y = 60; y < 108; y += .8) if (y > 70) bed.push([-107.6, y, .7, '#4d7a3a']);
  const f = inst(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial(), bed.length); bed.forEach(([x, y, s, k], i) => { put(f, i, x, s * .5, y, i, s); f.setColorAt(i, c.set(k)); });
  // prairie grasses
  const blade = new THREE.BufferGeometry(), bp = []; for (let i = 0; i < 11; i++) { const a = i * 2.4, dx = Math.cos(a), dz = Math.sin(a); bp.push(dx * .16 - dz * .03, 0, dz * .16 + dx * .03, dx * .16 + dz * .03, 0, dz * .16 - dx * .03, dx * (.3 + i % 4 * .1), .75 + (i % 5) * .17, dz * (.3 + i % 4 * .1)); }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); blade.setAttribute('normal', new THREE.Float32BufferAttribute(bp.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  const tufts = []; for (let i = 0; i < 60000 && tufts.length < (touch ? 5000 : 11000); i++) { const x = -350 + rnd() * 270, y = -262 + rnd() * 298; if (at(tall, x, y) && !at(blocked, x, y) && far(paved, x, y, .8)) tufts.push([x, y]); }
  const gmat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }); tallGrass = inst(blade, gmat, tufts.length, false); tallGrass.receiveShadow = true;
  for (let k = 0; k < 90; k++) { const a = (k / 15 | 0) * 1.047 + .5 + (k % 15) * .025, q = 17.2 + rnd() * 1.6, x = 142 + Math.cos(a) * q, y = 93 + Math.sin(a) * q; if (!at(lane, x, y)) tufts[k * 7] = [x, y]; } // feather reed grass around the plaza
  tufts.forEach(([x, y], i) => { put(tallGrass, i, x, 0, y, rnd() * 6, .8 + rnd() * .6); tallGrass.setColorAt(i, c.set(['#c9a95a', '#b89a4c', '#a7a650', '#8f9c49', '#d3b76d', '#9a6e8e'][rnd() < .04 ? 5 : rnd() * 5 | 0])); });
}

function buildLamps() {
  const L = []; const far = (x, y) => L.every(p => Math.hypot(p[0] - x, p[1] - y) > 24);
  for (const r of D.roads) if (isFoot(r) || r.s === 'parking_aisle' || r.c === 'unclassified') for (let i = 0; i < r.p.length - 1; i++) {
    const [a, b] = [r.p[i], r.p[i + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]), off = roadW(r) / 2 + .8; if (r.c === 'path') continue;
    for (let t = 4; t < d; t += 9) { const x = a[0] + (b[0] - a[0]) * t / d - (b[1] - a[1]) / d * off, y = a[1] + (b[1] - a[1]) * t / d + (b[0] - a[0]) / d * off; if (x > WORLD.x0 && x < WORLD.x1 && y > WORLD.y0 && y < WORLD.y1 && !at(blocked, x, y) && !at(lane, x, y) && far(x, y)) L.push([x, y]); }
  }
  const pole = inst(new THREE.CylinderGeometry(.07, .1, 5.6, 8).translate(0, 2.8, 0), new THREE.MeshLambertMaterial({ color: '#b9bfc0' }), L.length);
  const bm = new THREE.MeshLambertMaterial({ color: '#c8ccca', emissive: '#ffd890', emissiveIntensity: 0 }), bulb = inst(new THREE.BoxGeometry(.8, .16, .42).translate(.35, 5.6, 0), bm, L.length); lampMats.push(bm);
  const glow = tex(128, 128, (g, w) => { const a = g.createRadialGradient(64, 64, 0, 64, 64, 64); a.addColorStop(0, '#ffcf80'); a.addColorStop(.4, '#a8763480'); a.addColorStop(1, '#0000'); g.fillStyle = a; g.fillRect(0, 0, w, w); }, false);
  const pm = new THREE.MeshBasicMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, opacity: 0 });
  pools = inst(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), pm, L.length, false); pools.renderOrder = -1; pools.visible = false;
  L.forEach(([x, y], i) => { const q = groundAt(x, y); put(pole, i, x, q, y); put(bulb, i, x, q, y); put(pools, i, x, 0, y); });
}
let pools;

/* ---------- sky and time of day ---------- */
const TIMES = [
  { n: 'Day', top: '#3f8fd0', low: '#d5e8f0', sun: '#fff0d4', si: 3.3, hs: '#dceeff', hg: '#8a9a68', hi: 1.9, dir: [-.45, .75, .5], win: 0, lamp: 0, exp: 1 },
  { n: 'Sunset', top: '#4a6ca8', low: '#ffc58f', sun: '#ffb066', si: 3.4, hs: '#d9c6d8', hg: '#8b7a5a', hi: 1.45, dir: [-.82, .3, .3], win: .55, lamp: .8, exp: 1.02 },
  { n: 'Night', top: '#0a1734', low: '#2c3f66', sun: '#9fb8ff', si: .75, hs: '#7089c4', hg: '#26304a', hi: .95, dir: [.4, .8, .35], win: 1, lamp: 1.6, exp: 1.05 },
];
const skyM = new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false, uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, s: { value: new THREE.Vector3() }, c: { value: new THREE.Color() }, nt: { value: 0 } },
  vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'varying vec3 d;uniform vec3 a,b,s,c;uniform float nt;float h(vec3 p){return fract(sin(dot(p,vec3(12.98,78.23,37.7)))*43758.5);}void main(){vec3 n=normalize(d);float t=pow(clamp(n.y,0.,1.),.55);vec3 k=mix(b,a,t);float g=max(dot(n,normalize(s)),0.);k+=c*(pow(g,900.)*2.+pow(g,14.)*.22);if(nt>.5&&n.y>.02){float q=h(floor(n*330.));k+=step(.9986,q)*.7;}gl_FragColor=vec4(k,1.);\n#include <colorspace_fragment>\n}' });
const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), skyM); sky.renderOrder = -100; sky.frustumCulled = false; scene.add(sky);
const cloudM = new THREE.MeshLambertMaterial({ color: '#fff', emissive: '#c9d6e2', emissiveIntensity: .35, fog: false }); let clouds;
function buildClouds() { const g = new Geo(); for (let i = 0; i < 22; i++) { const a = rnd() * 6.283, r = 330 + rnd() * 330, h = 150 + rnd() * 90; for (let k = 0; k < 6; k++) { const s = new THREE.IcosahedronGeometry(14 + rnd() * 16, 2); s.scale(1.6, .55, 1.1); s.translate(Math.cos(a) * r + (k - 3) * 19, h + rnd() * 7, Math.sin(a) * r + rnd() * 16); g.add(s, '#fff'); } } clouds = g.mesh(cloudM, false); }
let time = 0; const sunDir = new THREE.Vector3();
function setTime(i) {
  time = i % 3; const t = TIMES[time]; skyM.uniforms.a.value.set(t.top); skyM.uniforms.b.value.set(t.low); skyM.uniforms.c.value.set(t.sun); sunDir.set(...t.dir).normalize(); skyM.uniforms.s.value.copy(sunDir); skyM.uniforms.nt.value = time === 2 ? 1 : 0;
  scene.fog.color.set(t.low); sun.color.set(t.sun); sun.intensity = t.si; hemi.color.set(t.hs); hemi.groundColor.set(t.hg); hemi.intensity = t.hi; renderer.toneMappingExposure = t.exp;
  nightMats.forEach(m => m.emissiveIntensity = t.win); lampMats.forEach(m => m.emissiveIntensity = t.lamp); if (pools) { pools.visible = t.lamp > 0; pools.material.opacity = t.lamp * .45; }
  cloudM.color.set(time === 2 ? '#4a5a80' : time ? '#ffd9bd' : '#fff'); cloudM.emissiveIntensity = [.35, .2, .05][time];
  $('bTime').textContent = TIMES[(time + 1) % 3].n;
}

/* ---------- the chaparral (that is, a roadrunner) ---------- */
function makeBird() {
  const root = new THREE.Group(), body = new THREE.Group(), M = c => new THREE.MeshLambertMaterial({ color: c }), add = (g, c, x, y, z, p = body) => { const m = new THREE.Mesh(g, typeof c === 'string' ? M(c) : c); m.position.set(x, y, z); m.castShadow = true; p.add(m); return m; };
  const S = (r, a, b, c) => new THREE.SphereGeometry(r, 18, 14).scale(a, b, c); // faces +x
  add(S(.42, 1.35, .95, .9), '#8a6f52', 0, 1.02, 0); add(S(.36, 1.1, .85, .92), '#efe4cf', .2, .95, 0);
  const neck = add(new THREE.CylinderGeometry(.15, .25, .55, 12), '#8a6f52', .42, 1.42, 0); neck.rotation.z = -.35;
  const head = new THREE.Group(); head.position.set(.55, 1.76, 0); body.add(head);
  add(S(.24, 1.1, .95, .9), '#7c6248', 0, 0, 0, head); const bk = add(new THREE.ConeGeometry(.085, .5, 10), '#3c3a38', .42, -.03, 0, head); bk.rotation.z = -Math.PI / 2 - .08;
  for (const s of [-1, 1]) { add(new THREE.SphereGeometry(.085, 12, 10), '#fff', .12, .06, .165 * s, head); add(new THREE.SphereGeometry(.045, 10, 8), '#15110d', .165, .065, .225 * s, head); add(S(.09, 1.3, .5, .4), '#3d86c6', -.04, .03, .2 * s, head); }
  for (let i = 0; i < 4; i++) { const c = add(new THREE.ConeGeometry(.055, .42 - i * .04, 6), '#3a2c20', -.02 - i * .09, .28 - i * .04, 0, head); c.rotation.z = .35 + i * .3; }
  add(new THREE.CylinderGeometry(.21, .24, .16, 14), '#1f8a55', .36, 1.3, 0).rotation.z = -.35; // scarf
  add(new THREE.BoxGeometry(.34, .5, .46), '#0f4a32', -.34, 1.34, 0).rotation.z = .25; add(new THREE.BoxGeometry(.12, .26, .34), '#b7e02f', -.53, 1.24, 0).rotation.z = .25; // backpack
  const tail = new THREE.Group(); tail.position.set(-.5, 1.02, 0); body.add(tail); for (let i = -1; i < 2; i++) { const t = add(new THREE.BoxGeometry(1, .05, .13), i ? '#5d4a37' : '#7c6248', -.45, .14, i * .1, tail); t.rotation.set(0, i * .14, -.3); }
  const wings = [-1, 1].map(s => { const g = new THREE.Group(); g.position.set(.02, 1.2, .36 * s); body.add(g); add(S(.3, 1.2, .75, .25), '#6d563f', -.08, -.15, 0, g); return g; });
  const legs = [-1, 1].map(s => { const g = new THREE.Group(); g.position.set(0, .72, .17 * s); root.add(g); add(new THREE.CylinderGeometry(.05, .04, .7, 8), '#c98a45', 0, -.35, 0, g); add(new THREE.BoxGeometry(.32, .05, .18), '#c98a45', .08, -.69, 0, g); return g; });
  root.add(body); scene.add(root); return { root, body, head, tail, wings, legs };
}

/* ---------- paths and routes ---------- */
let nodes = [], adj = [];
function buildGraph() {
  const id = new Map(), node = (x, y) => { const k = x.toFixed(1) + ',' + y.toFixed(1); if (!id.has(k)) { id.set(k, nodes.length); nodes.push([x, y]); adj.push([]); } return id.get(k); };
  const inW = p => p[0] > WORLD.x0 && p[0] < WORLD.x1 && p[1] > WORLD.y0 && p[1] < WORLD.y1;
  for (const r of D.roads) { const cost = isFoot(r) ? 1 : r.c === 'residential' ? 1.8 : 1.25; for (let i = 0; i < r.p.length - 1; i++) { const a = r.p[i], b = r.p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9)); let u = node(...a); for (let s = 1; s <= n; s++) { const q = s === n ? b : [a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n], v = node(...q), d = Math.hypot(nodes[u][0] - nodes[v][0], nodes[u][1] - nodes[v][1]); if (u !== v && clear(...nodes[u], ...nodes[v]) && inW(nodes[u]) && inW(nodes[v])) { adj[u].push([v, d, cost, isFoot(r)]); adj[v].push([u, d, cost, isFoot(r)]); } u = v; } } }
  // keep only the connected network
  const comp = new Int32Array(nodes.length).fill(-1); let best = 0, size = 0; for (let i = 0; i < nodes.length; i++) if (comp[i] < 0) { const q = [i]; comp[i] = i; let n = 0; while (q.length) { const u = q.pop(); n++; for (const [v] of adj[u]) if (comp[v] < 0) { comp[v] = i; q.push(v); } } if (n > size) { size = n; best = i; } }
  adj.forEach((a, i) => { if (comp[i] !== best) a.length = 0; });
}
const nearest = (x, y) => { let b = 0, d = 1e9; nodes.forEach((n, i) => { if (!adj[i].length) return; const q = Math.hypot(n[0] - x, n[1] - y); if (q < d) { d = q; b = i; } }); return b; };
const clear = (ax, ay, bx, by, cars) => { const d = Math.hypot(bx - ax, by - ay), rail = cars && (nearDeck(ax, ay) || RAMPS.some(r => Math.hypot(r[0] - ax, r[1] - ay) < 5)); for (let t = 0; t < d; t += rail && t < 3 ? .25 : .7) { const g = at(blocked, ax + (bx - ax) * t / d, ay + (by - ay) * t / d); if (g === 1 || g === 3 || (cars && g === 2 && (rail || t > 1.2))) return false; if (cars && !rail && t > 0 && solid(ax + (bx - ax) * t / d, ay + (by - ay) * t / d) && !solid(ax, ay)) return false; /* the bird is wider than the line */ if (rail && t < 3 && t > 0 && solid(ax + (bx - ax) * t / d, ay + (by - ay) * t / d)) return false; } return true; };
function plan(target) { // distances from every node to the target
  const n = nodes.length, cost = new Float64Array(n).fill(Infinity), next = new Int32Array(n).fill(-1), done = new Uint8Array(n), heap = [[0, nearest(...target)]]; cost[heap[0][1]] = 0;
  while (heap.length) { let m = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[m][0]) m = i; const [c, u] = heap[m]; heap[m] = heap[heap.length - 1]; heap.pop(); if (done[u]) continue; done[u] = 1; for (const [v, d, k] of adj[u]) if (c + d * k < cost[v]) { cost[v] = c + d * k; next[v] = u; heap.push([cost[v], v]); } }
  return { cost, next };
}
function trail(p, x, y, target) {
  let b = -1, s = Infinity; nodes.forEach((n, i) => { if (p.cost[i] === Infinity) return; const d = Math.hypot(n[0] - x, n[1] - y); if (d < 45 && d * 1.2 + p.cost[i] < s && clear(x, y, ...n, true)) { s = d * 1.2 + p.cost[i]; b = i; } });
  let off = null; if (b < 0) for (const r of [1, 2]) { for (let k = 0; k < 8; k++) { const u = x + Math.cos(k * .7854) * r, v = y + Math.sin(k * .7854) * r; if (solid(u, v) || solid((x + u) / 2, (y + v) / 2) || solid((x + 3 * u) / 4, (y + 3 * v) / 4)) continue; nodes.forEach((n, i) => { const d = Math.hypot(n[0] - u, n[1] - v); if (d < 45 && d * 1.2 + p.cost[i] < s && clear(u, v, ...n, true)) { s = d * 1.2 + p.cost[i]; b = i; off = [u, v]; } }); } if (b >= 0) break; }
  if (b < 0) { let q = 1e9; nodes.forEach((n, i) => { const d = Math.hypot(n[0] - x, n[1] - y); if (p.cost[i] < Infinity && d < q) { q = d; b = i; } }); }
  const L = [[x, y]]; if (off) L.push(off); if (Math.hypot(target[0] - x, target[1] - y) > 16 || !clear(x, y, ...target, true)) for (let u = b, g = 0; u >= 0 && g < 900; u = p.next[u], g++) L.push(nodes[u]); L.push(target); return L;
}
const len = L => L.reduce((s, p, i) => i ? s + Math.hypot(p[0] - L[i - 1][0], p[1] - L[i - 1][1]) : 0, 0);

/* ---------- people and geese ---------- */
let folk = [], folkM, geese = [], gooseM;
function buildLife() {
  const G = new Geo(), leg = new THREE.BoxGeometry(.17, .8, .17).translate(0, -.4, 0); G.add(new THREE.CapsuleGeometry(.23, .45, 4, 10).translate(0, 1.15, 0), '#fff'); G.add(new THREE.BoxGeometry(.2, .42, .34).translate(-.27, 1.22, 0), '#4b545c');
  const n = touch ? 34 : 60, m = () => new THREE.MeshLambertMaterial({ vertexColors: true }), P = () => new THREE.MeshLambertMaterial();
  folkM = { body: inst(geoOf(G), m(), n), head: inst(new THREE.SphereGeometry(.17, 12, 10).translate(0, 1.76, 0), P(), n), hair: inst(new THREE.SphereGeometry(.185, 12, 8, 0, 6.3, 0, 1.7).translate(-.03, 1.79, 0), P(), n), l: inst(leg, P(), n), r: inst(leg, P(), n) };
  const start = []; nodes.forEach((p, i) => { if (adj[i].some(e => e[3]) && Math.hypot(p[0], p[1] - 60) < 330) start.push(i); });
  const c = new THREE.Color(), pick = a => a[rnd() * a.length | 0];
  for (let i = 0; i < n; i++) { const a = pick(start); folk.push({ a, b: a, t: 1, d: 0, v: 1.2 + rnd() * .5, o: rnd() * 1.4 - .7, ph: rnd() * 6, ang: 0 }); folkM.body.setColorAt(i, c.set(pick(['#1f8a55', '#c4473a', '#2f5f9e', '#e0b13c', '#f0efe9', '#5a4a86', '#38424a', '#d98a9c']))); folkM.head.setColorAt(i, c.set(pick(['#f0c8a4', '#d9a47a', '#a8714a', '#7a4d32', '#5a3823']))); folkM.hair.setColorAt(i, c.set(pick(['#1d1713', '#3d2817', '#7a5230', '#c79a56', '#262626']))); c.set(pick(['#2f3d55', '#24282d', '#6b6250'])); folkM.l.setColorAt(i, c); folkM.r.setColorAt(i, c); }
  const g = new Geo(), sph = (r, a, b, d, x, y, col) => g.add(new THREE.SphereGeometry(r, 12, 8).scale(a, b, d).translate(x, y, 0), col); sph(.28, 1.5, .9, .95, 0, .5, '#8d7b66'); sph(.2, 1, .9, .9, .28, .48, '#d8cbb6'); sph(.12, 1.3, .7, .7, -.42, .55, '#f3f1ea'); g.add(new THREE.CylinderGeometry(.05, .08, .5, 8).translate(.38, .82, 0), '#1c1b1a'); sph(.09, 1.3, 1, .9, .43, 1.08, '#1c1b1a'); sph(.06, 1, .8, 1.5, .4, 1.03, '#f3f1ea'); g.add(new THREE.ConeGeometry(.035, .14, 6).rotateZ(-1.57).translate(.58, 1.07, 0), '#1c1b1a'); g.box(0, .13, .08, .04, .26, .04, '#2a2623'); g.box(0, .13, -.08, .04, .26, .04, '#2a2623');
  for (const [cx, cy] of [[-287, -100], [-156, -140], [-30, 14], [20, 140]]) for (let i = 0; i < 6; i++) { const x = cx + rnd() * 14 - 7, y = cy + rnd() * 10 - 5; if (!at(blocked, x, y)) geese.push({ x, y, h: 0, a: rnd() * 6, fly: 0 }); }
  gooseM = inst(geoOf(g), m(), geese.length);
}
function put2(m, i, x, h, y, a, swing) { dummy.position.set(x, h, -y); dummy.rotation.set(0, a, swing); dummy.scale.setScalar(1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); }
function life(dt, t) {
  folk.forEach((f, i) => {
    f.t += dt * f.v / Math.max(f.d, .1);
    if (f.t >= 1) { const from = f.a, u = f.b, o = adj[u].filter(e => e[3] && e[0] !== from), pick = o.length ? o : adj[u]; f.a = u; f.b = pick[Math.random() * pick.length | 0]?.[0] ?? u; f.d = Math.hypot(nodes[f.b][0] - nodes[u][0], nodes[f.b][1] - nodes[u][1]); f.t = 0; }
    const A = nodes[f.a], B = nodes[f.b], want = Math.atan2(B[1] - A[1], B[0] - A[0]); let da = want - f.ang; da = Math.atan2(Math.sin(da), Math.cos(da)); f.ang += da * Math.min(1, dt * 7);
    const x = A[0] + (B[0] - A[0]) * f.t - Math.sin(f.ang) * f.o, y = A[1] + (B[1] - A[1]) * f.t + Math.cos(f.ang) * f.o, s = Math.sin(t * 6 * f.v / 1.4 + f.ph), hop = Math.abs(s) * .04, q = groundAt(x, y); f.x = x; f.y = y;
    for (const k of ['body', 'head', 'hair']) put2(folkM[k], i, x, hop + q, y, f.ang, 0);
    const lx = Math.sin(f.ang) * .11, ly = -Math.cos(f.ang) * .11; put2(folkM.l, i, x + lx, .82 + q, y + ly, f.ang, s * .55); put2(folkM.r, i, x - lx, .82 + q, y - ly, f.ang, -s * .55);
  }); for (const k in folkM) folkM[k].instanceMatrix.needsUpdate = true;
  geese.forEach((g, i) => {
    const dx = g.x - me.x, dy = g.y - me.y; if (!g.fly && Math.hypot(dx, dy) < 5) { g.fly = 1.6 + Math.random(); g.a = Math.atan2(dy, dx) + Math.random() - .5; }
    if (g.fly > 0) { g.fly -= dt; const nx = g.x + Math.cos(g.a) * 8 * dt, ny = g.y + Math.sin(g.a) * 8 * dt; if (inWorld(nx, ny) && at(blocked, nx, ny) !== 1) { g.x = nx; g.y = ny; } else g.a += 2; g.h = Math.min(2.4, g.h + 4 * dt); if (g.fly <= 0) g.fly = 0; } else { g.h = Math.max(at(blocked, g.x, g.y) === 3 ? -.25 : 0, g.h - 3 * dt); g.a += Math.sin(t * .5 + i) * dt * .3; }
    put2(gooseM, i, g.x, g.h + groundAt(g.x, g.y), g.y, g.a, g.h > .3 ? Math.sin(t * 22 + i) * .15 : Math.max(0, Math.sin(t + i * 2) - .7) * -.8);
  }); gooseM.instanceMatrix.needsUpdate = true;
}

/* ---------- game state ---------- */
const me = { x: 12, y: -58, h: 0, vh: 0, vx: 0, vy: 0, a: Math.PI / 2, ph: 0 }, look = { yaw: Math.PI / 2, // start in front of the SCC
  pitch: .2, dist: 8, idle: 9 };
let find = null, way = null, wayMesh, spotMesh, inside = null, near2 = '', mode = 'start', dest = null, route = null, race = null, bird, beacon, feathers = [], featherM, tNow = 0, shown = '';
const KEY = 'cod-campus-walk'; let save = { stamps: [], feathers: [], best: {} };
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) save = { ...save, ...s }; } catch { }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { } };
// floors joined by an opening count as one: a spot is closed only if every floor in view says so
let joined = [];
const indoorAt = (x, y) => { const c = inside.at(x, y); if (c === 1) for (const r of joined) { const d = r.at(x, y); if (d !== 1) return d; } return c; };
const hit = (x, y) => inside ? indoorAt(x, y) : at(blocked, x, y);
const inWorld = (x, y) => x > WORLD.x0 && x < WORLD.x1 && y > WORLD.y0 && y < WORLD.y1;
const mass = (x, y) => { // 0 free, 1 something low, 2 a wall
  if (inside) { let m = 0; for (const [a, b] of [[.28, 0], [-.28, 0], [0, .28], [0, -.28]]) { const c = indoorAt(x + a, y + b); if (c === 1 || c === 4) return 2; if (c === 2) m = 1; } return m; }
  return !solid(x, y) ? 0 : !inWorld(x, y) || [[.45, 0], [-.45, 0], [0, .45], [0, -.45]].some(([a, b]) => at(blocked, x + a, y + b) % 2 === 1) ? 2 : 1; };
const solid = (x, y) => { if (inside) { for (const [a, b] of [[.28, 0], [-.28, 0], [0, .28], [0, -.28]]) { const c = indoorAt(x + a, y + b); if (c === 1 || c === 4 || (c === 2 && me.h < .55)) return true; } return false; } if (!inWorld(x, y)) return true; const here = at(blocked, x, y); if (at(thread, x, y) && here !== 1 && here !== 3) return false; for (const [a, b] of [[.45, 0], [-.45, 0], [0, .45], [0, -.45]]) { const c = at(blocked, x + a, y + b); if (c === 1 || c === 3 || (c === 2 && me.h < 1.5)) return true; } return false; };
let toastT; function toast(s, ms = 1900) { const t = $('toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
const mins = m => { const n = Math.max(1, Math.round(m / 80)); return n + ' min walk'; }; // 80 m a minute
function goal() {
  const g = $('goal'), b = document.createElement('b'), s = document.createElement('span');
  if (race) { b.textContent = 'Get to ' + race.p.k; s.textContent = `${race.p.n}, ${Math.round(route?.m || 0)} m`; }
  else if (find && way) { b.textContent = find.name; s.textContent = way.hop ? way.m < 1.8 && !way.hop[4] ? wayName(way.hop) : `${Math.round(way.m)} m along the green line to ${way.hop[4] ? 'the stairs, then ' + (INSIDE[way.hop[1]].b === inside.key ? '' : INSIDE[way.hop[1]].b + ' ') + 'level ' + INSIDE[way.hop[1]].lv : INSIDE[way.hop[1]].b}` : `${Math.round(way.m)} m, follow the green line`; }
  else if (find && dest) { b.textContent = find.name; s.textContent = atDoor() ? `Go inside ${dest.k} and the line carries on` : `${Math.round(route?.m || 0)} m to ${dest.k}, ${mins(route?.m || 0)}`; }
  else if (dest) { b.textContent = dest.n; s.textContent = `${Math.round(route?.m || 0)} m, ${mins(route?.m || 0)}`; }
  else if (inside?.fl === 'SCC' && me.y > 22) { b.textContent = 'Berg Instructional Center'; s.textContent = `Level 1. ${inside.room || 'The halls lead to the SCC, SRC and SSC.'}`; }
  else if (inside) { b.textContent = PLACES.find(p => p.k === inside.key).n; s.textContent = `${inside.def.floor}. ${inside.room || 'Look around, the open doors lead into rooms.'}`; }
  else { b.textContent = 'Explore the campus'; s.textContent = `${save.stamps.length} of ${PLACES.length} places, ${save.feathers.length} of ${feathers.length} feathers. Tap the map for a route.`; }
  g.replaceChildren(b, s);
}
const atDoor = () => dest && Math.hypot(dest.door[0] - me.x, dest.door[1] - me.y) < 5;
function setDest(p, f = null) { if (inside && p) leave(true); find = f; way = null; if (wayMesh) wayMesh.visible = spotMesh.visible = false; dest = p; route = p ? { p: plan(p.door), at: 0, m: 0 } : null; if (!p) { routeMesh.visible = beacon.visible = false; } else { beacon.visible = true; beacon.position.set(p.door[0], 0, -p.door[1]); drawRoute(); } goal(); }
function drawRoute() {
  if (find && atDoor()) { routeMesh.visible = false; route.L = null; route.m = 0; return goal(); }
  const L = trail(route.p, me.x, me.y, dest.door); route.m = len(L); route.L = L;
  routeMesh.geometry.dispose(); routeMesh.geometry = drape(geoOf(ribbon([dense(L)], 1.5))); routeMesh.visible = true; goal();
}
const LOTS = { 'Fawell C': [-33, 262], 'Fawell B': [137, 262], 'Fawell D': [-250, 250], 'College 3': [-3, -120], 'College 2': [143, -100], 'College 1': [270, -120] };
function startRace() {
  if (inside) leave(true); hideStart(); const ls = Object.keys(LOTS), p = PLACES[Math.random() * 4 | 0], lot = ls[Math.random() * ls.length | 0], n = nodes[nearest(...LOTS[lot])]; let [x, y] = n;
  for (let r = 0; r < 12 && solid(x, y); r += .5) for (let a = 0; a < 6.3; a += .5) { const u = n[0] + Math.cos(a) * r, v = n[1] + Math.sin(a) * r; if (!solid(u, v)) { x = u; y = v; break; } }
  Object.assign(me, { x, y, h: 0, vx: 0, vy: 0 }); race = { p, lot, t: 0, wait: 2.2 }; setDest(p); race.limit = Math.ceil(route.m / 7.2 + 5);
  const q = route.L[Math.min(3, route.L.length - 1)]; look.yaw = me.a = Math.atan2(q[1] - y, q[0] - x); look.idle = 9; $('count').hidden = false; $('bRace').textContent = 'Quit race'; toast(`Parked in ${lot}. Class is in ${p.k}!`, 2400); goal();
}
function endRace(won) {
  const r = race; race = null; $('count').hidden = true; $('bRace').textContent = 'Late for class'; setDest(null); if (!r) return;
  if (won) { const k = r.lot + '>' + r.p.k, old = save.best[k], t = +r.t.toFixed(1), rec = !old || t < old; if (rec) { save.best[k] = t; store(); } toast(`Made it with ${(r.limit - r.t).toFixed(1)} s to spare` + (old ? rec ? '. New best!' : `. Best is ${old} s` : ''), 3200); } else if (won === false) toast('The door’s closed. Try another run', 2800);
}
function visit(p) { if (!save.stamps.includes(p.k)) { save.stamps.push(p.k); store(); toast(`${p.k} found, ${save.stamps.length} of ${PLACES.length}`); goal(); } }

/* ---------- going inside ---------- */
const rooms3d = {}, crowdN = 16; let walkers = [];
let uses = 0;
function interior(k) {
  let r = rooms3d[k]; if (!r) { r = rooms3d[k] = buildInterior(k, D.b.find(b => b.k === INSIDE[k].b), { tex, lift, shapeOf, small: touch }); r.fl = k; r.key = INSIDE[k].b; r.lift = r.def.lift || 0; r.group.position.y = r.lift; scene.add(r.group); }
  r.used = ++uses; return r;
}
function tidy() { // let go of the floors left longest ago; they are built again on the next visit
  const L = Object.values(rooms3d), idle = L.filter(r => r !== inside && !joined.includes(r) && !stacked.includes(r)).sort((a, b) => b.used - a.used);
  for (const r of idle.slice(touch ? 2 : 6)) { scene.remove(r.group); r.group.traverse(m => { m.geometry?.dispose(); m.material?.map?.dispose(); m.material?.dispose(); }); delete rooms3d[r.fl]; }
}
const floorC = document.createElement('canvas'); let floorOf = '';
function floorMap(r) { // same scale as the campus map, so the round map just swaps pictures
  const c = floorC; if (floorOf === r.fl) return c; floorOf = r.fl; c.width = mapC.width; c.height = mapC.height; const g = c.getContext('2d'); g.globalAlpha = .45; g.drawImage(mapC, 0, 0); g.globalAlpha = 1; g.setTransform(MS, 0, 0, -MS, -WORLD.x0 * MS, WORLD.y1 * MS);
  trace(g, r.outline); g.fillStyle = '#f7f3e8'; g.fill('evenodd'); for (const [q, col] of r.floors) { trace(g, [q]); g.fillStyle = col; g.fill(); } for (const q of r.shut) { trace(g, [q]); g.fillStyle = '#c9c4b6'; g.fill(); } g.strokeStyle = '#0a3323'; for (const [a, b] of r.walls) stroke(g, [a, b], .45); return c;
}
const fade = f => { const e = $('fade'); if (calm) return f(); e.classList.add('on'); setTimeout(() => { f(); e.classList.remove('on'); }, 220); };
function people(r) {
  if (r.crowd) return r.crowd; const list = r.crowd = [], b = r.outline[0]; for (let i = 0; i < 4000 && list.length < Math.min(crowdN, Math.max(3, Math.abs(area(b)) / 45 | 0)); i++) { const [x, y] = b[Math.random() * b.length | 0], u = x + Math.random() * 90 - 45, v = y + Math.random() * 60 - 30; if ([[0, 0], [.6, 0], [-.6, 0], [0, .6], [0, -.6]].every(([p, q]) => r.at(u + p, v + q) === 0)) list.push({ floor: r, x: u, y: v, a: Math.random() * 6.28, v: .8 + Math.random() * .7, ph: Math.random() * 6, rest: 0 }); }
  return list;
}
function unjoin() { for (const r of joined) r.group.visible = false; joined = []; }
const opens = fl => OPEN.filter(o => o[0] === fl || o[1] === fl);
function joinFloors() { // show the floors on the far side of nearby openings, and step onto one when the bird walks through
  for (const [lo, hi, ax, w, a, b] of opens(inside.fl)) { const p = ax ? me.y : me.x, q = ax ? me.x : me.y, on = p < w ? lo : hi; if (on !== inside.fl && Math.abs(p - w) < 3 && !race && q > a - .3 && q < b + .3) { const f = find, r = interior(on), o = inside; r.keep = o.keep; inside = r; joined = [...joined.filter(j => j !== r), o]; way = null; wayMesh.visible = spotMesh.visible = false; r.room = ''; goal(); if (f) guide(f); break; } }
  const L = opens(inside.fl).filter(([, , ax, w, a, b]) => Math.hypot(me.x - (ax ? (a + b) / 2 : w), me.y - (ax ? w : (a + b) / 2)) < (inside.def.lv > 1 ? 45 : 60)).map(o => interior(o[0] === inside.fl ? o[1] : o[0]));
  if (L.length !== joined.length || L.some(r => !joined.includes(r))) { for (const r of joined) if (!L.includes(r)) r.group.visible = false; joined = L; } for (const r of L) r.group.visible = true; inside.group.visible = true; walkers = [inside, ...L].flatMap(people);
  if (joined.at0 !== inside || joined.n !== joined.length) { joined.at0 = inside; joined.n = joined.length; for (const r of joined) r.group.position.y = inside.lift; inside.group.position.y = wayMesh.position.y = inside.lift; wayMesh.position.y += .08; for (const m in folkM) folkM[m].position.y = inside.lift; dig(inside); }
  const see = [inside, ...L], off = new Set(see.flatMap(r => [r.key, r.fl])); if (inside.fl === 'SCC') { if (me.y > 22 || me.x < 27.5 || me.y > -3) off.add('BIC'); } else if (see.some(r => ['SCC', 'SSC1', 'SSC3', 'BIC1'].includes(r.fl))) off.add('BIC'); if (inside.fl === 'SRC1') off.add('SSC'); for (const s in shells) shells[s].visible = !off.has(s); // hide the outside walls of the buildings you are looking through
}
// Stairs you walk up and down: the floor at the other end is drawn in place, and halfway the bird belongs to it
const along = (t, u, v = 0) => [t.x + Math.cos(t.a) * u - Math.sin(t.a) * v, t.y + Math.sin(t.a) * u + Math.cos(t.a) * v];
const onStair = (x, y) => { for (const t of inside.stairs) { const c = Math.cos(t.a), s = Math.sin(t.a), u = (x - t.x) * c + (y - t.y) * s, v = (y - t.y) * c - (x - t.x) * s; if (u > 0 && u < t.l + (t.land || 0) && Math.abs(v) < t.w / 2) return [t, !t.land ? u : u > t.l ? t.l : v < 0 ? u : 2 * t.l - u, t.land ? 2 * t.l : t.l]; } return null; }; // the stairs, how far up them, how long they are
const stairH = (x, y) => { const o = onStair(x, y); if (!o) return 0; const [t, u, l] = o; return t.up ? t.rise * u / l + .1 * Math.min(1, u) : -t.rise * (1 - u / l) + .1 * Math.min(1, l - u); };
function climb() {
  const o = !race && onStair(me.x, me.y); if (!o || (o[0].up ? o[1] < o[2] / 2 + .2 : o[1] > o[2] / 2 - .2)) return;
  const f = find, was = inside, r = interior(o[0].to); r.keep = was.keep; unjoin(); inside = r; r.group.visible = true; me.g = stairH(me.x, me.y); way = null; wayMesh.visible = spotMesh.visible = false; r.room = '';
  walkway.position.y = r.def.lv > 1 ? -TH - .02 : 0; walkway.visible = r.def.lv > 1; toast(`${r.key}, level ${r.def.lv}`); goal(); if (f) guide(f);
}
let stacked = []; // floors drawn above or below through a stairwell
function stackFloors() {
  const near = inside.stairs.filter(t => { const [x, y] = along(t, t.l / 2); return Math.hypot(x - me.x, y - me.y) < (inside.fl === 'SSC3' ? 44 : 20); }), now = near.map(t => interior(t.to)), shown = [inside, ...joined];
  const past = near.flatMap((t, i) => now[i].stairs.filter(q => q.id !== t.id && q.up === t.up && Math.hypot(q.x - t.x, q.y - t.y) < 12 && !shown.includes(interior(q.to))).map(q => [q, now[i], interior(q.to)])); // the flight after that, in the same stairwell
  now.push(...past.map(p => p[2]));
  for (const r of stacked) if (!now.includes(r) && !shown.includes(r)) r.group.visible = false; stacked = now;
  for (const r of [...shown, ...now]) { r.high.visible = r.deep.visible = true; for (const t of r.stairs) t.shut.visible = true; }
  near.forEach((t, i) => { const r = now[i]; r.group.visible = true; r.group.position.y = inside.lift + (t.up ? t.rise : -t.rise); (t.up ? r : inside).deep.visible = false; (t.up ? inside : r).high.visible = t.up; for (const q of [...inside.stairs, ...r.stairs]) if (q.id === t.id) q.shut.visible = false; });
  for (const [t, m, r] of past) { r.group.visible = true; r.group.position.y = m.group.position.y + (t.up ? t.rise : -t.rise); (t.up ? r : m).deep.visible = false; r.high.visible = t.up; for (const q of [...m.stairs, ...r.stairs]) if (q.id === t.id) q.shut.visible = false; }
  dig(inside.lift ? now.find((r, i) => near[i] && !near[i].up && !r.lift) || inside : inside);
}
function unstack() { for (const r of stacked) r.group.visible = false; stacked = []; }
function dig(r) {
  const V = r.lift ? [] : r.voids.length > 4 ? r.voids.map(p => [Math.hypot(p[0][0] - me.x, p[0][1] - me.y), p]).sort((a, b) => a[0] - b[0]).map(e => e[1]) : r.voids; // the four closest
  pits.value.forEach((v, i) => { const p = V[i]; p ? v.set(Math.min(...p.map(q => q[0])), Math.min(...p.map(q => -q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => -q[1]))) : v.set(0, 0, 0, 0); });
}
function show(k, [x, y], yaw) { // put the bird on a floor, whichever floor it was on before
  unstack(); me.g = 0;
  const r = interior(k), o = inside; if (o) o.group.visible = false; else r.keep = look.dist; if (o) r.keep = o.keep; inside = r; r.group.visible = true; way = null; wayMesh.visible = spotMesh.visible = false; wayMesh.position.y = .08 + r.lift; for (const m in folkM) folkM[m].position.y = r.lift;
  dig(r);
  Object.assign(me, { x, y, h: 0, vh: 0, vx: 0, vy: 0, a: yaw }); Object.assign(look, { yaw, pitch: .15, dist: 4.8, idle: 9 }); r.room = '';
  unjoin(); r.crowd = null; walkers = people(r);
  walkway.position.y = r.def.lv > 1 ? -TH - .02 : 0; walkway.visible = r.def.lv > 1;
  gooseM.visible = featherM.visible = false; toast(r.key + ', ' + r.def.floor.split(',')[0].toLowerCase());
}
function enter(k) { if (race || inside) return; const d = INSIDE[k], f = find?.k === d.b ? find : null; setDest(null); show(k, d.spot, d.yaw); goal(); if (f) guide(f); }
// ways off this floor: [spot, floor it leads to, spot there, facing there, stairs?]
const waysOut = fl => LINKS.flatMap(([a, p, pa, b, q, qa, st], i) => a === fl ? [[p, b, q, qa, st, i]] : b === fl ? [[q, a, p, pa, st, i]] : []);
function hopTo(from, to) { const seen = new Set([from]); let q = waysOut(from).map(w => [w, w]); while (q.length) { const nx = []; for (const [first, w] of q) { if (w[1] === to) return first; if (seen.has(w[1])) continue; seen.add(w[1]); nx.push(...waysOut(w[1]).map(z => [first, z])); } q = nx; } return null; }
const wayName = w => { const d = INSIDE[w[1]]; if (!w[4] && (w[1] === 'SCC' || w[1] === 'BIC1')) return 'Walk into BIC level 1'; return w[4] ? `Take the stairs to ${d.b === inside?.key ? '' : d.b + ' '}level ${d.lv}` : `Walk into ${d.b}`; };
function cross(w) { const f = find; show(w[1], w[2], w[3]); goal(); if (f) guide(f); }
function leave(quiet) {
  const r = inside; if (!r) return; unjoin(); unstack(); me.g = 0; for (const s in shells) shells[s].visible = true; walkway.position.y = 0; walkway.visible = true; inside = null; find = way = null; wayMesh.visible = spotMesh.visible = false; pits.value.forEach(v => v.set(0, 0, 0, 0)); for (const m in folkM) folkM[m].position.y = 0; r.group.visible = false; shells.BIC.visible = shells[r.key].visible = true; const p = PLACES.find(q => q.k === r.key), d = INSIDE[r.key]; Object.assign(me, { x: p.door[0], y: p.door[1], h: 0, vh: 0, vx: 0, vy: 0, a: d.yaw + Math.PI }); Object.assign(look, { yaw: me.a, pitch: .2, dist: r.keep, idle: 9 });
  gooseM.visible = featherM.visible = true; if (!quiet) goal();
}
// other outside doors: [floor, name on the door, spot outside, facing in, spot inside]
const nearSide = () => inside ? SIDE.find(d => d[0] === inside.fl && Math.hypot(d[4][0] - me.x, d[4][1] - me.y) < 2.6) : SIDE.find(d => Math.hypot(d[2][0] - me.x, d[2][1] - me.y) < 2.8);
const doorNear = () => { if (mode !== 'play' || race || !$('map').hidden) return ''; const sd = nearSide(); if (sd) return { side: sd }; if (inside) { const w = waysOut(inside.fl).find(w => (!w[4] && !opens(inside.fl).some(o => o[0] === w[1] || o[1] === w[1])) && Math.hypot(w[0][0] - me.x, w[0][1] - me.y) < 2.4); return w || (Math.hypot(inside.def.gap[0] - me.x, inside.def.gap[1] - me.y) < 7 ? 'out' : ''); } return PLACES.find(p => INSIDE[p.k] && Math.hypot(p.door[0] - me.x, p.door[1] - me.y) < 6)?.k || ''; };
function throughSide(d) {
  if (inside) { leave(true); Object.assign(me, { x: d[2][0], y: d[2][1], a: d[3] + Math.PI }); me.g = groundAt(me.x, me.y); look.yaw = me.a; return goal(); }
  const f = find && (find.fl === d[0] || hopTo(d[0], find.fl)) ? find : null; setDest(null); show(d[0], d[4], d[3]); goal(); if (f) guide(f);
}
function threshold() {
  if (inside) { climb(); joinFloors(); stackFloors(); } tidy();
  const g = doorNear(), n = g?.side ? (inside ? `Go outside by ${g.side[1]}` : `Go inside by ${g.side[1]}`) : Array.isArray(g) ? wayName(g) : g === 'out' ? 'Go outside' : g && 'Go inside ' + g, b = $('door'); if (n !== near2) { near2 = n; b.hidden = !n; if (n) b.textContent = n; }
  if (inside?.fl === 'SCC') { const n = me.y > 22; if (n !== inside.north) { inside.north = n; goal(); } } // the hallway to BIC runs under it
  if (inside) { const q = inside.rooms.find(r => Math.hypot(r.c[0] - me.x, r.c[1] - me.y) < 5.5), l = q?.label ? 'You’re by ' + (/^(Classroom|Lab|Computer lab)$/.test(q.label) ? 'a ' + q.label.toLowerCase() : 'the ' + q.label).replace(/the (\d)/, 'room $1') + '.' : ''; if (l !== inside.room) { inside.room = l; goal(); } }
}
const useDoor = () => { const n = doorNear(); if (n) fade(() => n.side ? throughSide(n.side) : Array.isArray(n) ? cross(n) : n === 'out' ? leave() : enter(n)); };
$('door').onclick = useDoor;
function crowd(dt, t) {
  for (let i = 0; i < folk.length; i++) {
    const w = walkers[i]; if (!w) { for (const k in folkM) put2(folkM[k], i, 0, -60, 0, 0, 0); continue; }
    if (w.rest > 0) w.rest -= dt; else { const R = w.floor || inside, ok = a => [.5, 1].every(d => R.at(w.x + Math.cos(a) * d, w.y + Math.sin(a) * d) === 0) && R.at(w.x + Math.cos(a + .7) * .5, w.y + Math.sin(a + .7) * .5) === 0 && R.at(w.x + Math.cos(a - .7) * .5, w.y + Math.sin(a - .7) * .5) === 0; if (ok(w.a)) { w.x += Math.cos(w.a) * w.v * dt; w.y += Math.sin(w.a) * w.v * dt; if (Math.random() < dt * .05) w.rest = 2 + Math.random() * 6; } else { const o = [1.57, -1.57, .8, -.8, 3.14].filter(d => ok(w.a + d)); w.a += o.length ? o[Math.random() * Math.min(2, o.length) | 0] : .4; } }
    const go = w.rest > 0 ? 0 : 1, s = Math.sin(t * 6 * w.v / 1.2 + w.ph) * go; w.r = (w.r ?? w.a) + Math.atan2(Math.sin(w.a - (w.r ?? w.a)), Math.cos(w.a - (w.r ?? w.a))) * Math.min(1, dt * 7); for (const k of ['body', 'head', 'hair']) put2(folkM[k], i, w.x, .05 + Math.abs(s) * .03, w.y, w.r, 0);
    const lx = Math.sin(w.r) * .11, ly = -Math.cos(w.r) * .11; put2(folkM.l, i, w.x + lx, .86, w.y + ly, w.r, s * .55); put2(folkM.r, i, w.x - lx, .86, w.y - ly, w.r, -s * .55);
  } for (const k in folkM) folkM[k].instanceMatrix.needsUpdate = true;
}

/* ---------- find a room ---------- */
const KIND = { area: 'Open area', desk: 'Office', news: 'Student newspaper', council: 'Student council', mag: 'Student magazine', viz: 'Computer lab', shop: 'Store', brew: 'Coffee and seats', gallery: 'Gallery', den: 'Student space', class: 'Classroom', comp: 'Computer classroom', lab: 'Lab', clinic: 'Clinical lab', hall: 'Large room', library: 'Library', commons: 'Study space', lounge: 'Sitting area', shut: 'Closed inside, the route ends at the door' };
const LEVELS = {}; for (const d of Object.values(INSIDE)) (LEVELS[d.b] ??= []).push(d.lv); for (const k in LEVELS) LEVELS[k].sort(); // the floors that are built, and so the first digits of their room numbers
const ROOMS = Object.entries(INSIDE).flatMap(([fl, d]) => { const k = d.b, seen = new Set(['', 'Classroom', 'Offices']); return [...d.parts.flatMap(p => p.rooms), ...blocksOf(fl)].filter(r => !seen.has(r[1]) && seen.add(r[1])).map(([kind, label]) => ({ k, fl, label, kind, name: `${k} ${label}${label === 'Restrooms' && LEVELS[k].length > 1 ? `, level ${d.lv}` : ''}`, hay: `${label} ${KIND[kind]} ${label === 'Restrooms' ? 'bathroom toilet washroom' : ''}`.toLowerCase().split(/[^a-z0-9]+/) })); });
function search(q) { // [rooms, note, building to lead to instead]
  let s = q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), k = ''; const m = s.match(/^(bic|src|ssc|scc|hsc)(?![a-z])\s*(.*)$/); if (m) { k = m[1].toUpperCase(); s = m[2]; } s = s.replace(/^(room|rm)\b\s*/, '').replace(/^(\d)\s+([a-h])\s*(?=\d)/, '$1$2'); const words = s.split(' ').filter(Boolean);
  if (!k && !words.length) return [[], '', null];
  const got = ROOMS.filter(r => (!k || r.k === k) && words.every(w => r.hay.some(h => h.startsWith(w)))), num = words.find(w => /^\d([a-h])?\d+[a-z]?$/.test(w)); if (got.length) return [got, '', null];
  if (!num) return [[], 'No room by that name. Try a room number, or a word like library.', null]; if (num.length < 3) return [[], 'Keep typing the room number.', null];
  if (!k) return [[], `${num.toUpperCase()} isn’t in this map. Put the building first, like BIC ${num.toUpperCase()}, to be led to its entrance.`, null];
  return [[], !LEVELS[k].includes(+num[0]) && num.length > 3 ? `${k} ${num.toUpperCase()} should be on level ${num[0]}. Only level${LEVELS[k].length > 1 ? 's' : ''} ${LEVELS[k].join(' and ')} of ${k} ${LEVELS[k].length > 1 ? 'are' : 'is'} built so far.` : `${k} ${num.toUpperCase()} isn’t in this map.`, inside?.key === k ? null : k];
}
function seek(r) { closeMap(); if (inside && (inside.fl === r.fl || hopTo(inside.fl, r.fl))) guide(r); else { setDest(PLACES.find(p => p.k === r.k), r); toast('Follow the line to ' + r.k); } }
// Distance from the room to every spot on the floor, so the line can be redrawn from anywhere. Costs rise near walls to keep it mid-corridor.
function guide(f) {
  const I = inside, { w, h } = I, N = w * h, XY = i => [I.x0 + (i % w + .5) / 4, I.y1 - ((i / w | 0) + .5) / 4], cell = (x, y) => Math.floor((I.y1 - y) * 4) * w + Math.floor((x - I.x0) * 4), D8 = [1, -1, w, -w, w + 1, w - 1, 1 - w, -w - 1];
  if (!I.room3) { // clearance in cells, 0 to 5; the outermost cells are always wall
    const c = new Uint8Array(N).fill(5); let ring = []; for (let i = 0; i < N; i++) if (I.at(...XY(i)) % 3) { c[i] = 0; ring.push(i); }
    for (let d = 1; d < 5; d++) { const nx = []; for (const i of ring) for (const o of D8) if (c[i + o] === 5) { c[i + o] = d; nx.push(i + o); } ring = nx; }
    const ok = new Uint8Array(N), q = [cell(...I.def.spot)]; ok[q[0]] = 1; while (q.length) { const i = q.pop(); for (const o of [1, -1, w, -w]) if (c[i + o] > 1 && !ok[i + o]) { ok[i + o] = 1; q.push(i + o); } } I.room3 = { c, ok };
  }
  const hop = f.fl === I.fl ? null : hopTo(I.fl, f.fl), goals = hop ? [[f.label, ...(hop[4] ? (t => t.land ? along(t, .85, (t.up ? -1 : 1) * t.w / 4) : along(t, t.up ? .85 : .15))(I.stairs.find(t => t.to === hop[1] && t.id === hop[5])) : hop[0])]] : I.spots; const { c, ok } = I.room3, snap = (x, y, R) => { let b = -1, bd = R; const n = R * 4 | 0, m = cell(x, y); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const d = Math.hypot(i, j) / 4, q = m + j * w + i; if (d < bd && ok[q]) { bd = d; b = q; } } return b; };
  const dist = new Int32Array(N).fill(1e9), next = new Int32Array(N).fill(-1), B = [], push = (i, d) => (B[d] ??= []).push(i); for (const [l, x, y] of goals) if (l === f.label) { const i = snap(x, y, 6); if (i >= 0) { dist[i] = 0; push(i, 0); } }
  for (let d = 0; d < B.length; d++) { const b = B[d]; if (!b) continue; for (const i of b) if (dist[i] === d) D8.forEach((o, n) => { const j = i + o; if (!ok[j] || (n > 3 && !(ok[i + (n === 4 || n === 5 ? w : -w)] && ok[i + (n === 4 || n === 6 ? 1 : -1)]))) return; const e = d + (n < 4 ? 10 : 14) + (5 - c[j]) * 5; if (e < dist[j]) { dist[j] = e; next[j] = i; push(j, e); } }); B[d] = null; }
  find = f; way = { at: 0, m: 0, next, XY, snap, L: null, hop }; drawWay();
}
function drawWay() {
  let i = way.snap(me.x, me.y, 4), m = 0; if (i < 0) return; const P = [way.XY(i)]; while ((i = way.next[i]) >= 0) P.push(way.XY(i));
  const S = P.map((_, j) => { let x = 0, y = 0, n = 0; const r = Math.min(3, j, P.length - 1 - j); for (let k = j - r; k <= j + r; k++) { x += P[k][0]; y += P[k][1]; n++; } return [x / n, y / n]; }); way.L = S.filter((_, j) => j % 3 === 0 || j === S.length - 1); m = way.m = len(way.L); const end = P[P.length - 1];
  if (m < 1.8 && way.hop) { wayMesh.visible = false; return goal(); }
  if (m < 1.8) { const f = find; find = way = null; wayMesh.visible = spotMesh.visible = false; toast(f.kind === 'shut' ? `${f.label}. The door stays shut in here` : 'You’re at ' + f.label, 2600); return goal(); }
  wayMesh.geometry.dispose(); wayMesh.geometry = geoOf(ribbon([way.L], .6)); { const p = wayMesh.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + stairH(p.getX(i), -p.getZ(i))); } wayMesh.visible = spotMesh.visible = true; spotMesh.position.set(end[0], inside.lift + stairH(...end), -end[1]); goal();
}
function hunt() {
  const q = $('q').value, [got, note, to] = search(q), row = (t, u, f) => { const b = document.createElement('button'), s = document.createElement('small'); b.type = 'button'; b.textContent = t; s.textContent = u; b.append(s); b.onclick = f; return b; }, on = !!q.trim(), n = document.createElement('p'); n.textContent = note || (got.length > 24 ? `${got.length} rooms match, here are the first 24.` : '');
  $('sheet').hidden = $('list').hidden = on; $('found').hidden = !on; const rows = got.slice(0, 24).map(r => row(r.name, KIND[r.kind], () => seek(r))); if (to) { const p = PLACES.find(p => p.k === to); rows.push(row(`Lead me to the ${to} entrance`, p.n, () => { closeMap(); setDest(p); })); } $('found').replaceChildren(...(n.textContent ? [n] : []), ...rows);
}
$('q').oninput = hunt; $('seek').onsubmit = e => { e.preventDefault(); $('found').querySelector('button')?.click(); }; $('bFind').onclick = () => openMap(true);

/* ---------- input ---------- */
const keys = new Set(), stick = { id: null, x: 0, y: 0 }, drag = new Map(); let pinch = 0;
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase();
  if (k === 'escape' && !$('map').hidden) return closeMap(); if (e.target.id === 'q') return; if (mode !== 'play' || !$('map').hidden) { if (k === 'm' && !$('map').hidden) closeMap(); return; }
  if (k === 'm') return openMap(); if (k === 'f') { e.preventDefault(); return openMap(true); } if (k === 'e') return useDoor(); if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { if (e.target.closest?.('button') && k === ' ') return; e.preventDefault(); } keys.add(k);
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase())); addEventListener('blur', () => keys.clear());
const view = $('view');
view.addEventListener('pointerdown', e => {
  if (mode !== 'play') return; document.activeElement?.blur?.(); view.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch' && e.clientX < innerWidth * .45 && stick.id === null) { Object.assign(stick, { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 }); const s = $('stick'); s.hidden = false; s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; s.firstElementChild.style.transform = ''; } else { drag.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; }
});
view.addEventListener('pointermove', e => {
  if (e.pointerId === stick.id) { let x = (e.clientX - stick.ox) / 50, y = (e.clientY - stick.oy) / 50; const m = Math.max(1, Math.hypot(x, y)); stick.x = x / m; stick.y = y / m; $('stick').firstElementChild.style.transform = `translate(${stick.x * 42}px,${stick.y * 42}px)`; return; }
  const p = drag.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; drag.set(e.pointerId, [e.clientX, e.clientY]);
  if (drag.size > 1) { const [a, b] = [...drag.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom((pinch - d) * .03); pinch = d; return; }
  look.yaw -= dx * .0052; look.pitch = Math.max(-.12, Math.min(1.25, look.pitch + dy * .004)); look.idle = 0;
});
const up = e => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; $('stick').hidden = true; } drag.delete(e.pointerId); pinch = 0; };
view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
const zoom = d => look.dist = Math.max(3.5, Math.min(38, look.dist + d)); view.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY * .012); }, { passive: false });
let hop = false; $('jump').addEventListener('pointerdown', e => { e.preventDefault(); hop = true; });
$('bTime').onclick = () => setTime(time + 1); $('bRace').onclick = () => race ? endRace() : startRace(); $('bGoRace').onclick = startRace; $('bGo').onclick = () => { hideStart(); look.yaw = me.a = Math.PI / 2; toast('You’re outside the SCC'); };
function hideStart() { mode = 'play'; $('start').hidden = true; $('hud').hidden = $('mini').hidden = false; $('jump').hidden = !touch; goal(); }

/* ---------- map ---------- */
let mapC; const MS = 3, mx = x => (x - WORLD.x0) * MS, my = y => (WORLD.y1 - y) * MS;
function paintMap() {
  mapC = document.createElement('canvas'); mapC.width = mx(WORLD.x1); mapC.height = my(WORLD.y0); const g = mapC.getContext('2d'); g.fillStyle = '#a9c98a'; g.fillRect(0, 0, mapC.width, mapC.height); g.save(); g.setTransform(MS, 0, 0, -MS, -WORLD.x0 * MS, WORLD.y1 * MS); g.lineCap = g.lineJoin = 'round';
  const F = (l, c) => { g.fillStyle = c; for (const r of l) { trace(g, r); g.fill('evenodd'); } }; F(D.prairie, '#d6c989'); F(D.water, '#62a9cb'); F(D.park.map(p => p.p), '#c3c6c6');
  F([[DECK]], '#ead9b4'); for (const r of RAMPS) { g.strokeStyle = '#dcc79c'; g.lineCap = 'butt'; stroke(g, [[r[0], r[1]], [r[2], r[3]]], r[4] * 2); } g.lineCap = 'round';
  for (const foot of [false, true]) for (const r of D.roads) if (isFoot(r) === foot && r.s !== 'parking_aisle') { g.strokeStyle = foot ? '#fff8e8' : '#8b9091'; stroke(g, r.p, foot ? 2.6 : roadW(r)); }
  F(D.b.filter(b => !b.k).map(b => b.p), '#b7b3a6'); F(D.b.filter(b => b.k).map(b => b.p), '#0f4a32'); g.restore();
  g.fillStyle = '#5a6061'; g.font = '700 27px Overpass,sans-serif'; g.textAlign = 'center'; for (const n in LOTS) g.fillText(n, mx(LOTS[n][0]), my(LOTS[n][1]) + (LOTS[n][1] > 0 ? -54 : 60));
}
const CENTER = { BIC: [115, 39], SRC: [-44, 108], SCC: [28, -22], HSC: [-239, 108], SSC: [43, 90], Plaza: [142, 106], Prairie: [-226, -40] };
let lastFocus; function openMap(typing) {
  if (race) return toast('No time for maps, follow the green line'); keys.clear(); lastFocus = document.activeElement; const c = $('sheet').firstElementChild, g = c.getContext('2d'); c.width = mapC.width; c.height = mapC.height; g.drawImage(inside ? floorMap(inside) : mapC, 0, 0);
  const RL = (way || route)?.L; if (RL) { g.strokeStyle = way ? '#4f9a00' : '#b7e02f'; g.lineWidth = way ? 5 : 11; g.lineCap = g.lineJoin = 'round'; g.beginPath(); RL.forEach(p => g.lineTo(mx(p[0]), my(p[1]))); g.stroke(); }
  const pos = (e, x, y) => { e.style.left = mx(x) / mapC.width * 100 + '%'; e.style.top = my(y) / mapC.height * 100 + '%'; return e; }, go = p => () => { closeMap(); setDest(p); };
  $('pins').replaceChildren(pos(document.createElement('i'), me.x, me.y), ...PLACES.map(p => { const b = document.createElement('button'); b.textContent = p.k; b.title = p.n; b.onclick = go(p); return pos(b, ...CENTER[p.k]); }));
  const list = PLACES.map(p => { const b = document.createElement('button'), s = document.createElement('small'), m = len(trail(plan(p.door), me.x, me.y, p.door)); b.textContent = p.n; s.textContent = `${Math.round(m)} m, ${mins(m)}${save.stamps.includes(p.k) ? ', visited' : ''}`; b.append(s); b.onclick = go(p); return b; });
  if (dest || find) { const b = document.createElement('button'); b.textContent = 'Clear my route'; b.className = 'main'; b.onclick = go(null); list.push(b); } $('list').replaceChildren(...list); $('q').value = ''; hunt(); $('map').hidden = false; $(typing === true ? 'q' : 'bClose').focus();
}
function closeMap() { $('map').hidden = true; lastFocus?.blur?.(); } $('bClose').onclick = closeMap; $('mini').onclick = () => openMap();
function mini() {
  const c = $('mini').firstElementChild, g = c.getContext('2d'), s = inside ? 1.5 : .62; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#a9c98a'; g.fillRect(0, 0, 300, 300); g.translate(150, 150); g.rotate(look.yaw - Math.PI / 2); g.scale(s, s); g.translate(-mx(me.x), -my(me.y)); g.drawImage(inside ? floorMap(inside) : mapC, 0, 0);
  const RL = (way || route)?.L; if (RL) { g.strokeStyle = way ? '#4f9a00' : '#b7e02f'; g.lineWidth = way ? 5 : 15; g.lineJoin = 'round'; g.beginPath(); RL.forEach(p => g.lineTo(mx(p[0]), my(p[1]))); g.stroke(); }
  g.translate(mx(me.x), my(me.y)); g.rotate(-me.a); if (inside) g.scale(.5, .5); g.fillStyle = '#fff'; g.strokeStyle = '#0a3323'; g.lineWidth = 6; g.beginPath(); g.moveTo(26, 0); g.lineTo(-17, 16); g.lineTo(-8, 0); g.lineTo(-17, -16); g.closePath(); g.stroke(); g.fill();
}

/* ---------- loop ---------- */
const labels = PLACES.map(p => { const s = document.createElement('span'); s.textContent = p.k; $('labels').append(s); return s; }), tmp = new THREE.Vector3(), head = new THREE.Vector3(); let camD = 8;
function unstick() { // never let the bird walk around inside a wall: put it on the nearest clear spot
  me.vx = me.vy = 0; for (let r = .15; r < 6; r += .15) for (let a = 0; a < 6.28; a += .26) { const x = me.x + Math.cos(a) * r, y = me.y + Math.sin(a) * r; if (!solid(x, y)) { me.x = x; me.y = y; return; } }
}
function step(dt) {
  tNow += dt; const t = tNow; let mxv = 0, myv = 0;
  if (mode === 'play' && $('map').hidden) { const K = (...k) => k.some(q => keys.has(q)) ? 1 : 0; mxv = K('d', 'arrowright') - K('a', 'arrowleft') + stick.x; myv = K('w', 'arrowup') - K('s', 'arrowdown') - stick.y; }
  if (race?.wait > 0) { race.wait -= dt; mxv = myv = 0; }
  const m = Math.min(1, Math.hypot(mxv, myv)), run = keys.has('shift') || Math.hypot(stick.x, stick.y) > .92, sp = m > .05 ? (run ? 9 : 4.8) * m : 0; let wx = 0, wy = 0;
  if (sp) { const a = Math.atan2(myv, mxv) - Math.PI / 2 + look.yaw; wx = Math.cos(a) * sp; wy = Math.sin(a) * sp; let da = a - me.a; da = Math.atan2(Math.sin(da), Math.cos(da)); me.a += da * Math.min(1, dt * 12); }
  const e = 1 - Math.exp(-dt * 10); me.vx += (wx - me.vx) * e; me.vy += (wy - me.vy) * e;
  const nx = me.x + me.vx * dt, ny = me.y + me.vy * dt, stuck = solid(me.x, me.y) && mass(me.x, me.y), free = (x, y) => stuck ? mass(x, y) < 2 : !solid(x, y);
  if (stuck === 2) unstick(); else { if (free(nx, me.y)) me.x = Math.max(WORLD.x0 + 1, Math.min(WORLD.x1 - 1, nx)); else me.vx = 0; if (free(me.x, ny)) me.y = Math.max(WORLD.y0 + 1, Math.min(WORLD.y1 - 1, ny)); else me.vy = 0; }
  if ((keys.has(' ') || hop) && me.h === 0 && mode === 'play') me.vh = 7.2; hop = false; me.vh -= 19 * dt; me.h = Math.max(0, me.h + me.vh * dt); if (me.h === 0) me.vh = 0;
  { const q = inside ? stairH(me.x, me.y) : groundAt(me.x, me.y), d = q - (me.g ?? q); if (Math.abs(d) > .5) me.h = Math.max(0, me.h - d); me.g = q; }
  const v = Math.hypot(me.vx, me.vy); me.ph += v * dt * 2.1; const sw = Math.sin(me.ph) * Math.min(1, v / 4);
  bird.root.position.set(me.x, me.h + (inside?.lift || 0) + me.g, -me.y); bird.root.rotation.y = me.a; bird.legs[0].rotation.z = sw * .95; bird.legs[1].rotation.z = -sw * .95; bird.body.position.y = Math.abs(Math.cos(me.ph)) * .06 * Math.min(1, v / 4) + Math.sin(t * 2) * .012; bird.body.rotation.z = -v * .022; bird.head.rotation.z = Math.sin(me.ph * 2) * .06 + v * .015; bird.tail.rotation.z = me.h ? -.5 : Math.sin(t * 1.7) * .08 - v * .02; bird.wings.forEach((w, i) => w.rotation.x = (i ? -1 : 1) * (me.h ? 1 + Math.sin(t * 30) * .5 : Math.min(.25, v * .03)));
  inside ? crowd(dt, t) : life(dt, t); spin.forEach(f => f(t)); water.material.map.offset.set(t * .008, t * .005); if (clouds && !calm) clouds.rotation.y = t * .0016;
  feathers.forEach((f, i) => { if (f.got) return; dummy.position.set(f.x, groundAt(f.x, f.y) + 1.35 + Math.sin(t * 2 + i) * .15, -f.y); dummy.rotation.set(.35, t * 1.6 + i, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); featherM.setMatrixAt(i, dummy.matrix); if (mode === 'play' && !inside && Math.hypot(f.x - me.x, f.y - me.y) < 1.8) { f.got = true; save.feathers.push(f.id); store(); toast(`Feather ${save.feathers.length} of ${feathers.length}`); put(featherM, i, 0, -50, 0, 0, .001); goal(); } }); featherM.instanceMatrix.needsUpdate = true;
  if (dest) { route.at -= dt; if (route.at <= 0) { route.at = .35; drawRoute(); } routeTex.offset.y = calm ? 0 : -t * 1.2 % 1; beacon.material.opacity = .28 + Math.sin(t * 3) * .07; if (atDoor()) { const p = dest; visit(p); if (find) { } else if (race) endRace(true); else { setDest(null); toast('You’re at ' + p.n); } } }
  if (way) { way.at -= dt; if (way.at <= 0) { way.at = .2; drawWay(); } }
  if (race && race.wait <= 0) { race.t += dt; const left = race.limit - race.t; $('count').textContent = Math.max(0, left).toFixed(1); $('count').classList.toggle('low', left < 8); if (left <= 0) endRace(false); } else if (race) { $('count').textContent = race.limit.toFixed(1); $('count').classList.remove('low'); }
  const near = mode === 'play' && !race && !inside && $('map').hidden ? PLACES.find(p => Math.hypot(p.door[0] - me.x, p.door[1] - me.y) < 11) : null; if ((near?.k || '') !== shown) { shown = near?.k || ''; const c = $('card'); c.hidden = !near; if (near) { visit(near); const h = document.createElement('h2'), q = document.createElement('p'); h.textContent = near.n; q.textContent = near.t; c.replaceChildren(h, q); } }
  threshold();
  // camera
  if (mode === 'start') { const a = 1.1 + (calm ? 0 : t * .035); cam.position.set(20 + Math.cos(a) * 190, 78, -(40 + Math.sin(a) * 190)); cam.lookAt(5, innerWidth < innerHeight ? -85 : 0, -50); }
  else {
    look.idle += dt; if (v > 1 && look.idle > 1.2 && !drag.size) { let da = me.a - look.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) < 2.4) look.yaw += da * Math.min(1, dt * 1.3); }
    const up = (inside?.lift || 0) + me.g; head.set(me.x, me.h + 1.75 + up, -me.y); const cp = Math.cos(look.pitch), dx = -Math.cos(look.yaw) * cp, dy = -Math.sin(look.yaw) * cp, dh = Math.sin(look.pitch); let d = look.dist;
    const roof = inside ? 3.45 : 17, gap = inside ? .3 : .7, far = inside ? Math.min(look.dist, 16) : look.dist; d = far; for (let s = .6; s < far; s += inside ? .15 : .4) if (hit(me.x + dx * s, me.y + dy * s) === 1 && head.y - (inside ? inside.lift : up) + dh * s < roof) { d = Math.max(inside ? .9 : 1.6, s - gap); break; }
    camD += (d - camD) * (d < camD ? 1 : Math.min(1, dt * 4)); cam.position.set(head.x + dx * camD, Math.max(.4 + (inside ? Math.min(up, inside.lift) : groundAt(head.x + dx * camD, -head.z + dy * camD)), head.y + dh * camD + .3), head.z - dy * camD); if (inside) { const o = onStair(me.x, me.y); if (o?.[0].up && !onStair(cam.position.x, -cam.position.z)) cam.position.y = Math.min(cam.position.y, inside.lift + 3.2); } cam.lookAt(head.x - dx * 3, head.y - Math.min(dh, .5) * 1.5, head.z + dy * 3);
  }
  sky.position.copy(cam.position); const f = mode === 'start' ? tmp.set(20, 0, -60) : tmp.set(me.x + Math.cos(look.yaw) * 38, 0, -(me.y + Math.sin(look.yaw) * 38)), q = mode === 'start' ? 2.6 : 1; if (sun.shadow.camera.right !== 95 * q) { Object.assign(sun.shadow.camera, { left: -95 * q, right: 95 * q, top: 95 * q, bottom: -95 * q }); sun.shadow.camera.updateProjectionMatrix(); }
  f.x = Math.round(f.x / 2) * 2; f.z = Math.round(f.z / 2) * 2; sun.target.position.copy(f); sun.position.copy(f).addScaledVector(sunDir, 260);
  cam.updateMatrixWorld(); const placed = []; PLACES.map((p, i) => ({ p, i, d: Math.hypot(p.door[0] - cam.position.x, p.door[1] + cam.position.z) })).sort((a, b) => (b.p === dest) - (a.p === dest) || a.d - b.d).forEach(({ p, i, d }) => { const c = p === dest ? p.door : CENTER[p.k], s = labels[i]; tmp.set(c[0], p.label, -c[1]).project(cam); const x = (tmp.x + 1) / 2 * innerWidth, y = (1 - tmp.y) / 2 * innerHeight, vis = tmp.z < 1 && Math.abs(tmp.x) < .96 && y > (innerWidth < 640 ? 130 : 78) && tmp.y > -.9 && $('map').hidden && !inside && (mode === 'start' ? x > innerWidth * .45 || y < innerHeight * .4 : d > 14) && placed.every(q => Math.abs(q[0] - x) > 66 || Math.abs(q[1] - y) > 30); s.style.visibility = vis ? 'visible' : 'hidden'; if (vis) { placed.push([x, y]); s.style.transform = `translate(${x | 0}px,${y | 0}px) translate(-50%,-50%)`; s.className = p === dest ? 'to' : ''; } });
  if (mode === 'play' && (frame++ & 1) === 0) mini();
}
let frame = 0, last = 0, slow = 0, n = 0, paused = false;
function tick(now) {
  if (paused) return; const raw = (now - last) / 1000; last = now; const dt = Math.min(.05, raw || .016); step(dt); renderer.shadowMap.autoUpdate = !inside; if (inside && frame % 30 === 0) renderer.shadowMap.needsUpdate = true; renderer.render(scene, cam);
  if (raw < .5) { slow += raw; if (++n === 60) { const f = slow / 60; if (f > .03 && dpr > .7) { dpr = Math.max(.7, dpr * .82); renderer.setPixelRatio(dpr); resize(); } n = slow = 0; } } requestAnimationFrame(tick);
}

/* ---------- boot ---------- */
async function boot() {
  const r = await fetch('campus.json'); if (!r.ok) throw Error('campus data ' + r.status); D = await r.json(); fixPaths(); await Promise.race([document.fonts?.load('800 20px Overpass'), new Promise(f => setTimeout(f, 2500))]).catch(() => { });
  const b = raster(g => { g.fillStyle = '#000'; for (const q of D.b) { trace(g, q.p); g.fill('evenodd'); } g.fillRect(8.5, -44.6, 15.5, 18); g.beginPath(); g.arc(142, 93, 8.8, 0, 7); g.fill(); g.fillRect(29.9, 113, 2.4, 4); g.fillRect(41.9, 113, 2.4, 4); }), w = raster(g => { g.fillStyle = '#000'; for (const q of D.water) { trace(g, q); g.fill('evenodd'); } });
  blocked = b.map((v, i) => v ? 1 : w[i] ? 3 : 0); tall = raster(g => { g.fillStyle = '#000'; for (const q of D.prairie) { trace(g, q); g.fill('evenodd'); } });
  paved = raster(g => { g.fillStyle = g.strokeStyle = '#000'; for (const p of D.park) { trace(g, p.p); g.fill('evenodd'); } for (const r of D.roads) stroke(g, r.p, roadW(r)); });
  lane = raster(g => { g.strokeStyle = '#000'; for (const r of D.roads) stroke(g, r.p, 3.2); g.fillStyle = '#000'; for (const p of PLACES) { g.beginPath(); g.arc(...p.door, 9, 0, 7); g.fill(); } }); // kept free of cars and trees
  thread = raster(g => { g.strokeStyle = '#000'; for (const r of D.roads) stroke(g, r.p, 1.2); }); // path centres that hug a wall stay walkable
  walkwayEdges(); buildGround(); buildGraph(); buildParking();
  routeTex = tex(64, 64, (g, W) => { g.fillStyle = '#b7e02f'; g.fillRect(0, 0, W, W); g.fillStyle = '#0f4a32'; g.beginPath(); g.moveTo(8, 22); g.lineTo(32, 46); g.lineTo(56, 22); g.lineTo(56, 34); g.lineTo(32, 58); g.lineTo(8, 34); g.fill(); }); routeTex.flipY = false; routeTex.needsUpdate = true;
  routeMesh = flat(new THREE.BufferGeometry(), { map: routeTex, emissive: '#6d8a10', emissiveIntensity: .6, depthTest: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }); routeMesh.renderOrder = 1; routeMesh.visible = false;
  buildBuildings(); buildWalkway(); buildPlants(); buildLamps(); buildClouds(); buildLife();
  beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 60, 24, 1, true).translate(0, 30, 0), new THREE.MeshBasicMaterial({ color: '#c8f03a', transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false, fog: false })); beacon.visible = false; scene.add(beacon);
  wayMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map: routeTex, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); wayMesh.position.y = .08; spotMesh = new THREE.Mesh(new THREE.CylinderGeometry(.45, .45, 3.3, 20, 1, true).translate(0, 1.7, 0), new THREE.MeshBasicMaterial({ color: '#8fce00', transparent: true, opacity: .45, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false })); for (const m of [wayMesh, spotMesh]) { m.frustumCulled = m.visible = false; scene.add(m); }
  // feathers: spread out along the walkable network
  const pool = nodes.map((p, i) => i).filter(i => adj[i].some(e => e[3]) && !solid(...nodes[i])), pick = [nearest(142, 118)]; while (pick.length < 13) { let bst = -1, bd = -1; for (const i of pool) { const d = Math.min(...pick.map(j => Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1]))); if (d > bd) { bd = d; bst = i; } } pick.push(bst); }
  feathers = pick.slice(1).map(i => ({ x: nodes[i][0], y: nodes[i][1], id: nodes[i].join() })); feathers.forEach(f => f.got = save.feathers.includes(f.id)); save.feathers = feathers.filter(f => f.got).map(f => f.id);
  const fs = new THREE.Shape(); fs.moveTo(0, -.6); fs.quadraticCurveTo(.34, 0, 0, .6); fs.quadraticCurveTo(-.34, 0, 0, -.6); featherM = inst(new THREE.ExtrudeGeometry(fs, { depth: .05, bevelEnabled: false }), new THREE.MeshLambertMaterial({ color: '#c8f03a', emissive: '#8fb81a', emissiveIntensity: .7 }), feathers.length); feathers.forEach((f, i) => f.got && put(featherM, i, 0, -50, 0, 0, .001));
  bird = makeBird(); setTime(0); paintMap();
  $('load').hidden = true; $('go').hidden = false; requestAnimationFrame(t => { last = t; tick(t); });
}
window.game = { LINKS, waysOut, hopTo, cross, show, ROOMS, search, seek, find: () => find, way: () => way, enter, leave, useDoor, INSIDE, inside: () => inside, interior, walkers: () => walkers, me, look, keys, PLACES, step, setTime, setDest, startRace, feathers: () => feathers, nodes, at: (x, y) => at(blocked, x, y), solid, race: () => race, route: () => route, draw: () => renderer.render(scene, cam), pause: v => { paused = v; if (!v) requestAnimationFrame(t => { last = t; tick(t); }); }, info: () => renderer.info.render };
boot().catch(e => { console.error(e); $('load').textContent = 'The campus didn’t load. Check your connection and reload the page.'; });
