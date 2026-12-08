'use strict';
/* ============================================================================
   LIFESTYLE AFRICAN — playable web prototype
   Top-down open-world: Gaborone streets, steal cars, traffic, pedestrians,
   SAPS police with wanted level, missions, money, radio.
   ==========================================================================*/
(() => {

// ---------------------------------------------------------------- constants
const TS = 48;              // tile size px
const MAP = 64;             // tiles per side
const WORLD = MAP * TS;     // 3072 px world
const BLOCK = 10;           // road grid period (tiles)
const BLOCKS = Math.floor(MAP / BLOCK); // full city blocks per side (6)
const CAR_MAX = 430;        // px/s
const FOOT_SPEED = 155;
const SPRINT_SPEED = 250;

// ---------------------------------------------------------------- utilities
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const rndi = (a, b) => Math.floor(rnd(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const dist = (ax, ay, bx, by) => Math.sqrt(dist2(ax, ay, bx, by));
const angTo = (ax, ay, bx, by) => Math.atan2(by - ay, bx - ax);
function angLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
// circle vs axis-aligned rect: push circle out, return {hit, nx, ny, depth}
function circleRect(cx, cy, r, rx, ry, rw, rh) {
  const nx = clamp(cx, rx, rx + rw);
  const ny = clamp(cy, ry, ry + rh);
  const dx = cx - nx, dy = cy - ny;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return null;
  if (d2 === 0) {
    // center inside the rect: push out through the nearest edge
    const left = cx - rx, right = rx + rw - cx, top = cy - ry, bottom = ry + rh - cy;
    const m = Math.min(left, right, top, bottom);
    if (m === left) return { nx: -1, ny: 0, depth: r + left, hx: rx, hy: cy };
    if (m === right) return { nx: 1, ny: 0, depth: r + right, hx: rx + rw, hy: cy };
    if (m === top) return { nx: 0, ny: -1, depth: r + top, hx: cx, hy: ry };
    return { nx: 0, ny: 1, depth: r + bottom, hx: cx, hy: ry + rh };
  }
  const d = Math.sqrt(d2);
  return { nx: dx / d, ny: dy / d, depth: r - d, hx: nx, hy: ny };
}

// ---------------------------------------------------------------- input
const keys = Object.create(null);
const pressed = new Set();
const KEY_CODES = new Set([
  'KeyW','KeyA','KeyS','KeyD','KeyE','KeyF','KeyR','KeyM','KeyH',
  'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight','Escape'
]);
function isDown(...codes) { return codes.some(c => keys[c]); }
function wasPressed(code) { return pressed.has(code); }

// ---------------------------------------------------------------- DOM
function el(id) { return document.getElementById(id); }
const DOM = {};
['game','money','health','stars','objective','prompt','speedo','speedval','cartype',
 'minimap','clock','radioinfo','toast','menuStart','pauseMenu','msgBusted','msgWasted',
 'btnPlay','btnContinue','btnResume','btnSave','btnQuit',
 'touchUI','joyZone','joyBase','joyKnob','tRun','tPunch','tBrake','tEnter','tRadio','tPause'
].forEach(id => DOM[id] = el(id));

// ---------------------------------------------------------------- canvas
const canvas = DOM.game;
const ctx = canvas.getContext('2d');
const mini = DOM.minimap;
const mctx = mini.getContext('2d');

let viewW = 0, viewH = 0, dpr = 1;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  viewW = window.innerWidth; viewH = window.innerHeight;
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
  canvas.style.width = viewW + 'px';
  canvas.style.height = viewH + 'px';
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- audio
const AudioSys = {
  ac: null, master: null, muted: false,
  engineOsc: null, engineGain: null, engineFilt: null,
  sirenOsc: null, sirenGain: null,
  station: 0, // 0 off, 1..3
  STATIONS: ['Off', 'Kalanga Beats', 'Kwaito FM', 'Seswai Jazz'],
  seqStep: 0, seqTimer: 0,
  SCALES: [
    null,
    [0, 3, 5, 7, 10, 12, 15, 17],           // minor pentatonic
    [0, 2, 4, 7, 9, 12, 14, 16],            // major
    [0, 2, 3, 7, 8, 12, 14, 15],            // phrygian-ish
  ],

  init() {
    if (this.ac) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ac = new AC();
      this.master = this.ac.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ac.destination);

      // engine
      this.engineGain = this.ac.createGain();
      this.engineGain.gain.value = 0;
      this.engineFilt = this.ac.createBiquadFilter();
      this.engineFilt.type = 'lowpass';
      this.engineFilt.frequency.value = 500;
      this.engineOsc = this.ac.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 60;
      this.engineOsc.connect(this.engineFilt);
      this.engineFilt.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOsc.start();

      // siren
      this.sirenGain = this.ac.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc = this.ac.createOscillator();
      this.sirenOsc.type = 'square';
      this.sirenOsc.frequency.value = 750;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.master);
      this.sirenOsc.start();
    } catch (e) { /* audio unavailable */ }
  },
  resume() { if (this.ac && this.ac.state === 'suspended') this.ac.resume(); },

  tone(freq, dur, type = 'sine', vol = 0.15, when = 0) {
    if (!this.ac || this.muted) return;
    const t = this.ac.currentTime + when;
    const o = this.ac.createOscillator();
    const g = this.ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, vol = 0.3, freq = 900) {
    if (!this.ac || this.muted) return;
    const t = this.ac.currentTime;
    const len = Math.floor(this.ac.sampleRate * dur);
    const buf = this.ac.createBuffer(1, len, this.ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ac.createBufferSource();
    src.buffer = buf;
    const f = this.ac.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = freq;
    const g = this.ac.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
  },
  jingle(win = true) {
    const seq = win ? [523, 659, 784, 1047] : [400, 320, 240];
    seq.forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.16, i * 0.09));
  },
  punch() { this.noise(0.12, 0.35, 600); },
  crash(v) { this.noise(0.25, clamp(v / 500, 0.1, 0.6), 400 + v); },
  cash() { this.tone(880, 0.09, 'square', 0.1); this.tone(1320, 0.14, 'square', 0.1, 0.08); },
  enterCar() { this.tone(220, 0.07, 'square', 0.12); },
  stationNext() { this.tone(600, 0.06, 'sine', 0.12); },

  update(dt, inCar, speed, wanted, nearestCopDist) {
    if (!this.ac || this.muted) {
      if (this.engineGain) this.engineGain.gain.value = 0;
      if (this.sirenGain) this.sirenGain.gain.value = 0;
      return;
    }
    // engine
    if (this.engineGain) {
      if (inCar) {
        const f = 55 + Math.abs(speed) * 0.32;
        this.engineOsc.frequency.setTargetAtTime(f, this.ac.currentTime, 0.05);
        this.engineFilt.frequency.setTargetAtTime(300 + Math.abs(speed) * 2, this.ac.currentTime, 0.05);
        this.engineGain.gain.setTargetAtTime(0.05 + Math.abs(speed) / CAR_MAX * 0.05, this.ac.currentTime, 0.1);
      } else {
        this.engineGain.gain.setTargetAtTime(0, this.ac.currentTime, 0.1);
      }
    }
    // siren
    if (this.sirenGain) {
      if (wanted > 0 && nearestCopDist < 950) {
        this.sirenGain.gain.setTargetAtTime(0.035, this.ac.currentTime, 0.2);
        const ph = (this.ac.currentTime % 0.8) < 0.4;
        this.sirenOsc.frequency.setTargetAtTime(ph ? 730 : 920, this.ac.currentTime, 0.03);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, this.ac.currentTime, 0.2);
      }
    }
    // radio sequencer
    if (this.station > 0 && inCar) {
      this.seqTimer -= dt;
      if (this.seqTimer <= 0) {
        this.seqTimer = 0.24;
        const scale = this.SCALES[this.station];
        const roots = [0, 5, 7];
        const base = 196 * Math.pow(2, roots[this.station - 1] / 12);
        const n = scale[this.seqStep % scale.length];
        const oct = (Math.floor(this.seqStep / scale.length) % 2) * 12;
        const freq = base * Math.pow(2, (n + oct) / 12);
        if (this.seqStep % 4 === 0) this.tone(freq / 2, 0.2, 'triangle', 0.05);
        this.tone(freq, 0.18, 'square', 0.03);
        if (this.seqStep % 8 === 3) this.tone(freq * 1.5, 0.1, 'sine', 0.04);
        this.seqStep++;
      }
    }
  }
};

// ---------------------------------------------------------------- world data
const isRoad = (tx, ty) => (tx % BLOCK < 2) || (ty % BLOCK < 2);
const isSidewalk = (tx, ty) => !isRoad(tx, ty) &&
  (tx % BLOCK === 2 || tx % BLOCK === 9 || ty % BLOCK === 2 || ty % BLOCK === 9);
const isPlazaTile = (tx, ty) => !isRoad(tx, ty) && !isSidewalk(tx, ty);

let buildings = [];   // {x,y,w,h,color,name,h2}
let trees = [];       // {x,y,r}
let blocks = [];      // {bx,by,type}
let buildGrid = null; // spatial hash of buildings
const GGRID = 128;    // cell px

function buildWorldData() {
  buildings = []; trees = []; blocks = [];
  const palettes = [
    ['#c96f4a', '#b0563a', '#d98a5f'], // terracotta
    ['#d9b26a', '#c49a52', '#e6c98a'], // sand
    ['#8d99a6', '#79848f', '#a8b3bd'], // concrete
    ['#6d8f7a', '#5a7a67', '#87a893'], // green
    ['#9b7bb8', '#8465a3', '#b394cd'], // painted purple
    ['#b3b8bf', '#9aa0a8', '#ccd1d6'], // light
  ];
  // sidewalk anchor for a block: local tiles (2,5) is always walkable pavement
  const names = {
    '2,2': 'Kgotla Plaza', '5,1': 'Northgate Mall', '5,3': 'Gaborone Main Mall',
    '2,4': 'Riverwalk', '4,4': 'Station', '5,5': 'Night Market',
    '1,3': 'Police HQ', '4,0': 'Hospital',
  };
  for (let bx = 0; bx < BLOCKS; bx++) {
    for (let by = 0; by < BLOCKS; by++) {
      const key = bx + ',' + by;
      let type = 'city';
      if (key === '3,3') type = 'park';
      else if (names[key]) type = 'poi';
      else if ((bx + by) % 5 === 0) type = 'park';
      else if (bx % 3 === 1 && by % 3 === 1) type = 'housing';
      blocks.push({ bx, by, type });

      const ox = bx * BLOCK * TS, oy = by * BLOCK * TS;
      const pal = pick(palettes);

      if (type === 'park') {
        for (let i = 0; i < 14; i++) {
          const tx = rndi(3, 8), ty = rndi(3, 8);
          trees.push({ x: ox + tx * TS + rnd(8, TS - 8), y: oy + ty * TS + rnd(8, TS - 8), r: rnd(11, 16) });
        }
        continue;
      }
      if (type === 'housing') {
        for (let hx = 0; hx < 3; hx++) {
          for (let hy = 0; hy < 3; hy++) {
            if (Math.random() < 0.22) continue;
            const w = TS * rnd(1.4, 1.9), h = TS * rnd(1.4, 1.9);
            buildings.push({
              x: ox + (3 + hx * 2) * TS + rnd(0, 6), y: oy + (3 + hy * 2) * TS + rnd(0, 6),
              w, h, color: pick(pal), name: null, h2: rnd(14, 26),
            });
          }
        }
        continue;
      }
      // city / poi: split 6x6 tile area (tiles 3..8) into 1-3 buildings
      const cells = [];
      const x0 = ox + 3 * TS, y0 = oy + 3 * TS, span = 6 * TS;
      const mode = rndi(0, 2);
      if (mode === 0) cells.push([x0, y0, span, span]);
      else if (mode === 1) {
        const cut = rnd(0.35, 0.65) * span;
        if (Math.random() < 0.5) {
          cells.push([x0, y0, cut, span], [x0 + cut, y0, span - cut, span]);
        } else {
          cells.push([x0, y0, span, cut], [x0, y0 + cut, span, span - cut]);
        }
      } else {
        const c1 = rnd(0.4, 0.6) * span, c2 = rnd(0.4, 0.6) * span;
        cells.push([x0, y0, c1, c2], [x0 + c1, y0, span - c1, c2],
                   [x0, y0 + c2, c1, span - c2], [x0 + c1, y0 + c2, span - c1, span - c2]);
      }
      const pad = 6;
      cells.forEach((c, i) => {
        const name = (type === 'poi' && i === 0) ? (names[key] || null) : null;
        buildings.push({
          x: c[0] + pad, y: c[1] + pad, w: c[2] - pad * 2, h: c[3] - pad * 2,
          color: type === 'poi' ? pick(['#d9a03f', '#c96f4a', '#5b8fb9']) : pal,
          name, h2: type === 'poi' ? rnd(30, 55) : rnd(16, 40),
        });
      });
      if (type === 'poi' && Math.random() < 0.7) {
        trees.push({ x: ox + rnd(3, 4) * TS, y: oy + rnd(3, 4) * TS, r: 13 });
      }
    }
  }
  // spatial hash
  buildGrid = new Map();
  buildings.forEach(b => {
    const x0 = Math.floor(b.x / GGRID), x1 = Math.floor((b.x + b.w) / GGRID);
    const y0 = Math.floor(b.y / GGRID), y1 = Math.floor((b.y + b.h) / GGRID);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const k = gx + ',' + gy;
      if (!buildGrid.has(k)) buildGrid.set(k, []);
      buildGrid.get(k).push(b);
    }
  });
}
function buildingsNear(x, y, pad = 40) {
  const out = [];
  const x0 = Math.floor((x - pad) / GGRID), x1 = Math.floor((x + pad) / GGRID);
  const y0 = Math.floor((y - pad) / GGRID), y1 = Math.floor((y + pad) / GGRID);
  for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
    const cell = buildGrid.get(gx + ',' + gy);
    if (cell) out.push(...cell);
  }
  return out;
}
// resolve circle against world statics; returns impact speed leftover
function collideStatics(obj, r, vx, vy) {
  let impact = 0;
  for (const b of buildingsNear(obj.x, obj.y, r)) {
    const hit = circleRect(obj.x, obj.y, r, b.x, b.y, b.w, b.h);
    if (hit) {
      obj.x += hit.nx * hit.depth;
      obj.y += hit.ny * hit.depth;
      const vn = vx * hit.nx + vy * hit.ny;
      if (vn < 0) { impact = Math.max(impact, -vn); vx -= hit.nx * vn; vy -= hit.ny * vn; }
    }
  }
  for (const t of trees) {
    if (dist2(obj.x, obj.y, t.x, t.y) < (r + t.r) * (r + t.r)) {
      const a = angTo(t.x, t.y, obj.x, obj.y);
      obj.x = t.x + Math.cos(a) * (r + t.r);
      obj.y = t.y + Math.sin(a) * (r + t.r);
      const vn = vx * Math.cos(a) + vy * Math.sin(a);
      if (vn < 0) { impact = Math.max(impact, -vn); vx -= Math.cos(a) * vn; vy -= Math.sin(a) * vn; }
    }
  }
  obj.x = clamp(obj.x, r, WORLD - r);
  obj.y = clamp(obj.y, r, WORLD - r);
  return { vx, vy, impact };
}

// ---------------------------------------------------------------- prerender
let worldCv = null, miniBase = null;
function prerender() {
  worldCv = document.createElement('canvas');
  worldCv.width = WORLD; worldCv.height = WORLD;
  const g = worldCv.getContext('2d');

  // ground
  g.fillStyle = '#3f6b3a';
  g.fillRect(0, 0, WORLD, WORLD);

  // subtle savanna texture
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)';
    g.fillRect(rnd(0, WORLD), rnd(0, WORLD), rnd(4, 18), rnd(4, 18));
  }

  // roads + sidewalks + plazas
  for (let tx = 0; tx < MAP; tx++) {
    for (let ty = 0; ty < MAP; ty++) {
      const x = tx * TS, y = ty * TS;
      if (isRoad(tx, ty)) {
        g.fillStyle = '#3a3f47';
        g.fillRect(x, y, TS, TS);
      } else if (isSidewalk(tx, ty)) {
        g.fillStyle = '#8b9099';
        g.fillRect(x, y, TS, TS);
        g.strokeStyle = 'rgba(0,0,0,0.15)';
        g.strokeRect(x + 0.5, y + 0.5, TS - 1, TS - 1);
      } else {
        g.fillStyle = '#a9946e'; // paved block ground
        g.fillRect(x, y, TS, TS);
      }
    }
  }
  // park ground
  blocks.forEach(bk => {
    if (bk.type === 'park') {
      g.fillStyle = '#4a7c40';
      g.fillRect(bk.bx * BLOCK * TS + 2 * TS, bk.by * BLOCK * TS + 2 * TS, 7 * TS, 7 * TS);
      // path
      g.fillStyle = '#b8a87e';
      const cx = bk.bx * BLOCK * TS + 5.5 * TS, cy = bk.by * BLOCK * TS + 5.5 * TS;
      g.fillRect(cx - 10, cy - 3.5 * TS, 20, 7 * TS);
      g.fillRect(cx - 3.5 * TS, cy - 10, 7 * TS, 20);
    }
  });

  // road markings (left-hand traffic, Botswana 🇧🇼)
  g.strokeStyle = '#d8c84a';
  g.lineWidth = 3;
  g.setLineDash([26, 22]);
  for (let b = 0; b < BLOCKS; b++) {
    // vertical roads center line between col0/col1
    const vx = b * BLOCK * TS + 1 * TS;
    g.beginPath(); g.moveTo(vx, 0); g.lineTo(vx, WORLD); g.stroke();
    const hy = b * BLOCK * TS + 1 * TS;
    g.beginPath(); g.moveTo(0, hy); g.lineTo(WORLD, hy); g.stroke();
  }
  g.setLineDash([]);
  // stop lines / crosswalks at intersections
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let b = 0; b < BLOCKS; b++) {
    for (let c = 0; c < BLOCKS; c++) {
      const ix = b * BLOCK * TS, iy = c * BLOCK * TS; // intersection top-left tile (b*10, c*10)
      // zebra stripes on the 4 approaches
      for (let s = 0; s < 4; s++) {
        g.fillRect(ix + 2 * TS + s * 14, iy - 16, 8, 14);        // top approach (north of intersection) -- into cross
        g.fillRect(ix + 2 * TS + s * 14, iy + 2 * TS + 2, 8, 14); // bottom
        g.fillRect(ix - 16, iy + 2 * TS + s * 14, 14, 8);        // left
        g.fillRect(ix + 2 * TS + 2, iy + 2 * TS + s * 14, 14, 8);// right
      }
    }
  }

  // buildings (shadow + roof + windows + signs)
  for (const b of buildings) {
    // extruded shadow
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(b.x + 7 + b.h2 * 0.25, b.y + 9 + b.h2 * 0.25, b.w, b.h);
    // side depth
    g.fillStyle = shade(b.color, -30);
    g.fillRect(b.x + b.h2 * 0.25, b.y + b.h2 * 0.25, b.w, b.h);
    // roof
    g.fillStyle = b.color;
    g.fillRect(b.x, b.y, b.w, b.h);
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 3;
    g.strokeRect(b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3);
    // roof trim
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 1.5;
    g.strokeRect(b.x + 7, b.y + 7, b.w - 14, b.h - 14);
    // windows
    if (b.w > 50 && b.h > 50) {
      g.fillStyle = 'rgba(20,28,40,0.75)';
      const cols = Math.floor((b.w - 20) / 22), rows = Math.floor((b.h - 20) / 22);
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        if ((i + j + Math.floor(b.x)) % 3 === 0) continue;
        g.fillRect(b.x + 14 + i * 22, b.y + 14 + j * 22, 11, 11);
      }
    }
    if (b.name) {
      g.save();
      g.font = 'bold 15px Arial';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const tw = g.measureText(b.name).width;
      g.fillStyle = 'rgba(0,0,0,0.75)';
      g.fillRect(b.x + b.w / 2 - tw / 2 - 8, b.y + b.h / 2 - 12, tw + 16, 24);
      g.fillStyle = '#ffd166';
      g.fillText(b.name, b.x + b.w / 2, b.y + b.h / 2 + 1);
      g.restore();
    }
  }

  // trees
  for (const t of trees) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.ellipse(t.x + 5, t.y + 7, t.r, t.r * 0.8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2f5d33';
    g.beginPath(); g.arc(t.x, t.y, t.r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3f7a44';
    g.beginPath(); g.arc(t.x - t.r * 0.25, t.y - t.r * 0.3, t.r * 0.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#6b4a2f';
    g.beginPath(); g.arc(t.x, t.y, 3.5, 0, Math.PI * 2); g.fill();
  }

  // minimap base
  miniBase = document.createElement('canvas');
  miniBase.width = WORLD; miniBase.height = WORLD;
  miniBase.getContext('2d').drawImage(worldCv, 0, 0);
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
  r = clamp(r, 0, 255); g = clamp(g, 0, 255); b = clamp(b, 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------- entities
const CAR_TYPES = [
  { name: 'Sedan', w: 44, h: 22, max: 400, acc: 300, colors: ['#c9ccd1', '#2b3a4a', '#7a1f1f', '#1f4d2e', '#d9b26a'] },
  { name: 'Bakkie', w: 50, h: 24, max: 360, acc: 250, colors: ['#d9d9d9', '#31507a', '#5a5f66', '#8a4a1f'] },
  { name: 'Combi Taxi', w: 56, h: 25, max: 340, acc: 220, colors: ['#f2e9d8', '#e0c96a'] },
  { name: 'Hatch', w: 40, h: 21, max: 420, acc: 330, colors: ['#b33a3a', '#2f7fbf', '#e0e0e0', '#2f2f2f', '#7fbf3f'] },
  { name: 'SUV', w: 48, h: 24, max: 380, acc: 270, colors: ['#1f1f24', '#4a4f58', '#d9d9d9'] },
];
const PLAYER_CAR = { name: 'You are driving', w: 46, h: 23, max: 430, acc: 340, colors: ['#ffb703'] };

function spawnRoadPos(minDistFrom = null, maxDist = 1e9) {
  for (let i = 0; i < 80; i++) {
    const tx = rndi(0, MAP - 1), ty = rndi(0, MAP - 1);
    if (!isRoad(tx, ty)) continue;
    const x = tx * TS + TS / 2, y = ty * TS + TS / 2;
    if (minDistFrom && dist2(x, y, minDistFrom.x, minDistFrom.y) < minDistFrom.min * minDistFrom.min) continue;
    if (minDistFrom && dist2(x, y, minDistFrom.x, minDistFrom.y) > maxDist * maxDist) continue;
    return { x, y, tx, ty };
  }
  return { x: WORLD / 2, y: WORLD / 2, tx: 32, ty: 32 };
}
// lane helpers (left-hand traffic)
function laneFor(tx, ty) {
  // returns {x,y,dir} if (tx,ty) road tile with valid straight lane
  const DIRS = { N: -Math.PI / 2, S: Math.PI / 2, E: 0, W: Math.PI };
  if (tx % BLOCK < 2 && ty % BLOCK < 2) return null; // intersection: keep straight only
  if (tx % BLOCK < 2) { // vertical road
    if (tx % BLOCK === 0) return { x: tx * TS + TS / 2, y: ty * TS + TS / 2, dir: DIRS.N };
    return { x: tx * TS + TS / 2, y: ty * TS + TS / 2, dir: DIRS.S };
  }
  if (ty % BLOCK < 2) { // horizontal road
    if (ty % BLOCK === 0) return { y: ty * TS + TS / 2, x: tx * TS + TS / 2, dir: DIRS.E };
    return { y: ty * TS + TS / 2, x: tx * TS + TS / 2, dir: DIRS.W };
  }
  return null;
}

let cars = [], peds = [], particles = [];
const player = {
  x: 0, y: 0, angle: 0, vx: 0, vy: 0,
  inCar: null, health: 100, punchCd: 0, walkPhase: 0, invuln: 0,
  hitCd: 0,
};
let money = 0, wanted = 0, hiddenTimer = 0, bustedProgress = 0;
let cam = { x: 0, y: 0, shake: 0 };
let time = 0, state = 'menu'; // menu | playing | paused | busted | wasted
let saveTimer = 0, lastWanted = 0;

function makeCar(x, y, dir, type, opts = {}) {
  const t = type || pick(CAR_TYPES);
  return {
    x, y, a: dir, speed: opts.speed || 0, type: t,
    color: opts.color || pick(t.colors),
    police: !!opts.police, stolen: false, wreck: false,
    hp: 100, ai: opts.ai !== false && !opts.police,
    flee: false, stuck: 0, reverse: 0, lightPhase: Math.random() * 10,
    dead: false,
  };
}

function initEntities() {
  cars = []; peds = []; particles = [];
  // traffic
  for (let i = 0; i < 46; i++) {
    for (let tries = 0; tries < 40; tries++) {
      const tx = rndi(1, MAP - 2), ty = rndi(1, MAP - 2);
      const lane = laneFor(tx, ty);
      if (!lane) continue;
      cars.push(makeCar(lane.x, lane.y, lane.dir, null, { speed: rnd(80, 190) }));
      break;
    }
  }
  // parked cars along sidewalks
  for (let i = 0; i < 34; i++) {
    const tx = rndi(2, MAP - 3), ty = rndi(2, MAP - 3);
    if (!isRoad(tx, ty)) continue;
    const horiz = ty % BLOCK < 2;
    const t = pick(CAR_TYPES);
    const color = pick(t.colors);
    if (horiz) {
      const y = ty * TS + (ty % BLOCK === 0 ? TS * 0.5 : TS * 1.5) + rnd(-6, 6);
      const x = tx * TS + TS / 2;
      if (!isRoad(tx, ty)) continue;
      cars.push(makeCar(x, y, ty % BLOCK === 0 ? 0 : Math.PI, t, { color, speed: 0, ai: false }));
    } else {
      const x = tx * TS + (tx % BLOCK === 0 ? TS * 0.5 : TS * 1.5) + rnd(-6, 6);
      const y = ty * TS + TS / 2;
      cars.push(makeCar(x, y, tx % BLOCK === 0 ? -Math.PI / 2 : Math.PI / 2, t, { color, speed: 0, ai: false }));
    }
  }
  // player start: pavement beside the central park (tile 32,35 — always sidewalk)
  player.x = 3 * BLOCK * TS + 2.5 * TS;
  player.y = 3 * BLOCK * TS + 5 * TS;
  // ensure not inside a building
  for (const b of buildingsNear(player.x, player.y, 60)) {
    const hit = circleRect(player.x, player.y, 14, b.x, b.y, b.w, b.h);
    if (hit) { player.x += hit.nx * (hit.depth + 4); player.y += hit.ny * (hit.depth + 4); }
  }
  player.inCar = null; player.health = 100;
  // peds
  for (let i = 0; i < 70; i++) spawnPed();
}

const PED_SHIRTS = ['#e05c5c', '#5c9de0', '#e0c45c', '#7de05c', '#d9d9d9', '#333', '#b06ad9', '#e08c5c'];
const PED_SKINS = ['#5a3a22', '#3d2617', '#6b4423', '#8a5a35'];
function spawnPed() {
  for (let i = 0; i < 60; i++) {
    const tx = rndi(2, MAP - 3), ty = rndi(2, MAP - 3);
    if (isRoad(tx, ty) && Math.random() < 0.6) continue;
    if (!isSidewalk(tx, ty) && !isRoad(tx, ty) && Math.random() < 0.7) continue;
    peds.push({
      x: tx * TS + rnd(10, TS - 10), y: ty * TS + rnd(10, TS - 10),
      a: pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]),
      speed: rnd(35, 60), shirt: pick(PED_SHIRTS), skin: pick(PED_SKINS),
      down: 0, dead: false, panic: 0, turnT: rnd(1, 4),
    });
    return;
  }
}

// ---------------------------------------------------------------- missions
// helper: sidewalk anchor inside block (bx,by) — local tile (2,5) is always pavement
const g = (bx, by) => ({ x: bx * BLOCK * TS + 2.5 * TS, y: by * BLOCK * TS + 5 * TS });
const MISSIONS = [
  {
    id: 'delivery', name: 'THE DELIVERY', giver: g(3, 5),
    reward: 250, needCar: false, time: 0,
    points: [
      { ...g(5, 3), text: 'Pick up the package at Gaborone Main Mall' },
      { ...g(2, 2), text: 'Deliver it to Kgotla Plaza' },
    ],
  },
  {
    id: 'taxi', name: 'TAXI RUN', giver: g(3, 1),
    reward: 350, needCar: true, time: 90,
    points: [
      { ...g(1, 3), text: 'Pick up the passenger at Police HQ', needCar: true },
      { ...g(4, 4), text: 'Drop them at the Station', needCar: true },
    ],
  },
  {
    id: 'race', name: 'STREET RACE', giver: g(5, 5),
    reward: 500, needCar: true, time: 70,
    points: [
      { x: 10 * TS, y: 10 * TS, text: 'Checkpoint 1', needCar: true },
      { x: 50 * TS, y: 10 * TS, text: 'Checkpoint 2', needCar: true },
      { x: 50 * TS, y: 50 * TS, text: 'Checkpoint 3', needCar: true },
      { x: 10 * TS, y: 50 * TS, text: 'Checkpoint 4', needCar: true },
      { x: 30 * TS, y: 30 * TS, text: 'Final checkpoint', needCar: true },
    ],
  },
  {
    id: 'dash', name: 'SAFEHOUSE DASH', giver: g(2, 4),
    reward: 400, needCar: false, time: 75,
    points: [
      { x: 30 * TS, y: 30 * TS, text: 'Lose them in the city — reach the underpass', needCar: false },
      { x: 10 * TS, y: 43 * TS, text: 'Keep moving!', needCar: false },
      { x: 33 * TS, y: 10 * TS, text: 'Reach the safehouse', needCar: false },
    ],
  },
];
MISSIONS.forEach(m => m.done = false);
let activeMission = null, missionIdx = 0, missionTimer = 0, introT = 0;

// ---------------------------------------------------------------- save/load
const SAVE_KEY = 'lifestyle_african_save_v1';
function saveGame() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      money, x: player.x, y: player.y, health: player.health, wanted,
      done: MISSIONS.filter(m => m.done).map(m => m.id),
    }));
    return true;
  } catch (e) { return false; }
}
function loadGame() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!s) return false;
    money = s.money || 0;
    player.health = s.health || 100;
    wanted = s.wanted || 0;
    player.x = s.x || WORLD / 2; player.y = s.y || WORLD / 2;
    player.inCar = null;
    (s.done || []).forEach(id => { const m = MISSIONS.find(m => m.id === id); if (m) m.done = true; });
    return true;
  } catch (e) { return false; }
}
function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }

// ---------------------------------------------------------------- HUD helpers
let toastTimer = 0;
function toast(main, sub = '', dur = 2.6) {
  DOM.toast.innerHTML = esc(main) + (sub ? `<span class="sub">${esc(sub)}</span>` : '');
  DOM.toast.classList.add('show');
  toastTimer = dur;
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

function updateHUD() {
  DOM.money.textContent = 'P' + Math.floor(money).toLocaleString('en-BW');
  DOM.health.style.width = clamp(player.health, 0, 100) + '%';
  DOM.health.style.background = player.health > 40
    ? 'linear-gradient(90deg,#2dc653,#8ee06b)'
    : 'linear-gradient(90deg,#e35d6a,#fb8500)';

  if (wanted !== lastWanted) {
    let html = '';
    for (let i = 0; i < 5; i++) html += `<span class="${i < wanted ? 'on' : 'off'}">★</span>`;
    DOM.stars.innerHTML = html;
    if (wanted > lastWanted) {
      DOM.stars.classList.remove('bump'); void DOM.stars.offsetWidth; DOM.stars.classList.add('bump');
    }
    lastWanted = wanted;
  }

  // objective
  if (activeMission) {
    const p = activeMission.points[missionIdx];
    DOM.objective.innerHTML = `<b>${esc(activeMission.name)}</b> — ${esc(p ? p.text : '')}`
      + (missionTimer > 0 ? `<span class="sub">⏱ ${Math.ceil(missionTimer)}s · Reward P${activeMission.reward}</span>`
                          : `<span class="sub">Reward P${activeMission.reward}</span>`);
    DOM.objective.classList.add('show');
  } else {
    DOM.objective.classList.remove('show');
  }

  // speedo
  if (player.inCar) {
    DOM.speedo.classList.add('show');
    DOM.speedval.textContent = Math.round(Math.abs(player.inCar.speed) * 0.52);
    DOM.cartype.textContent = player.inCar.stolen ? player.inCar.type.name + ' · stolen' : player.inCar.type.name;
  } else DOM.speedo.classList.remove('show');

  // radio
  if (AudioSys.station > 0 && player.inCar) {
    DOM.radioinfo.textContent = '📻 ' + AudioSys.STATIONS[AudioSys.station];
    DOM.radioinfo.classList.add('show');
  } else DOM.radioinfo.classList.remove('show');

  // clock (fake 24h loop)
  const hh = Math.floor((time / 4) % 24), mm = Math.floor((time * 15) % 60);
  DOM.clock.textContent = `GABORONE · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

  if (toastTimer > 0) {
    toastTimer -= 1 / 60;
    if (toastTimer <= 0) DOM.toast.classList.remove('show');
  }
}

// ---------------------------------------------------------------- gameplay
function addWanted(n) {
  const before = wanted;
  wanted = clamp(wanted + n, 0, 5);
  hiddenTimer = 0;
  if (wanted > before) toast(`WANTED +${wanted}`, 'SAPS is looking for you', 1.6);
}

function nearestCopDist() {
  let best = 1e9;
  for (const c of cars) if (c.police) best = Math.min(best, dist(player.x, player.y, c.x, c.y));
  return best;
}

function tryEnterExit() {
  if (player.inCar) {
    const car = player.inCar;
    // exit to the side
    const side = car.a + Math.PI / 2;
    let ex = car.x + Math.cos(side) * 34, ey = car.y + Math.sin(side) * 34;
    // prefer side that's free
    if (buildingsNear(ex, ey, 16).some(b => circleRect(ex, ey, 13, b.x, b.y, b.w, b.h))) {
      ex = car.x - Math.cos(side) * 34; ey = car.y - Math.sin(side) * 34;
    }
    player.x = ex; player.y = ey;
    player.vx = player.vy = 0;
    player.inCar = null;
    AudioSys.enterCar();
    car.speed = Math.max(0, car.speed * 0.4);
  } else {
    let best = null, bd = 60 * 60;
    for (const c of cars) {
      if (c.wreck) continue;
      const d = dist2(player.x, player.y, c.x, c.y);
      if (d < bd) { bd = d; best = c; }
    }
    if (best) {
      player.inCar = best;
      best.stolen = true;
      best.ai = false;
      if (best.police) {
        best.police = false;
        addWanted(2);
        toast('POLICE CAR STOLEN', 'They will want that back…', 2);
      } else {
        toast(best.type.name.toUpperCase(), 'Press E to exit', 1.4);
      }
      AudioSys.enterCar();
    }
  }
}

function punch() {
  if (player.punchCd > 0 || player.inCar) return;
  player.punchCd = 0.45;
  AudioSys.punch();
  const px = player.x + Math.cos(player.angle) * 24;
  const py = player.y + Math.sin(player.angle) * 24;
  for (const p of peds) {
    if (p.dead || p.down > 0) continue;
    // hit if the fist or the body is close enough (forgiving melee box)
    if (Math.min(dist2(px, py, p.x, p.y), dist2(player.x, player.y, p.x, p.y)) < 34 * 34) {
      p.down = 3.5;
      p.panic = 0;
      spawnParticles(p.x, p.y, 6, '#e0c45c', 90);
      addWanted(1);
      toast('ASSAULT', 'A witness called the SAPS', 1.5);
      break;
    }
  }
  // punch cop car → wanted
  for (const c of cars) {
    if (c.police && dist2(px, py, c.x, c.y) < 34 * 34) { addWanted(1); break; }
  }
}

function spawnParticles(x, y, n, color, spd) {
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), s = rnd(spd * 0.3, spd);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.3, 0.8), t: 0, color, size: rnd(2, 5) });
  }
}

function updateFoot(dt) {
  let dx = 0, dy = 0;
  if (isDown('KeyW', 'ArrowUp')) dy -= 1;
  if (isDown('KeyS', 'ArrowDown')) dy += 1;
  if (isDown('KeyA', 'ArrowLeft')) dx -= 1;
  if (isDown('KeyD', 'ArrowRight')) dx += 1;
  const sprint = isDown('ShiftLeft', 'ShiftRight');
  const spd = sprint ? SPRINT_SPEED : FOOT_SPEED;
  if (dx || dy) {
    const l = Math.hypot(dx, dy);
    dx /= l; dy /= l;
    player.angle = angLerp(player.angle, Math.atan2(dy, dx), 1 - Math.pow(0.0001, dt));
    player.walkPhase += dt * (sprint ? 14 : 9);
  }
  const vx = dx * spd, vy = dy * spd;
  player.x += vx * dt;
  player.y += vy * dt;
  const res = collideStatics(player, 13, vx, vy);
  player.x = player.x; player.y = player.y;

  // knocked by cars
  if (player.hitCd > 0) player.hitCd -= dt;
  if (player.invuln > 0) player.invuln -= dt;
  if (player.punchCd > 0) player.punchCd -= dt;

  // run over by AI cars
  if (player.hitCd <= 0 && player.invuln <= 0) {
    for (const c of cars) {
      if (c.wreck || Math.abs(c.speed) < 70) continue;
      if (dist2(player.x, player.y, c.x, c.y) < 30 * 30) {
        const dmg = clamp(Math.abs(c.speed) / 9, 6, 45);
        player.health -= dmg;
        player.hitCd = 1;
        cam.shake = Math.max(cam.shake, 8);
        AudioSys.crash(Math.abs(c.speed));
        const a = angTo(c.x, c.y, player.x, player.y);
        player.x += Math.cos(a) * 30; player.y += Math.sin(a) * 30;
        spawnParticles(player.x, player.y, 5, '#c0392b', 120);
        if (player.health <= 0) die();
        break;
      }
    }
  }
}

function updatePlayerCar(dt) {
  const car = player.inCar;
  if (car.wreck) return;
  let throttle = 0, steer = 0, brake = false;
  if (isDown('KeyW', 'ArrowUp')) throttle += 1;
  if (isDown('KeyS', 'ArrowDown')) throttle -= 1;
  if (isDown('KeyA', 'ArrowLeft')) steer -= 1;
  if (isDown('KeyD', 'ArrowRight')) steer += 1;
  brake = isDown('Space');

  const T = car.type;
  if (throttle > 0) car.speed += T.acc * dt;
  else if (throttle < 0) {
    if (car.speed > 10) car.speed -= 500 * dt;      // brake
    else car.speed -= T.acc * 0.55 * dt;            // reverse
  } else {
    car.speed -= car.speed * 1.1 * dt;
  }
  if (brake) car.speed -= car.speed * 5 * dt;
  car.speed = clamp(car.speed, -140, T.max);

  const speedFactor = clamp(Math.abs(car.speed) / 140, 0, 1);
  const dirSign = car.speed >= 0 ? 1 : -1;
  car.a += steer * 2.4 * speedFactor * dirSign * dt;

  const vx = Math.cos(car.a) * car.speed;
  const vy = Math.sin(car.a) * car.speed;
  car.x += vx * dt;
  car.y += vy * dt;

  // drift smoke on handbrake
  if (brake && Math.abs(car.speed) > 160 && Math.random() < 0.5) {
    particles.push({ x: car.x - Math.cos(car.a) * 20, y: car.y - Math.sin(car.a) * 20,
      vx: rnd(-20, 20), vy: rnd(-20, 20), life: 0.5, t: 0, color: 'rgba(220,220,220,0.7)', size: rnd(3, 7) });
  }

  const res = collideStatics(car, 20, vx, vy);
  if (res.impact > 0) {
    // convert the post-collision world velocity back along the car heading
    const ns = res.vx * Math.cos(car.a) + res.vy * Math.sin(car.a);
    car.speed = ns;
  }
  // keep player reference in sync so police/chases/missions track the actual car
  player.x = car.x;
  player.y = car.y;
  player.angle = car.a;
  if (res.impact > 120) {
    car.hp -= res.impact / 8;
    cam.shake = Math.max(cam.shake, clamp(res.impact / 40, 3, 14));
    AudioSys.crash(res.impact);
    spawnParticles(car.x, car.y, 4, '#f39c12', 140);
    player.health -= clamp(res.impact / 60, 0, 12);
    if (car.hp <= 0) explodeCar(car);
    if (player.health <= 0) die();
  }

  // car vs car
  for (const o of cars) {
    if (o === car || o.dead) continue;
    const d = dist(car.x, car.y, o.x, o.y);
    const minD = 34;
    if (d < minD && d > 0.01) {
      const nx = (car.x - o.x) / d, ny = (car.y - o.y) / d;
      const overlap = minD - d;
      car.x += nx * overlap * 0.6; car.y += ny * overlap * 0.6;
      o.x -= nx * overlap * 0.4; o.y -= ny * overlap * 0.4;
      const rel = Math.abs(car.speed);
      const swap = o.speed;
      o.speed = car.speed * 0.7;
      car.speed = swap * 0.35 + car.speed * 0.3;
      if (rel > 140) {
        car.hp -= rel / 14; o.hp -= rel / 18;
        cam.shake = Math.max(cam.shake, clamp(rel / 40, 3, 12));
        AudioSys.crash(rel);
        spawnParticles((car.x + o.x) / 2, (car.y + o.y) / 2, 5, '#e67e22', 160);
        player.health -= rel / 50;
        if (o.police) addWanted(1);
        if (car.hp <= 0) explodeCar(car);
        if (o.hp <= 0) explodeCar(o);
        if (player.health <= 0) die();
      }
    }
  }

  // run over peds
  if (Math.abs(car.speed) > 90) {
    for (const p of peds) {
      if (p.dead || p.down > 0) continue;
      if (dist2(car.x, car.y, p.x, p.y) < 30 * 30) {
        p.dead = true; p.down = 999;
        spawnParticles(p.x, p.y, 8, '#c0392b', 130);
        cam.shake = Math.max(cam.shake, 6);
        addWanted(1);
        toast('HIT AND RUN', 'Someone saw that…', 1.5);
      }
    }
  }
  // scare nearby peds
  if (Math.abs(car.speed) > 200) {
    for (const p of peds) {
      if (p.dead) continue;
      if (dist2(car.x, car.y, p.x, p.y) < 200 * 200) p.panic = Math.max(p.panic, 2);
    }
  }
}

function explodeCar(car) {
  if (car.wreck) return;
  car.wreck = true;
  car.hp = 0;
  car.speed = 0;
  spawnParticles(car.x, car.y, 26, '#ff8c00', 240);
  spawnParticles(car.x, car.y, 14, '#555', 160);
  cam.shake = Math.max(cam.shake, 16);
  AudioSys.crash(600);
  AudioSys.tone(90, 0.5, 'sawtooth', 0.25);
  if (player.inCar === car) {
    player.inCar = null;
    player.x = car.x + 40; player.y = car.y + 30;
    player.health -= 25;
    if (player.health <= 0) die();
    toast('CAR WRECKED', 'Get to another ride!', 2);
  }
  // chain damage nearby
  for (const o of cars) {
    if (o !== car && !o.wreck && dist2(car.x, car.y, o.x, o.y) < 90 * 90) o.hp -= 60;
  }
}

function updateTraffic(dt) {
  for (const car of cars) {
    if (car.dead) continue;
    car.lightPhase += dt;
    if (car.wreck) continue;
    if (car === player.inCar) continue; // player controls it
    if (car.police) { updateCop(car, dt); continue; }
    if (!car.ai || car.stolen) {
      // parked / player: friction only
      if (car !== player.inCar && car.speed > 0) car.speed = Math.max(0, car.speed - car.speed * dt);
      continue;
    }
    // straight-lane AI
    car.x += Math.cos(car.a) * car.speed * dt;
    car.y += Math.sin(car.a) * car.speed * dt;
    // keep on lane (drift correction toward lane center)
    const tx = Math.floor(car.x / TS), ty = Math.floor(car.y / TS);
    const lane = laneFor(tx, ty);
    if (lane) {
      if (Math.abs(lane.dir + Math.PI / 2) < 0.1 || Math.abs(lane.dir - Math.PI / 2) < 0.1) {
        car.x = lerp(car.x, lane.x, 1 - Math.pow(0.02, dt));
      } else {
        car.y = lerp(car.y, lane.y, 1 - Math.pow(0.02, dt));
      }
      car.a = angLerp(car.a, lane.dir, 1 - Math.pow(0.05, dt));
    }
    // avoid player car ahead
    if (player.inCar) {
      const d = dist(car.x, car.y, player.inCar.x, player.inCar.y);
      if (d < 70) {
        const ang = angTo(car.x, car.y, player.inCar.x, player.inCar.y);
        let diff = Math.atan2(Math.sin(ang - car.a), Math.cos(ang - car.a));
        if (Math.abs(diff) < 1.2) car.speed = Math.max(40, car.speed - 260 * dt);
      }
    }
    // wrap at edges
    if (car.x < -60) car.x = WORLD + 50;
    if (car.x > WORLD + 60) car.x = -50;
    if (car.y < -60) car.y = WORLD + 50;
    if (car.y > WORLD + 60) car.y = -50;
    // occasionally despawn far away & respawn elsewhere
    if (dist2(car.x, car.y, player.x, player.y) > 1400 * 1400 && Math.random() < dt * 0.15) {
      respawnTraffic(car);
    }
  }
  // garbage-collect exploded AI cars eventually
  for (const car of cars) {
    if (car.wreck && !car.stolen && !car.police && Math.random() < dt * 0.05) respawnTraffic(car);
  }
}
function respawnTraffic(car) {
  for (let i = 0; i < 40; i++) {
    const tx = rndi(1, MAP - 2), ty = rndi(1, MAP - 2);
    const lane = laneFor(tx, ty);
    if (!lane) continue;
    if (dist2(lane.x, lane.y, player.x, player.y) < 700 * 700) continue;
    car.x = lane.x; car.y = lane.y; car.a = lane.dir;
    car.speed = rnd(80, 180); car.wreck = false; car.hp = 100; car.ai = true; car.stolen = false;
    car.type = pick(CAR_TYPES); car.color = pick(car.type.colors);
    return;
  }
}

// police
let copSpawnT = 0;
function updateCop(car, dt) {
  if (wanted === 0 || car.flee) {
    // drive away
    car.speed = Math.min(car.speed + 150 * dt, 260);
    car.x += Math.cos(car.a) * car.speed * dt;
    car.y += Math.sin(car.a) * car.speed * dt;
    if (dist2(car.x, car.y, player.x, player.y) > 1800 * 1800) car.dead = true;
    return;
  }
  const targetA = angTo(car.x, car.y, player.x, player.y);
  // simple obstacle avoidance: if blocked ahead, steer more aggressively
  car.a = angLerp(car.a, targetA, 1 - Math.pow(0.15, dt));
  const maxS = 240 + wanted * 35;
  // stuck detection
  const v = { x: Math.cos(car.a) * car.speed, y: Math.sin(car.a) * car.speed };
  if (Math.abs(car.speed) < 40) car.stuck += dt; else car.stuck = Math.max(0, car.stuck - dt);
  if (car.stuck > 1.4) { car.reverse = 0.9; car.stuck = 0; }
  if (car.reverse > 0) {
    car.reverse -= dt;
    car.speed = lerp(car.speed, -120, 1 - Math.pow(0.02, dt));
  } else {
    car.speed = lerp(car.speed, maxS, 1 - Math.pow(0.4, dt));
  }
  car.x += Math.cos(car.a) * car.speed * dt;
  car.y += Math.sin(car.a) * car.speed * dt;
  const res = collideStatics(car, 20, Math.cos(car.a) * car.speed, Math.sin(car.a) * car.speed);
  if (res.impact > 60) {
    const ns = res.vx * Math.cos(car.a) + res.vy * Math.sin(car.a);
    car.speed = ns;
    if (res.impact > 200) car.speed *= 0.5;
  }

  // ram player
  if (player.inCar && dist2(car.x, car.y, player.inCar.x, player.inCar.y) < 36 * 36) {
    const rel = Math.abs(car.speed - player.inCar.speed);
    if (rel > 120) {
      AudioSys.crash(rel);
      cam.shake = Math.max(cam.shake, 8);
      player.inCar.hp -= rel / 20;
      player.inCar.speed *= 0.6;
      if (player.inCar.hp <= 0) explodeCar(player.inCar);
    }
  }
  // bust on-foot player, or boxed-in stationary driver
  const pd2 = dist2(car.x, car.y, player.x, player.y);
  if (!player.inCar && pd2 < 58 * 58) {
    bustedProgress += dt;
    if (bustedProgress > 1.1) busted();
  } else if (player.inCar && pd2 < 66 * 66 && Math.abs(player.inCar.speed) < 35) {
    bustedProgress += dt;
    if (bustedProgress > 1.4) busted();
  }
}

function updateCopSpawn(dt) {
  copSpawnT -= dt;
  let count = 0;
  for (const c of cars) if (c.police && !c.dead) count++;
  if (wanted > 0 && count < Math.min(wanted + 1, 6) && copSpawnT <= 0) {
    copSpawnT = 2.2;
    for (let i = 0; i < 40; i++) {
      const tx = rndi(1, MAP - 2), ty = rndi(1, MAP - 2);
      if (!isRoad(tx, ty)) continue;
      const x = tx * TS + TS / 2, y = ty * TS + TS / 2;
      const d = dist(x, y, player.x, player.y);
      if (d < 600 || d > 1100) continue;
      const cop = makeCar(x, y, angTo(x, y, player.x, player.y), null, {
        police: true, ai: false, speed: 160,
        color: '#f2f2f2',
      });
      cop.type = { name: 'SAPS Patrol', w: 48, h: 24, max: 430, acc: 320, colors: ['#f2f2f2'] };
      cars.push(cop);
      break;
    }
  }
  // cleanup dead cops when wanted low
  if (wanted === 0) {
    for (const c of cars) if (c.police) c.flee = true;
  }
  cars = cars.filter(c => !c.dead || c.police === false);
}

function updatePeds(dt) {
  for (const p of peds) {
    if (p.dead) continue;
    if (p.down > 0) {
      p.down -= dt;
      continue;
    }
    if (p.panic > 0) {
      p.panic -= dt;
      // run away from player
      const a = angTo(player.x, player.y, p.x, p.y);
      p.a = angLerp(p.a, a, 1 - Math.pow(0.01, dt));
      p.x += Math.cos(p.a) * 130 * dt;
      p.y += Math.sin(p.a) * 130 * dt;
      const r = collideStatics(p, 10, Math.cos(p.a) * 130, Math.sin(p.a) * 130);
      if (Math.random() < dt * 0.4) p.panic = 0;
      continue;
    }
    // wander
    p.turnT -= dt;
    if (p.turnT <= 0) {
      p.turnT = rnd(1.5, 5);
      const dirs = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
      p.a = pick(dirs);
    }
    const nx = p.x + Math.cos(p.a) * p.speed * dt;
    const ny = p.y + Math.sin(p.a) * p.speed * dt;
    let blocked = false;
    for (const b of buildingsNear(nx, ny, 14)) {
      if (circleRect(nx, ny, 10, b.x, b.y, b.w, b.h)) { blocked = true; break; }
    }
    if (blocked || nx < 20 || ny < 20 || nx > WORLD - 20 || ny > WORLD - 20) {
      p.a += Math.PI / 2 + rnd(-0.5, 0.5);
    } else {
      p.x = nx; p.y = ny;
    }
    // player proximity scare (on foot punch radius handled elsewhere)
    if (!player.inCar && player.punchCd > 0.2 && dist2(player.x, player.y, p.x, p.y) < 60 * 60) {
      p.panic = 2;
    }
  }
  // occasionally respawn dead peds off-screen
  if (peds.filter(p => p.dead).length > 12) {
    peds = peds.filter(p => !p.dead || Math.random() > 0.02);
  }
  if (peds.length < 70 && Math.random() < 0.03) spawnPed();
}

function updateParticles(dt) {
  for (const p of particles) {
    p.t += dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= (1 - 2 * dt); p.vy *= (1 - 2 * dt);
  }
  particles = particles.filter(p => p.t < p.life);
  if (particles.length > 400) particles.splice(0, particles.length - 400);
}

function updateWanted(dt) {
  if (wanted > 0) {
    const near = nearestCopDist();
    if (near > 750) {
      hiddenTimer += dt;
      if (hiddenTimer > 6) {
        wanted--;
        hiddenTimer = 0;
        if (wanted === 0) { toast('YOU LOST THEM', 'Wanted level cleared', 2); }
        else toast('WANTED ★' + wanted, 'Stay out of sight', 1.4);
      }
    } else hiddenTimer = Math.max(0, hiddenTimer - dt * 2);
    if (nearestCopDist() > 90) bustedProgress = Math.max(0, bustedProgress - dt * 1.5);
  } else {
    bustedProgress = Math.max(0, bustedProgress - dt * 2);
    hiddenTimer = 0;
  }
}

function updateMission(dt) {
  if (activeMission) {
    if (missionTimer > 0) {
      missionTimer -= dt;
      if (missionTimer <= 0) {
        toast('MISSION FAILED', activeMission.name + ' — out of time', 2.5);
        AudioSys.jingle(false);
        activeMission = null;
        missionIdx = 0;
        return;
      }
    }
    const p = activeMission.points[missionIdx];
    if (p) {
      const inCarOk = !p.needCar || player.inCar;
      if (inCarOk && dist2(player.x, player.y, p.x, p.y) < 46 * 46) {
        missionIdx++;
        AudioSys.cash();
        spawnParticles(p.x, p.y, 14, '#4da3ff', 160);
        if (missionIdx >= activeMission.points.length) {
          money += activeMission.reward;
          activeMission.done = true;
          toast('MISSION PASSED!', `+P${activeMission.reward} · ${activeMission.name}`, 3.2);
          AudioSys.jingle(true);
          saveGame();
          activeMission = null;
          missionIdx = 0;
        } else {
          toast('CHECKPOINT', activeMission.points[missionIdx].text, 1.4);
        }
      }
    }
  } else {
    // look for giver
    for (const m of MISSIONS) {
      if (m.done) continue;
      if (dist2(player.x, player.y, m.giver.x, m.giver.y) < 40 * 40) {
        activeMission = m;
        missionIdx = 0;
        missionTimer = m.time || 0;
        AudioSys.stationNext();
        toast(m.name, m.points[0].text, 2.5);
        break;
      }
    }
  }
}

function die() {
  if (state !== 'playing') return;
  state = 'wasted';
  DOM.msgWasted.classList.remove('hidden');
  AudioSys.jingle(false);
  money = Math.max(0, money - 100);
  setTimeout(() => {
    DOM.msgWasted.classList.add('hidden');
    respawnAt('hospital');
    state = 'playing';
  }, 2600);
}
function busted() {
  if (state !== 'playing') return;
  state = 'busted';
  DOM.msgBusted.classList.remove('hidden');
  AudioSys.jingle(false);
  money = Math.floor(money * 0.9);
  wanted = 0; bustedProgress = 0;
  setTimeout(() => {
    DOM.msgBusted.classList.add('hidden');
    respawnAt('police');
    state = 'playing';
  }, 2600);
}
function respawnAt(where) {
  player.inCar = null;
  player.health = 100;
  player.invuln = 3;
  wanted = 0; lastWanted = -1;
  if (where === 'hospital') {
    player.x = 4 * BLOCK * TS + 2.5 * TS;  // sidewalk at Hospital block (4,0)
    player.y = 0 * BLOCK * TS + 5 * TS;
    toast('HOSPITAL', 'Bills paid: P100', 2);
  } else {
    player.x = 1 * BLOCK * TS + 2.5 * TS;  // sidewalk at Police HQ block (1,3)
    player.y = 3 * BLOCK * TS + 5 * TS;
    toast('POLICE STATION', 'Released with a warning', 2);
  }
  // clear cops
  for (const c of cars) if (c.police) c.dead = true;
  cars = cars.filter(c => !c.dead);
  cam.x = player.x; cam.y = player.y;
  saveGame();
}

function updateCamera(dt) {
  let tx = player.x, ty = player.y;
  if (player.inCar) {
    tx += Math.cos(player.inCar.a) * 70;
    ty += Math.sin(player.inCar.a) * 70;
  }
  const k = 1 - Math.pow(0.002, dt);
  cam.x = lerp(cam.x, tx, k);
  cam.y = lerp(cam.y, ty, k);
  const hw = viewW / 2, hh = viewH / 2;
  cam.x = clamp(cam.x, hw * 0.4, WORLD - hw * 0.4);
  cam.y = clamp(cam.y, hh * 0.4, WORLD - hh * 0.4);
  if (cam.x < hw) cam.x = hw;
  if (cam.y < hh) cam.y = hh;
  if (cam.x > WORLD - hw) cam.x = Math.min(cam.x, Math.max(WORLD - hw, hw));
  if (cam.y > WORLD - hh) cam.y = Math.min(cam.y, Math.max(WORLD - hh, hh));
  cam.shake = Math.max(0, cam.shake - 30 * dt);
}

// ---------------------------------------------------------------- update root
function update(dt) {
  time += dt;
  syncPlayingClass();

  if (state === 'playing') {
    // global keys
    if (wasPressed('KeyE')) tryEnterExit();
    if (wasPressed('KeyF')) punch();
    if (wasPressed('KeyR')) {
      AudioSys.stationNext();
      AudioSys.station = (AudioSys.station + 1) % 4;
      toast('RADIO: ' + AudioSys.STATIONS[AudioSys.station], '', 1.2);
    }
    if (wasPressed('KeyM')) {
      AudioSys.muted = !AudioSys.muted;
      toast(AudioSys.muted ? 'AUDIO MUTED' : 'AUDIO ON', '', 1);
    }

    if (player.inCar) updatePlayerCar(dt);
    else updateFoot(dt);

    updateTraffic(dt);
    updateCopSpawn(dt);
    updatePeds(dt);
    updateParticles(dt);
    updateWanted(dt);
    updateMission(dt);
    updateCamera(dt);

    // autosave
    saveTimer += dt;
    if (saveTimer > 30) { saveTimer = 0; saveGame(); }

    AudioSys.update(dt, !!player.inCar, player.inCar ? player.inCar.speed : 0, wanted, nearestCopDist());
    updateHUD();
  } else if (state === 'menu') {
    // ambient world motion behind menu
    time += 0;
    updateTraffic(dt);
    updatePeds(dt);
    updateParticles(dt);
    // slow pan
    cam.x = WORLD / 2 + Math.cos(time * 0.05) * 700;
    cam.y = WORLD / 2 + Math.sin(time * 0.07) * 700;
    cam.x = clamp(cam.x, viewW / 2, WORLD - viewW / 2);
    cam.y = clamp(cam.y, viewH / 2, WORLD - viewH / 2);
  }
  pressed.clear();
}

// ---------------------------------------------------------------- render
function render() {
  ctx.save();
  const sx = cam.shake > 0 ? rnd(-cam.shake, cam.shake) : 0;
  const sy = cam.shake > 0 ? rnd(-cam.shake, cam.shake) : 0;
  ctx.scale(dpr, dpr);
  ctx.translate(viewW / 2 - cam.x + sx, viewH / 2 - cam.y + sy);

  // world slice
  const x0 = clamp(cam.x - viewW / 2 - 40, 0, WORLD);
  const y0 = clamp(cam.y - viewH / 2 - 40, 0, WORLD);
  const x1 = clamp(cam.x + viewW / 2 + 40, 0, WORLD);
  const y1 = clamp(cam.y + viewH / 2 + 40, 0, WORLD);
  if (worldCv) ctx.drawImage(worldCv, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);

  const inView = (x, y, m = 80) =>
    x > cam.x - viewW / 2 - m && x < cam.x + viewW / 2 + m &&
    y > cam.y - viewH / 2 - m && y < cam.y + viewH / 2 + m;

  // mission giver / checkpoints
  const drawMarker = (x, y, color, label, pulse) => {
    const r = 26 + Math.sin(time * 4) * 5;
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, r + 12, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = color; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.font = 'bold 20px Arial';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y);
    ctx.restore();
  };
  for (const m of MISSIONS) {
    if (!m.done && !activeMission && inView(m.giver.x, m.giver.y)) {
      drawMarker(m.giver.x, m.giver.y, '#ffb703', '$', true);
    }
  }
  if (activeMission) {
    const p = activeMission.points[missionIdx];
    if (p && inView(p.x, p.y)) drawMarker(p.x, p.y, '#4da3ff', '●', true);
    // off-screen arrow
    if (p && !inView(p.x, p.y, 0)) {
      const a = angTo(cam.x, cam.y, p.x, p.y);
      const ax = cam.x + Math.cos(a) * (Math.min(viewW, viewH) / 2 - 60);
      const ay = cam.y + Math.sin(a) * (Math.min(viewW, viewH) / 2 - 60);
      ctx.save();
      ctx.translate(ax, ay); ctx.rotate(a);
      ctx.fillStyle = '#4da3ff';
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-10, 9); ctx.lineTo(-10, -9); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
  }

  // peds
  for (const p of peds) {
    if (p.dead) { // body
      if (!inView(p.x, p.y)) continue;
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#7a1f1f';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 14, 9, p.a, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      continue;
    }
    if (!inView(p.x, p.y)) continue;
    drawPerson(p, p.down > 0);
  }

  // cars
  for (const c of cars) {
    if (c.dead) continue;
    if (!inView(c.x, c.y, 60)) continue;
    drawCar(c);
  }

  // player on foot
  if (!player.inCar && state !== 'menu') {
    drawPerson({
      x: player.x, y: player.y, a: player.angle,
      shirt: '#ffb703', skin: '#5a3a22',
      down: 0, walkPhase: player.walkPhase, isPlayer: true,
    }, false);
    // punch flash
    if (player.punchCd > 0.25) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(player.x, player.y, 30, player.angle - 0.7, player.angle + 0.7);
      ctx.stroke();
    }
  }

  // particles
  for (const pt of particles) {
    if (!inView(pt.x, pt.y)) continue;
    ctx.globalAlpha = 1 - pt.t / pt.life;
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;

  // busted ring
  if (bustedProgress > 0 && state === 'playing') {
    ctx.strokeStyle = '#4da3ff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(player.x, player.y, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(bustedProgress / 1.1, 0, 1));
    ctx.stroke();
  }

  ctx.restore();

  // vignette
  const vg = ctx.createRadialGradient(viewW / 2, viewH / 2, Math.min(viewW, viewH) * 0.45,
                                      viewW / 2, viewH / 2, Math.max(viewW, viewH) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, viewW, viewH);

  renderMinimap();
}

function drawPerson(p, down) {
  ctx.save();
  ctx.translate(p.x, p.y);
  if (down) {
    ctx.rotate(p.a || 0);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(2, 3, 13, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.shirt;
    ctx.beginPath(); ctx.ellipse(0, 0, 13, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.skin;
    ctx.beginPath(); ctx.arc(11, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }
  const a = p.a || 0;
  ctx.rotate(a);
  const bob = p.isPlayer ? Math.sin(p.walkPhase || 0) * 1.5 : Math.sin((p.x + p.y + time * 40) * 0.1) * 1;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(2, 4, 11, 8, 0, 0, Math.PI * 2); ctx.fill();
  // legs
  ctx.fillStyle = '#2a2f38';
  ctx.fillRect(-4, -7 + bob, 9, 5);
  ctx.fillRect(-4, 2 - bob, 9, 5);
  // body
  ctx.fillStyle = p.shirt;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, 0, 10, 8.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  // head
  ctx.fillStyle = p.skin;
  ctx.beginPath(); ctx.arc(4, 0, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (p.isPlayer) { // cap
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(4, 0, 6, -1.2, 1.2); ctx.fill();
  }
  ctx.restore();
}

function drawCar(c) {
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.a);
  const w = c.type.w, h = c.type.h;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-w / 2 + 4, -h / 2 + 5, w, h, 5);
  else ctx.rect(-w / 2 + 4, -h / 2 + 5, w, h);
  ctx.fill();
  // body
  ctx.fillStyle = c.wreck ? '#2b2b2b' : c.color;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, 5);
  else ctx.rect(-w / 2, -h / 2, w, h);
  ctx.fill(); ctx.stroke();
  if (!c.wreck) {
    // windshield + rear window
    ctx.fillStyle = 'rgba(20,30,45,0.85)';
    ctx.fillRect(w * 0.05, -h / 2 + 3, 7, h - 6);
    ctx.fillRect(-w * 0.28, -h / 2 + 3, 5, h - 6);
    // roof
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(-w * 0.18, -h / 2 + 3, w * 0.34, h - 6);
    // headlights
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(w / 2 - 4, -h / 2 + 2, 3, 5);
    ctx.fillRect(w / 2 - 4, h / 2 - 7, 3, 5);
    // taillights
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(-w / 2 + 1, -h / 2 + 2, 3, 4);
    ctx.fillRect(-w / 2 + 1, h / 2 - 6, 3, 4);
  }
  // police livery + lightbar
  if (c.police && !c.wreck) {
    ctx.fillStyle = '#1b3d8a';
    ctx.fillRect(-w * 0.3, -h / 2, w * 0.55, h);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 8px Arial';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.save(); ctx.rotate(-c.a); ctx.fillText('SAPS', -c.x + c.x, 0); ctx.restore();
    // lightbar
    const phase = Math.floor(c.lightPhase * 6) % 2;
    ctx.fillStyle = phase ? '#ff2d2d' : '#2d6dff';
    ctx.globalAlpha = 0.95;
    ctx.fillRect(-4, -h / 2 - 3, 9, 4);
    ctx.globalAlpha = phase ? 0.35 : 0.35;
    ctx.fillStyle = phase ? '#2d6dff' : '#ff2d2d';
    ctx.fillRect(-4, h / 2 - 1, 9, 4);
    ctx.globalAlpha = 1;
    // glow
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = phase ? '#ff2d2d' : '#2d6dff';
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  // wreck smoke
  if (c.wreck) {
    if (Math.random() < 0.15) {
      particles.push({ x: c.x, y: c.y, vx: rnd(-10, 10), vy: rnd(-30, -10),
        life: 1.2, t: 0, color: 'rgba(60,60,60,0.7)', size: rnd(4, 9) });
    }
    ctx.fillStyle = '#c0392b';
    ctx.globalAlpha = 0.5 + Math.sin(time * 8) * 0.3;
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function renderMinimap() {
  if (!miniBase) return;
  const S = mini.width;
  const scale = S / WORLD;
  mctx.clearRect(0, 0, S, S);
  // center on player
  mctx.save();
  const px = player.x * scale, py = player.y * scale;
  mctx.translate(S / 2 - px, S / 2 - py);
  mctx.drawImage(miniBase, 0, 0, WORLD, WORLD, 0, 0, S, S);
  // dots
  const dot = (x, y, r, col) => {
    mctx.fillStyle = col;
    mctx.beginPath(); mctx.arc(x * scale, y * scale, r, 0, Math.PI * 2); mctx.fill();
  };
  for (const c of cars) {
    if (c.dead || c.wreck) continue;
    if (c.police) dot(c.x, c.y, 3, '#4da3ff');
    else if (c.stolen) dot(c.x, c.y, 2.5, '#ffb703');
  }
  for (const m of MISSIONS) if (!m.done && !activeMission) dot(m.giver.x, m.giver.y, 3.5, '#ffb703');
  if (activeMission && activeMission.points[missionIdx]) {
    const p = activeMission.points[missionIdx];
    mctx.fillStyle = '#4da3ff';
    mctx.beginPath(); mctx.arc(p.x * scale, p.y * scale, 4, 0, Math.PI * 2); mctx.fill();
  }
  mctx.restore();
  // player arrow
  mctx.save();
  mctx.translate(S / 2, S / 2);
  mctx.rotate((player.inCar ? player.inCar.a : player.angle) + Math.PI / 2);
  mctx.fillStyle = '#fff';
  mctx.strokeStyle = '#000'; mctx.lineWidth = 1.5;
  mctx.beginPath(); mctx.moveTo(0, -7); mctx.lineTo(5, 6); mctx.lineTo(0, 3); mctx.lineTo(-5, 6); mctx.closePath();
  mctx.fill(); mctx.stroke();
  mctx.restore();
  // border ring
  mctx.strokeStyle = 'rgba(0,0,0,0.5)';
  mctx.strokeRect(0.5, 0.5, S - 1, S - 1);
}

// ---------------------------------------------------------------- loop
let lastT = 0, rafId = 0;
function loop(now) {
  rafId = requestAnimationFrame(loop);
  const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
  lastT = now;
  try {
    update(dt);
    render();
  } catch (e) {
    console.error('loop error', e);
  }
}

// ---------------------------------------------------------------- state / menu
function setPlaying() {
  state = 'playing';
  DOM.menuStart.classList.add('hidden');
  DOM.pauseMenu.classList.add('hidden');
  AudioSys.init();
  AudioSys.resume();
  requestWake();
  cam.x = player.x; cam.y = player.y;
  lastWanted = -1;
  syncPlayingClass();
  updateHUD();
}
function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  DOM.pauseMenu.classList.remove('hidden');
}
function resume() {
  if (state !== 'paused') return;
  state = 'playing';
  DOM.pauseMenu.classList.add('hidden');
  lastT = 0;
}
function quitToMenu() {
  saveGame();
  state = 'menu';
  DOM.pauseMenu.classList.add('hidden');
  DOM.menuStart.classList.remove('hidden');
  DOM.btnContinue.style.display = hasSave() ? '' : 'none';
}

// ---------------------------------------------------------------- events
window.addEventListener('keydown', e => {
  if (KEY_CODES.has(e.code)) e.preventDefault();
  if (!keys[e.code]) pressed.add(e.code);
  keys[e.code] = true;

  if (e.code === 'Escape') {
    if (state === 'playing') pause();
    else if (state === 'paused') resume();
  }
  if (e.code === 'KeyH' && state === 'playing') {
    toast('WASD move · E vehicle · Space brake · F punch · R radio', 'Esc pauses', 3.5);
  }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  joyReset();
  if (state === 'playing') pause();
});
window.addEventListener('orientationchange', () => setTimeout(resize, 250));

// ---------------------------------------------------------------- touch input
const rootEl = document.documentElement;
let isTouch = false;
try {
  isTouch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    ('ontouchstart' in window && typeof screen !== 'undefined' &&
     Math.min(screen.width || 0, screen.height || 0) > 0 &&
     Math.min(screen.width, screen.height) < 820);
} catch (e) { isTouch = false; }
if (isTouch) rootEl.classList.add('touch');

const joy = { pointerId: null, cx: 0, cy: 0, r: 52 };
let playingClass = false;

function syncPlayingClass() {
  const on = isTouch && state === 'playing';
  if (on !== playingClass) {
    playingClass = on;
    rootEl.classList.toggle('playing', on);
  }
}

function setVKey(code, down) {
  if (down) {
    if (!keys[code]) { keys[code] = true; pressed.add(code); }
  } else {
    keys[code] = false;
  }
}

function joyReset() {
  joy.pointerId = null;
  setVKey('KeyW', false); setVKey('KeyS', false);
  setVKey('KeyA', false); setVKey('KeyD', false);
  if (DOM.joyBase) DOM.joyBase.classList.remove('on');
  if (DOM.joyKnob) DOM.joyKnob.style.transform = 'translate(0px, 0px)';
}

function joyMove(clientX, clientY) {
  const zone = DOM.joyZone;
  if (!zone || !zone.getBoundingClientRect) return;
  const rect = zone.getBoundingClientRect();
  const x = clientX - rect.left - joy.cx;
  const y = clientY - rect.top - joy.cy;
  const len = Math.hypot(x, y) || 1;
  const clamped = Math.min(len, joy.r);
  const kx = (x / len) * clamped, ky = (y / len) * clamped;
  if (DOM.joyKnob) DOM.joyKnob.style.transform = `translate(${kx}px, ${ky}px)`;
  const nx = kx / joy.r, ny = ky / joy.r;
  const d = 0.30; // deadzone
  setVKey('KeyW', ny < -d);
  setVKey('KeyS', ny > d);
  setVKey('KeyA', nx < -d);
  setVKey('KeyD', nx > d);
}

function bindHold(btnId, code) {
  const b = DOM[btnId];
  if (!b) return;
  const down = e => {
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    b.classList.add('held');
    setVKey(code, true);
  };
  const up = () => {
    b.classList.remove('held');
    setVKey(code, false);
  };
  b.addEventListener('pointerdown', down);
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('lostpointercapture', up);
}

function bindEdge(btnId, code) {
  const b = DOM[btnId];
  if (!b) return;
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    b.classList.add('held');
    if (!keys[code]) { keys[code] = true; pressed.add(code); }
  });
  const up = () => {
    b.classList.remove('held');
    keys[code] = false;
  };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('lostpointercapture', up);
}

function bindJoystick() {
  const zone = DOM.joyZone;
  if (!zone) return;
  zone.addEventListener('pointerdown', e => {
    if (joy.pointerId !== null) return; // one finger per stick
    e.preventDefault();
    try { zone.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    const rect = zone.getBoundingClientRect ? zone.getBoundingClientRect() : { left: 0, top: 0 };
    joy.pointerId = e.pointerId;
    joy.cx = e.clientX - rect.left;
    joy.cy = e.clientY - rect.top;
    if (DOM.joyBase) {
      DOM.joyBase.style.left = joy.cx + 'px';
      DOM.joyBase.style.top = joy.cy + 'px';
      DOM.joyBase.classList.add('on');
    }
    joyMove(e.clientX, e.clientY);
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId !== joy.pointerId) return;
    e.preventDefault();
    joyMove(e.clientX, e.clientY);
  });
  const end = e => {
    if (e.pointerId !== joy.pointerId) return;
    joyReset();
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);
  zone.addEventListener('lostpointercapture', end);
}

if (isTouch || true) { // bind always; UI only visible when html.touch.playing
  bindJoystick();
  bindHold('tRun', 'ShiftLeft');    // sprint / boost
  bindHold('tBrake', 'Space');      // brake / handbrake
  bindEdge('tEnter', 'KeyE');       // enter / exit vehicle
  bindEdge('tPunch', 'KeyF');       // punch
  bindEdge('tRadio', 'KeyR');       // radio station
  if (DOM.tPause) {
    DOM.tPause.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (state === 'playing') pause();
    });
  }
  if (DOM.touchUI) {
    DOM.touchUI.addEventListener('contextmenu', e => e.preventDefault());
    DOM.touchUI.addEventListener('dragstart', e => e.preventDefault());
  }
}

function requestWake() {
  try {
    if (typeof navigator !== 'undefined' && navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request('screen').then(() => {}, () => {});
    }
  } catch (e) { /* not supported */ }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state === 'playing') requestWake();
});

DOM.btnPlay.addEventListener('click', () => { setPlaying(); });
DOM.btnContinue.addEventListener('click', () => {
  loadGame();
  setPlaying();
  toast('GAME LOADED', '', 1.5);
});
DOM.btnResume.addEventListener('click', resume);
DOM.btnSave.addEventListener('click', () => {
  const ok = saveGame();
  toast(ok ? 'GAME SAVED' : 'SAVE FAILED', '', 1.5);
});
DOM.btnQuit.addEventListener('click', quitToMenu);

// ---------------------------------------------------------------- boot
buildWorldData();
prerender();
initEntities();
money = 150;
cam.x = WORLD / 2; cam.y = WORLD / 2;
if (hasSave()) DOM.btnContinue.style.display = '';
updateHUD();
requestAnimationFrame(loop);

// test hooks
window.__LA = {
  get state() { return state; },
  start: setPlaying,
  step(dt) { update(dt); render(); },
  player, get cars() { return cars; }, get peds() { return peds; },
  get money() { return money; }, get wanted() { return wanted; },
  press(code) { if (!keys[code]) pressed.add(code); keys[code] = true; },
  release(code) { keys[code] = false; },
  missions: MISSIONS,
  get activeMission() { return activeMission; },
  abandonMission() { activeMission = null; missionIdx = 0; missionTimer = 0; },
  clearWanted() { wanted = 0; lastWanted = -1; bustedProgress = 0; hiddenTimer = 0;
    for (const c of cars) if (c.police) c.dead = true; },
  enterCar: tryEnterExit,
  // touch-control test helpers
  enableTouch() { isTouch = true; rootEl.classList.add('touch'); },
  joyPointerDown(id, x, y) {
    const h = DOM.joyZone && DOM.joyZone._h && DOM.joyZone._h.pointerdown;
    if (h) h({ pointerId: id, clientX: x, clientY: y, preventDefault() {} });
  },
  joyPointerMove(id, x, y) {
    const h = DOM.joyZone && DOM.joyZone._h && DOM.joyZone._h.pointermove;
    if (h) h({ pointerId: id, clientX: x, clientY: y, preventDefault() {} });
  },
  joyPointerUp(id) {
    const h = DOM.joyZone && DOM.joyZone._h && DOM.joyZone._h.pointerup;
    if (h) h({ pointerId: id, preventDefault() {} });
  },
  touchBtn(btnId, phase) {
    const h = DOM[btnId] && DOM[btnId]._h && DOM[btnId]._h.pointerdown;
    if (phase === 'down' && h) h({ pointerId: 99, preventDefault() {} });
    const u = DOM[btnId] && DOM[btnId]._h && DOM[btnId]._h.pointerup;
    if (phase === 'up' && u) u({ pointerId: 99, preventDefault() {} });
  },
};

})();