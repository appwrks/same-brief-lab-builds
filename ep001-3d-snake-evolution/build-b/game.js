// BRICKCOIL 3D — an original procedural 3D snake arcade game
// Uses the local Three.js ES module only. No external assets, fonts, or network calls.
import * as THREE from './three.module.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const N = 18;                       // playfield is N x N interior tiles
const TILE = 1;
const HALF = N / 2;                 // 9
const WALL_T = 0.62;                // outer boundary thickness
const WALL_H = 1.12;                // outer boundary height
const BRICK_H = 0.8;                // destructible brick height
const BASE_STEP = 0.195;            // seconds per grid step at start
const MIN_STEP = 0.095;             // fastest pace
const STEP_GAIN = 0.0065;           // pace gain per apple
const START_LEN = 4;
const SMASH_DURATION = 8.0;         // seconds of smash power
const POWERUP_FIRST_DELAY = 4.5;    // first power-up spawn
const POWERUP_RESPAWN = 5.5;        // delay after smash ends / field timeout
const POWERUP_FIELD_LIFE = 12.0;    // seconds a power-up waits on field
const WAVE_DELAY = 2.3;             // delay before a fresh brick wave
const MAX_SEGMENTS = 140;
const MAX_DEBRIS = 180;
const MAX_SPARKS = 520;
const MAX_RINGS = 10;
const MAX_POPUPS = 8;
const STORE_BEST = 'brickcoil3d_best_v1';
const STORE_MUTE = 'brickcoil3d_mute_v1';

const DIRS = {
  up: { x: 0, z: -1 },
  down: { x: 0, z: 1 },
  left: { x: -1, z: 0 },
  right: { x: 1, z: 0 },
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const cellKey = (x, z) => x + ',' + z;
const cellToWorld = (c) => (c - (N - 1) / 2) * TILE;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}
function shortAngle(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function loadStore(key, fallback) {
  try { const v = window.localStorage.getItem(key); return v === null ? fallback : v; } catch (e) { return fallback; }
}
function saveStore(key, value) {
  try { window.localStorage.setItem(key, String(value)); } catch (e) { /* opaque origin / disabled storage */ }
}

// ---------------------------------------------------------------------------
// Procedural Web Audio sound effects (no audio files)
// ---------------------------------------------------------------------------
const audio = {
  ctx: null, master: null, muted: false, noiseBuf: null,
  init() {
    if (this.ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 22; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.2;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      // shared white-noise buffer
      const len = Math.floor(this.ctx.sampleRate * 0.7);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      return true;
    } catch (e) { this.ctx = null; return false; }
  },
  unlock() {
    if (!this.init()) return;
    try { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); } catch (e) { /* ignore */ }
  },
  setMuted(m) {
    this.muted = !!m;
    if (this.master) { try { this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.015); } catch (e) { this.master.gain.value = this.muted ? 0 : 0.55; } }
  },
  ok() { return !!(this.ctx && !this.muted) && this.ctx.state === 'running'; },
  tone(freq, t0, dur, type = 'sine', vol = 0.25, freqEnd = null, attack = 0.006) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime + t0;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, freq), t);
    if (freqEnd !== null) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.03);
  },
  noise(t0, dur, vol = 0.3, filterType = 'bandpass', f0 = 1200, f1 = null, q = 0.9) {
    if (!this.ok() || !this.noiseBuf) return;
    const c = this.ctx, t = c.currentTime + t0;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = filterType; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== null) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t, Math.random() * 0.2); s.stop(t + dur + 0.03);
  },
  sfxEat() {
    this.noise(0, 0.075, 0.34, 'bandpass', 2300, 900, 1.2);
    this.tone(660, 0.02, 0.11, 'triangle', 0.2, 660);
    this.tone(990, 0.085, 0.16, 'sine', 0.22, 990);
    this.tone(1320, 0.12, 0.14, 'sine', 0.1, 1320);
  },
  sfxTurn() { this.tone(420, 0, 0.045, 'triangle', 0.045, 480); },
  sfxPowerup() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => { this.tone(f, i * 0.055, 0.2, 'triangle', 0.2, f); this.tone(f * 2, i * 0.055, 0.12, 'sine', 0.07, f * 2); });
    this.noise(0.05, 0.35, 0.1, 'highpass', 3500, 6500, 0.6);
    this.tone(130.8, 0, 0.5, 'sawtooth', 0.1, 261.6);
  },
  sfxPowerdown() {
    this.tone(520, 0, 0.16, 'triangle', 0.14, 300);
    this.tone(390, 0.11, 0.22, 'sine', 0.11, 196);
  },
  sfxSmash(combo = 1) {
    const pitch = 1 + Math.min(combo - 1, 5) * 0.07;
    this.tone(150 * pitch, 0, 0.2, 'sine', 0.42, 46, 0.004);
    this.noise(0, 0.24, 0.38, 'lowpass', 2400, 260, 0.8);
    this.noise(0.015, 0.09, 0.26, 'bandpass', 1500 * pitch, 700, 1.4);
    this.noise(0.07, 0.05, 0.16, 'bandpass', 2800 * pitch, 1200, 2.0);
    this.noise(0.13, 0.05, 0.12, 'bandpass', 2100, 900, 2.0);
    this.tone(330 * pitch, 0.01, 0.12, 'square', 0.08, 165);
  },
  sfxWallClear() {
    [392, 523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, i * 0.07, 0.26, 'triangle', 0.16, f));
    this.noise(0, 0.5, 0.1, 'bandpass', 500, 2600, 0.7);
  },
  sfxWaveRise() {
    this.noise(0, 0.42, 0.13, 'bandpass', 260, 1100, 0.9);
    this.tone(98, 0, 0.42, 'sawtooth', 0.08, 146.8);
  },
  sfxGameOver() {
    this.tone(392, 0, 0.24, 'triangle', 0.24, 392);
    this.tone(329.6, 0.16, 0.24, 'triangle', 0.22, 329.6);
    this.tone(261.6, 0.32, 0.3, 'triangle', 0.2, 261.6);
    this.tone(174.6, 0.5, 0.55, 'sawtooth', 0.16, 87.3);
    this.tone(87.3, 0.5, 0.5, 'sine', 0.3, 43.6);
    this.noise(0, 0.32, 0.3, 'lowpass', 1800, 180, 0.8);
  },
  sfxClick() { this.tone(740, 0, 0.06, 'triangle', 0.12, 880); },
  sfxBest() {
    [659.25, 830.6, 987.8, 1318.5].forEach((f, i) => this.tone(f, 0.62 + i * 0.08, 0.3, 'triangle', 0.14, f));
  },
};

// ---------------------------------------------------------------------------
// Procedural CanvasTextures
// ---------------------------------------------------------------------------
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function makeBrickTexture(renderer) {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  // warm mortar backdrop
  g.fillStyle = '#f0d2a8'; g.fillRect(0, 0, S, S);
  const rows = 4, brickH = S / rows, brickW = S / 2;
  let seed = 1337;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const tones = ['#c9531f', '#d8622a', '#b8451b', '#e07232', '#cf5a24', '#c04a1d', '#dc6a2e', '#b34a22'];
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (brickW / 2);
    for (let i = -1; i < 3; i++) {
      const x = i * brickW + off, y = r * brickH;
      g.save();
      g.beginPath(); g.rect(x + 3, y + 3, brickW - 6, brickH - 6); g.clip();
      const base = tones[Math.floor(rnd() * tones.length)];
      g.fillStyle = base; g.fillRect(x, y, brickW, brickH);
      // top-left highlight & bottom-right shade
      const grad = g.createLinearGradient(x, y, x + brickW, y + brickH);
      grad.addColorStop(0, 'rgba(255,225,170,0.34)');
      grad.addColorStop(0.35, 'rgba(255,200,140,0.05)');
      grad.addColorStop(0.7, 'rgba(60,10,0,0.06)');
      grad.addColorStop(1, 'rgba(40,5,0,0.34)');
      g.fillStyle = grad; g.fillRect(x, y, brickW, brickH);
      // speckle grain
      for (let k = 0; k < 46; k++) {
        const px = x + rnd() * brickW, py = y + rnd() * brickH;
        g.fillStyle = rnd() > 0.5 ? 'rgba(255,215,160,0.16)' : 'rgba(70,20,0,0.18)';
        g.fillRect(px, py, 1 + rnd() * 2.2, 1 + rnd() * 1.6);
      }
      // subtle highlight ridge on top edge
      g.fillStyle = 'rgba(255,235,190,0.38)'; g.fillRect(x + 4, y + 4, brickW - 8, 2.5);
      g.fillStyle = 'rgba(60,15,0,0.32)'; g.fillRect(x + 4, y + brickH - 7, brickW - 8, 3);
      // occasional crack
      if (rnd() > 0.55) {
        g.strokeStyle = 'rgba(70,20,5,0.5)'; g.lineWidth = 1.4;
        g.beginPath();
        let cx = x + 20 + rnd() * (brickW - 40), cy = y + 8;
        g.moveTo(cx, cy);
        for (let k = 0; k < 4; k++) { cx += (rnd() - 0.5) * 20; cy += (brickH - 16) / 4; g.lineTo(cx, cy); }
        g.stroke();
      }
      g.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeFloorTexture(renderer) {
  const PX = 64, S = N * PX, c = makeCanvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#0c1730'; g.fillRect(0, 0, S, S);
  let seed = 90210;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return (seed - 1) / 2147483646; };
  // tiles
  for (let x = 0; x < N; x++) {
    for (let z = 0; z < N; z++) {
      const px = x * PX, pz = z * PX;
      const checker = (x + z) % 2 === 0;
      const gx = g.createLinearGradient(px, pz, px + PX, pz + PX);
      if (checker) { gx.addColorStop(0, '#12203f'); gx.addColorStop(1, '#0e1a35'); }
      else { gx.addColorStop(0, '#101c39'); gx.addColorStop(1, '#0c1630'); }
      g.fillStyle = gx; g.fillRect(px, pz, PX, PX);
      // faint inner bevel
      g.strokeStyle = 'rgba(120,180,255,0.09)'; g.lineWidth = 1; g.strokeRect(px + 1.5, pz + 1.5, PX - 3, PX - 3);
      // tiny corner ticks
      g.fillStyle = 'rgba(90,160,240,0.16)';
      g.fillRect(px + 5, pz + 5, 2, 2); g.fillRect(px + PX - 7, pz + 5, 2, 2);
      g.fillRect(px + 5, pz + PX - 7, 2, 2); g.fillRect(px + PX - 7, pz + PX - 7, 2, 2);
      // sparse scuffs
      for (let k = 0; k < 3; k++) {
        if (rnd() > 0.55) {
          g.fillStyle = 'rgba(150,200,255,0.035)';
          g.fillRect(px + 8 + rnd() * (PX - 24), pz + 8 + rnd() * (PX - 24), 6 + rnd() * 14, 1.5);
        }
      }
    }
  }
  // crisp gridlines
  g.strokeStyle = 'rgba(70,130,210,0.62)'; g.lineWidth = 2;
  for (let i = 0; i <= N; i++) {
    const p = i * PX;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(S, p); g.stroke();
  }
  // bright intersections
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const px = i * PX, pz = j * PX;
      g.fillStyle = 'rgba(90,210,255,0.16)'; g.beginPath(); g.arc(px, pz, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(150,232,255,0.82)'; g.beginPath(); g.arc(px, pz, 2.3, 0, Math.PI * 2); g.fill();
    }
  }
  // inner border glow along arena edge
  g.strokeStyle = 'rgba(255,77,134,0.5)'; g.lineWidth = 4; g.strokeRect(2, 2, S - 4, S - 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function makeMetalTexture() {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, '#2a3858'); grad.addColorStop(0.45, '#1b2742'); grad.addColorStop(1, '#131c33');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 520; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.07)';
    g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 22, 1);
  }
  // panel seams
  g.strokeStyle = 'rgba(5,8,18,0.65)'; g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, S - 3, S - 3);
  g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.stroke();
  g.strokeStyle = 'rgba(150,190,255,0.16)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(S / 2 + 3, 4); g.lineTo(S / 2 + 3, S - 4); g.stroke();
  // rivets
  for (const [x, y] of [[16, 16], [S / 2 - 16, 16], [S / 2 + 16, 16], [S - 16, 16], [16, S - 16], [S / 2 - 16, S - 16], [S / 2 + 16, S - 16], [S - 16, S - 16], [16, S / 2 - 16], [S - 16, S / 2 - 16]]) {
    g.fillStyle = 'rgba(5,8,16,0.7)'; g.beginPath(); g.arc(x + 1, y + 1.5, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#5c739c'; g.beginPath(); g.arc(x, y, 4.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(220,235,255,0.55)'; g.beginPath(); g.arc(x - 1.2, y - 1.2, 1.6, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeAppleTexture() {
  const S = 128, c = makeCanvas(S, S), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, '#ff7a6e'); grad.addColorStop(0.35, '#f02d44'); grad.addColorStop(0.75, '#c11030'); grad.addColorStop(1, '#8a0a24');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  let seed = 77;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 150; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,220,190,0.22)' : 'rgba(255,170,140,0.16)';
    g.beginPath(); g.arc(rnd() * S, rnd() * S, 0.6 + rnd() * 1.3, 0, Math.PI * 2); g.fill();
  }
  // glossy streak
  const gl = g.createLinearGradient(S * 0.25, 0, S * 0.45, S * 0.6);
  gl.addColorStop(0, 'rgba(255,255,255,0.0)'); gl.addColorStop(0.45, 'rgba(255,255,255,0.38)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gl; g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRadialTexture(stops, size = 128) {
  const c = makeCanvas(size, size), g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSkyTexture() {
  const c = makeCanvas(64, 512), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#02040c');
  grad.addColorStop(0.3, '#050a1c');
  grad.addColorStop(0.52, '#0b1536');
  grad.addColorStop(0.66, '#1a1b4c');
  grad.addColorStop(0.76, '#2a1a52');
  grad.addColorStop(0.86, '#0a0f26');
  grad.addColorStop(1, '#03050c');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowTexture() {
  return makeRadialTexture([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']], 128);
}

// ---------------------------------------------------------------------------
// Renderer, scene, camera
// ---------------------------------------------------------------------------
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050914);
const sceneFog = new THREE.Fog(0x070b1a, 42, 84);
scene.fog = sceneFog;

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / Math.max(1, window.innerHeight), 0.5, 180);
const CAM_TARGET = new THREE.Vector3(0, 0.25, 0.35);
const CAM_ELEV = THREE.MathUtils.degToRad(53);
const CAM_DIR = new THREE.Vector3(0, Math.sin(CAM_ELEV), Math.cos(CAM_ELEV));
let camFitDist = 30;
let camYaw = 0.2;

// Textures
const brickTex = makeBrickTexture(renderer);
const floorTex = makeFloorTexture(renderer);
const metalTexBase = makeMetalTexture();
const appleTex = makeAppleTexture();
const glowTex = makeGlowTexture();
const skyTex = makeSkyTexture();
const brickDebrisColors = ['#f0702e', '#de5a20', '#ff823a', '#cc4a1c', '#f6dcb4', '#b24218', '#ff9648'];

// ---------------------------------------------------------------------------
// Backdrop: sky dome, stars, floating stage, glow
// ---------------------------------------------------------------------------
{
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(80, 32, 20),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  scene.add(sky);

  // stars
  const starCount = 340, sp = new Float32Array(starCount * 3), sc = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.acos(rand(-0.15, 0.95)), r = rand(46, 68);
    sp[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    sp[i * 3 + 1] = Math.cos(ph) * r + 8;
    sp[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
    const tint = pick([[0.65, 0.85, 1], [1, 1, 1], [1, 0.85, 0.65], [0.75, 0.7, 1]]);
    const b = rand(0.35, 1);
    sc[i * 3] = tint[0] * b; sc[i * 3 + 1] = tint[1] * b; sc[i * 3 + 2] = tint[2] * b;
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.34, vertexColors: true, map: glowTex, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));

  // ground disc far below
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(55, 48),
    new THREE.MeshStandardMaterial({ color: 0x060a16, roughness: 0.95, metalness: 0.1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.15;
  scene.add(ground);

  // radial under-glow on ground
  const glowUnder = new THREE.Mesh(
    new THREE.PlaneGeometry(42, 42),
    new THREE.MeshBasicMaterial({
      map: makeRadialTexture([[0, 'rgba(70,150,255,0.5)'], [0.4, 'rgba(90,70,220,0.24)'], [0.72, 'rgba(255,70,150,0.08)'], [1, 'rgba(0,0,0,0)']], 256),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    })
  );
  glowUnder.rotation.x = -Math.PI / 2;
  glowUnder.position.y = -1.12;
  scene.add(glowUnder);
}

// ---------------------------------------------------------------------------
// Lights
// ---------------------------------------------------------------------------
const hemiLight = new THREE.HemisphereLight(0xa8d4ff, 0x1a1238, 1.25);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff0d8, 2.5);
sunLight.position.set(9, 19, 11);
sunLight.target.position.set(0, 0, 0);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 48;
sunLight.shadow.camera.left = -13.5;
sunLight.shadow.camera.right = 13.5;
sunLight.shadow.camera.top = 13.5;
sunLight.shadow.camera.bottom = -13.5;
sunLight.shadow.bias = -0.0006;
sunLight.shadow.normalBias = 0.025;
scene.add(sunLight);
scene.add(sunLight.target);

const rimLight = new THREE.DirectionalLight(0x4fc8ff, 1.15);
rimLight.position.set(-10, 8, -12);
scene.add(rimLight);

const fillMagenta = new THREE.PointLight(0xff4d86, 55, 30, 2);
fillMagenta.position.set(0, 4.5, 11.5);
scene.add(fillMagenta);

// ---------------------------------------------------------------------------
// Arena: pedestal, floor, indestructible boundary walls
// ---------------------------------------------------------------------------
const ARENA_SPAN = N + WALL_T * 2;
{
  // pedestal
  const pedW = ARENA_SPAN + 0.9;
  const ped = new THREE.Mesh(
    new THREE.BoxGeometry(pedW, 0.56, pedW),
    new THREE.MeshStandardMaterial({ color: 0x0c1428, roughness: 0.55, metalness: 0.55 })
  );
  ped.position.y = -0.30;
  ped.receiveShadow = true;
  scene.add(ped);

  // pedestal neon under-trim
  const trimMat = new THREE.MeshBasicMaterial({ color: 0x3fb8ff });
  const trimH = 0.05, ty = -0.41, off = pedW / 2 + 0.005;
  for (let i = 0; i < 4; i++) {
    const horiz = i < 2, s = i % 2 === 0 ? 1 : -1;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(horiz ? pedW : trimH, trimH, horiz ? trimH : pedW), trimMat);
    trim.position.set(horiz ? 0 : s * off, ty, horiz ? s * off : 0);
    scene.add(trim);
  }

  // floor slab (visible side edge) + textured top
  const floorSide = new THREE.Mesh(
    new THREE.BoxGeometry(N + 0.06, 0.06, N + 0.06),
    new THREE.MeshStandardMaterial({ color: 0x0a1226, roughness: 0.6, metalness: 0.4 })
  );
  floorSide.position.y = -0.025;
  scene.add(floorSide);
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.62, metalness: 0.28, color: 0xffffff });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(N, N), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.006;
  floor.receiveShadow = true;
  scene.add(floor);

  // boundary walls
  const wallMatSide = new THREE.MeshStandardMaterial({ map: metalTexBase.clone(), roughness: 0.42, metalness: 0.72, color: 0xb9c8ea });
  wallMatSide.map.repeat.set(9, 1);
  wallMatSide.map.needsUpdate = true;
  const wallMatEnd = new THREE.MeshStandardMaterial({ map: metalTexBase, roughness: 0.42, metalness: 0.72, color: 0xb9c8ea });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xff4d86, emissive: 0xff2a6d, emissiveIntensity: 2.4, roughness: 0.3, metalness: 0.2 });
  const wallLen = N + WALL_T * 2 + 0.5;
  const wallOff = HALF + WALL_T / 2;
  for (let i = 0; i < 4; i++) {
    const alongX = i < 2, s = i % 2 === 0 ? 1 : -1;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(alongX ? wallLen : WALL_T, WALL_H, alongX ? WALL_T : wallLen), wallMatSide);
    wall.position.set(alongX ? 0 : s * wallOff, WALL_H / 2, alongX ? s * wallOff : 0);
    wall.castShadow = true; wall.receiveShadow = true;
    scene.add(wall);
    // top rail
    const rail = new THREE.Mesh(new THREE.BoxGeometry(alongX ? wallLen + 0.02 : WALL_T * 0.34, 0.07, alongX ? WALL_T * 0.34 : wallLen + 0.02), railMat);
    rail.position.set(alongX ? 0 : s * wallOff, WALL_H + 0.035, alongX ? s * wallOff : 0);
    scene.add(rail);
    // inner face glow strip (pink hazard line)
    const strip = new THREE.Mesh(new THREE.BoxGeometry(alongX ? N + 0.04 : 0.03, 0.07, alongX ? 0.03 : N + 0.04), railMat);
    strip.position.set(alongX ? 0 : s * (HALF + 0.012), WALL_H * 0.68, alongX ? s * (HALF + 0.012) : 0);
    scene.add(strip);
  }
  // corner posts
  const postMat = new THREE.MeshStandardMaterial({ map: metalTexBase, color: 0xdbe6ff, roughness: 0.35, metalness: 0.8 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xffc23d, emissive: 0xff9a1f, emissiveIntensity: 1.3, roughness: 0.35, metalness: 0.6 });
  const corner = wallOff + WALL_T * 0.02;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(WALL_T * 1.36, WALL_H + 0.2, WALL_T * 1.36), postMat);
    post.position.set(sx * corner, (WALL_H + 0.2) / 2, sz * corner);
    post.castShadow = true;
    scene.add(post);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(WALL_T * 1.12, 0.08, WALL_T * 1.12), capMat);
    cap.position.set(sx * corner, WALL_H + 0.24, sz * corner);
    scene.add(cap);
  }
}

// ---------------------------------------------------------------------------
// Snake meshes (pooled). Smooth interpolation between discrete grid steps.
// ---------------------------------------------------------------------------
const snakeRoot = new THREE.Group();
scene.add(snakeRoot);

const BODY_BANDS = 3;
const bodyNormColor = [new THREE.Color('#0fdcff'), new THREE.Color('#0bb6f0'), new THREE.Color('#27ffc0')];
const bodySmashColor = [new THREE.Color('#ffb01c'), new THREE.Color('#ff8612'), new THREE.Color('#ff4c36')];
const bodyNormEmis = [new THREE.Color('#0787b8'), new THREE.Color('#06608f'), new THREE.Color('#0a9d7a')];
const bodySmashEmis = [new THREE.Color('#c25e00'), new THREE.Color('#b84000'), new THREE.Color('#ad1c26')];
const bodyMats = [];
for (let i = 0; i < BODY_BANDS; i++) {
  bodyMats.push(new THREE.MeshStandardMaterial({
    color: bodyNormColor[i].clone(), emissive: bodyNormEmis[i].clone(), emissiveIntensity: 0.46,
    roughness: 0.26, metalness: 0.22,
  }));
}
const headNormColor = new THREE.Color('#22dcff'), headSmashColor = new THREE.Color('#ffd23d');
const headNormEmis = new THREE.Color('#0a80b4'), headSmashEmis = new THREE.Color('#c25e00');
const headMat = new THREE.MeshStandardMaterial({ color: headNormColor.clone(), emissive: headNormEmis.clone(), emissiveIntensity: 0.48, roughness: 0.22, metalness: 0.25 });

const auraMat = new THREE.MeshBasicMaterial({ color: 0xffa53a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
const segGeo = new THREE.CapsuleGeometry(0.335, 0.5, 6, 16); segGeo.rotateX(Math.PI / 2);
const auraGeo = new THREE.CapsuleGeometry(0.49, 0.56, 6, 14); auraGeo.rotateX(Math.PI / 2);

const segBodies = [], segAuras = [];
for (let i = 0; i < MAX_SEGMENTS; i++) {
  const m = new THREE.Mesh(segGeo, bodyMats[i % BODY_BANDS]);
  m.castShadow = true; m.receiveShadow = true; m.visible = false;
  snakeRoot.add(m); segBodies.push(m);
  const a = new THREE.Mesh(auraGeo, auraMat);
  a.visible = false; a.renderOrder = 2;
  snakeRoot.add(a); segAuras.push(a);
}

// Head
const headGroup = new THREE.Group();
snakeRoot.add(headGroup);
{
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.45, 28, 20), headMat);
  headMesh.scale.set(1.2, 0.96, 1.12);
  headMesh.castShadow = true; headMesh.receiveShadow = true;
  headGroup.add(headMesh);
  // brow ridge
  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.085, 0.18), new THREE.MeshStandardMaterial({ color: 0x0a3348, roughness: 0.4, metalness: 0.5, emissive: 0x0d5a78, emissiveIntensity: 0.6 }));
  brow.position.set(0, 0.335, 0.21); brow.rotation.x = -0.35;
  headGroup.add(brow);
  // eyes
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.2 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x05070f, roughness: 0.3, metalness: 0.2 });
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12), eyeMat);
    eye.position.set(sx * 0.225, 0.19, 0.315);
    headGroup.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), pupilMat);
    pupil.position.set(sx * 0.225, 0.2, 0.42);
    headGroup.add(pupil);
  }
  // little nostril dots / snout vent
  const vent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.06), pupilMat);
  vent.position.set(0, -0.07, 0.485);
  headGroup.add(vent);
}
const headAura = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 14), auraMat);
headAura.renderOrder = 2;
headGroup.add(headAura);
const headHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x3de8ff, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
headHalo.scale.set(2.0, 2.0, 1); headHalo.position.y = 0.1;
headGroup.add(headHalo);
const headLight = new THREE.PointLight(0x3de8ff, 18, 6.5, 2);
headLight.position.set(0, 0.75, 0);
headGroup.add(headLight);

// ---------------------------------------------------------------------------
// Apple / Core Fruit
// ---------------------------------------------------------------------------
const appleGroup = new THREE.Group();
scene.add(appleGroup);
let appleHalo;
{
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 28, 20),
    new THREE.MeshStandardMaterial({ map: appleTex, roughness: 0.18, metalness: 0.08, emissive: 0x5a0616, emissiveIntensity: 0.55 })
  );
  body.scale.set(1, 0.94, 1); body.position.y = 0.46; body.castShadow = true;
  appleGroup.add(body);
  // two-lobed top nub
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), body.material);
  top.position.set(0, 0.68, 0); top.scale.set(1.25, 0.55, 1.05);
  appleGroup.add(top);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.24, 8), new THREE.MeshStandardMaterial({ color: 0x7a4a25, roughness: 0.85 }));
  stem.position.set(0.03, 0.88, 0); stem.rotation.z = -0.22;
  appleGroup.add(stem);
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), new THREE.MeshStandardMaterial({ color: 0x4dff9a, emissive: 0x18a35a, emissiveIntensity: 0.75, roughness: 0.4 }));
  leaf.scale.set(1.25, 0.22, 0.62); leaf.position.set(0.2, 0.92, 0.02); leaf.rotation.set(0.25, 0.3, -0.45);
  appleGroup.add(leaf);
  appleHalo = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 2.1),
    new THREE.MeshBasicMaterial({ map: glowTex, color: 0xff4d5e, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  appleHalo.rotation.x = -Math.PI / 2; appleHalo.position.y = 0.025;
  appleGroup.add(appleHalo);
}

// ---------------------------------------------------------------------------
// Smash Core (power-up)
// ---------------------------------------------------------------------------
const powerGroup = new THREE.Group();
scene.add(powerGroup);
const powerParts = {};
{
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffc23d, emissive: 0xff9a1f, emissiveIntensity: 1.3, roughness: 0.2, metalness: 0.65, flatShading: true });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), goldMat);
  core.castShadow = true;
  powerParts.core = core; powerGroup.add(core);
  const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), new THREE.MeshBasicMaterial({ color: 0xfff4c2 }));
  powerParts.inner = inner; powerGroup.add(inner);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd35a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.032, 8, 44), ringMat);
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.024, 8, 36), ringMat);
  powerParts.ringA = ringA; powerParts.ringB = ringB; powerGroup.add(ringA, ringB);
  const beacon = new THREE.Mesh(
    new THREE.RingGeometry(0.4, 0.5, 44),
    new THREE.MeshBasicMaterial({ color: 0xffc23d, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  beacon.rotation.x = -Math.PI / 2; beacon.position.y = 0.035;
  powerParts.beacon = beacon; powerGroup.add(beacon);
  const beacon2 = beacon.clone(); beacon2.material = beacon.material.clone(); beacon2.position.y = 0.04;
  powerParts.beacon2 = beacon2; powerGroup.add(beacon2);
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 2.9),
    new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffb02e, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  halo.rotation.x = -Math.PI / 2; halo.position.y = 0.02;
  powerParts.halo = halo; powerGroup.add(halo);
  const pl = new THREE.PointLight(0xffb02e, 26, 6, 2);
  pl.position.y = 0.9;
  powerParts.light = pl; powerGroup.add(pl);
  powerGroup.visible = false;
}

// ---------------------------------------------------------------------------
// FX pools: debris cubes (instanced), spark points, shock rings, DOM popups
// ---------------------------------------------------------------------------
const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
const debrisMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.04, emissive: 0x3a1204, emissiveIntensity: 0.75 });
const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
debrisMesh.castShadow = true;
debrisMesh.frustumCulled = false;
scene.add(debrisMesh);
const debris = [];
const _dummy = new THREE.Object3D();
const _col = new THREE.Color();
for (let i = 0; i < MAX_DEBRIS; i++) {
  debris.push({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), rv: new THREE.Vector3(), size: new THREE.Vector3(1, 1, 1), life: 0, maxLife: 1, groundY: 0.1 });
  _dummy.position.set(0, -100, 0); _dummy.scale.setScalar(0.0001); _dummy.updateMatrix();
  debrisMesh.setMatrixAt(i, _dummy.matrix);
  debrisMesh.setColorAt(i, _col.set('#d8622a'));
}
debrisMesh.instanceMatrix.needsUpdate = true;
debrisMesh.instanceColor.needsUpdate = true;

// Sparks
const sparkPos = new Float32Array(MAX_SPARKS * 3);
const sparkCol = new Float32Array(MAX_SPARKS * 3);
const sparks = [];
for (let i = 0; i < MAX_SPARKS; i++) {
  sparks.push({ alive: false, vel: new THREE.Vector3(), life: 0, maxLife: 1, r: 1, g: 1, b: 1, size: 1 });
  sparkPos[i * 3 + 1] = -999;
}
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
const sparkPoints = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
  size: 0.26, map: glowTex, vertexColors: true, transparent: true, opacity: 0.95,
  blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false,
}));
sparkPoints.frustumCulled = false;
scene.add(sparkPoints);

// Shockwave rings
const rings = [];
const ringGeo = new THREE.RingGeometry(0.9, 1.0, 56);
for (let i = 0; i < MAX_RINGS; i++) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(ringGeo, mat);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.055; mesh.visible = false;
  scene.add(mesh);
  rings.push({ alive: false, mesh, mat, age: 0, life: 0.5, r0: 0.3, r1: 2.2 });
}

// DOM popups
const popupLayer = document.getElementById('popups');
const popups = [];
for (let i = 0; i < MAX_POPUPS; i++) {
  const el = document.createElement('div');
  el.className = 'popup'; el.style.opacity = '0';
  popupLayer.appendChild(el);
  popups.push({ el, alive: false, life: 0, maxLife: 1, world: new THREE.Vector3(), rise: 1.3 });
}
function spawnPopup(text, cls, x, y, z, maxLife = 1.0) {
  let p = popups.find((q) => !q.alive);
  if (!p) p = popups.reduce((a, b) => (a.life / a.maxLife < b.life / b.maxLife ? a : b));
  p.alive = true; p.life = maxLife; p.maxLife = maxLife; p.world.set(x, y, z);
  p.el.textContent = text; p.el.className = 'popup ' + (cls || '');
  p.el.style.opacity = '1';
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let state = 'title'; // 'title' | 'playing' | 'paused' | 'gameover'
let time = 0;        // visual clock (seconds)
let lastHudSync = 0;

let snake = null;
let apple = null;
let powerup = null;
let bricks = new Map();
let waveIndex = 0;
let waveCount = 0;
let waveRespawnTimer = 0;

let score = 0;
let best = 0;
let bricksSmashed = 0;
let applesEaten = 0;
let bestAtStart = 0;
let newBest = false;

let smashActive = false;
let smashTimeLeft = 0;
let smashBlend = 0;       // smoothed 0..1 for visuals
let combo = 0;
let comboTimer = 0;
let powerupSpawnTimer = 0;

let shakeAmp = 0;
let snakeYaw = Math.PI / 2;   // rendered head yaw
let renderT = 1;              // interpolation factor of the snake
let deathCause = '';
let deathFlash = 0;
let applePop = 1;             // spawn pop animation timer
let powerPop = 1;

const brickGeo = new THREE.BoxGeometry(0.94, BRICK_H, 0.94);
brickGeo.translate(0, BRICK_H / 2, 0);
const brickMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.78, metalness: 0.04, emissive: 0x3a1206, emissiveIntensity: 0.32 });

function inBounds(x, z) { return x >= 0 && x < N && z >= 0 && z < N; }
function block(x, z, w, h) { const out = []; for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) out.push([x + i, z + j]); return out; }

// Hand-authored fair brick layouts. Every layout leaves corridors and never seals the arena.
const WAVE_DEFS = [
  // 0 — Corner Bastions
  () => [...block(3, 3, 2, 2), ...block(13, 3, 2, 2), ...block(3, 13, 2, 2), ...block(13, 13, 2, 2), ...block(8, 2, 2, 1), ...block(8, 15, 2, 1)],
  // 1 — Side Gates
  () => [...block(1, 4, 5, 1), ...block(12, 4, 5, 1), ...block(1, 13, 5, 1), ...block(12, 13, 5, 1), ...block(8, 2, 2, 2), ...block(8, 14, 2, 2)],
  // 2 — Lattice
  () => [...block(4, 2, 2, 4), ...block(12, 2, 2, 4), ...block(4, 12, 2, 4), ...block(12, 12, 2, 4), ...block(1, 8, 2, 2), ...block(15, 8, 2, 2)],
  // 3 — Brackets & Keep
  () => [...block(2, 3, 4, 1), ...block(2, 4, 1, 3), ...block(12, 3, 4, 1), ...block(15, 4, 1, 3), ...block(2, 14, 4, 1), ...block(2, 11, 1, 3), ...block(12, 14, 4, 1), ...block(15, 11, 1, 3), ...block(8, 8, 2, 2)],
  // 4 — Stripes
  () => [...block(2, 3, 5, 1), ...block(11, 3, 5, 1), ...block(6, 6, 6, 1), ...block(6, 11, 6, 1), ...block(2, 14, 5, 1), ...block(11, 14, 5, 1)],
  // 5 — Pillars & Bars
  () => [...block(5, 3, 2, 2), ...block(11, 3, 2, 2), ...block(5, 13, 2, 2), ...block(11, 13, 2, 2), ...block(8, 4, 2, 2), ...block(8, 12, 2, 2), ...block(2, 8, 2, 2), ...block(14, 8, 2, 2)],
];

function emptyCellSet() {
  const occ = new Set();
  for (const c of snake.cells) occ.add(cellKey(c.x, c.z));
  for (const k of bricks.keys()) occ.add(k);
  if (powerup) occ.add(cellKey(powerup.gx, powerup.gz));
  return occ;
}
function randomEmptyCell(opts = {}) {
  const occ = emptyCellSet();
  if (opts.excludeApple && apple) occ.add(cellKey(apple.gx, apple.gz));
  if (opts.excludePower && powerup) occ.add(cellKey(powerup.gx, powerup.gz));
  if (opts.excludeKey) occ.add(opts.excludeKey);
  const head = snake.cells[0];
  if (opts.avoidAhead) {
    for (let i = 1; i <= opts.avoidAhead; i++) {
      const x = head.x + snake.dir.x * i, z = head.z + snake.dir.z * i;
      if (inBounds(x, z)) occ.add(cellKey(x, z));
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (inBounds(x + dx, z + dz)) occ.add(cellKey(x + dx, z + dz));
      }
    }
  }
  const list = [];
  for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) if (!occ.has(cellKey(x, z))) list.push({ x, z });
  if (!list.length) return null;
  return list[Math.floor(Math.random() * list.length)];
}

function isEnclosed(gx, gz) {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = gx + dx, z = gz + dz;
    if (inBounds(x, z) && !bricks.has(cellKey(x, z))) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Spawning: apple, power-up, brick waves, FX
// ---------------------------------------------------------------------------
function spawnApple(excludeKey) {
  const c = randomEmptyCell({ excludePower: true, excludeKey });
  if (!c) { apple = null; appleGroup.visible = false; return; }
  apple = { gx: c.x, gz: c.z };
  appleGroup.position.set(cellToWorld(c.x), 0, cellToWorld(c.z));
  appleGroup.visible = true;
  applePop = 0;
}
function relocateApple() {
  if (!apple) { spawnApple(); return; }
  const old = cellKey(apple.gx, apple.gz);
  spawnApple(old);
}

function spawnPowerup(preview = false) {
  if (powerup) return false;
  const c = randomEmptyCell({ excludeApple: true, avoidAhead: preview ? 0 : 2 });
  if (!c) return false;
  powerup = { gx: c.x, gz: c.z, field: preview ? Infinity : POWERUP_FIELD_LIFE };
  powerGroup.position.set(cellToWorld(c.x), 0, cellToWorld(c.z));
  powerGroup.visible = true;
  powerPop = 0;
  return true;
}

function clearBricks() {
  for (const b of bricks.values()) scene.remove(b.mesh);
  bricks.clear();
}

function spawnWave(index, animate = true) {
  clearBricks();
  const def = WAVE_DEFS[index % WAVE_DEFS.length]();
  const head = snake.cells[0];
  const reserved = new Set();
  for (const c of snake.cells) reserved.add(cellKey(c.x, c.z));
  for (let i = 1; i <= 5; i++) {
    const x = head.x + snake.dir.x * i, z = head.z + snake.dir.z * i;
    if (inBounds(x, z)) reserved.add(cellKey(x, z));
  }
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (inBounds(head.x + dx, head.z + dz)) reserved.add(cellKey(head.x + dx, head.z + dz));
  }
  if (apple) reserved.add(cellKey(apple.gx, apple.gz));
  let n = 0;
  for (const [gx, gz] of def) {
    const k = cellKey(gx, gz);
    if (reserved.has(k) || bricks.has(k)) continue;
    if (powerup && powerup.gx === gx && powerup.gz === gz) continue;
    const mesh = new THREE.Mesh(brickGeo, brickMat);
    mesh.position.set(cellToWorld(gx), 0, cellToWorld(gz));
    mesh.castShadow = true; mesh.receiveShadow = true;
    const dist = Math.hypot(gx - head.x, gz - head.z);
    const delay = animate ? Math.min(0.75, dist * 0.04) : 0;
    if (animate) mesh.scale.set(1, 0.02, 1); else mesh.scale.set(1, 1, 1);
    scene.add(mesh);
    bricks.set(k, { mesh, gx, gz, delay, age: animate ? 0 : 99 });
    n++;
  }
  waveIndex = index;
  waveCount++;
  // Guarantee the apple is never sealed inside a brick pocket.
  if (apple && isEnclosed(apple.gx, apple.gz)) relocateApple();
  if (animate) sfxWaveRise();
  return n;
}

// --- FX spawners ---
function addShake(a) { shakeAmp = Math.min(0.75, Math.max(shakeAmp, a)); }

function spawnDebris(x, z, count, tint = null) {
  for (let n = 0; n < count; n++) {
    const idx = debris.findIndex((q) => !q.alive);
    if (idx < 0) return;
    const d = debris[idx];
    d.alive = true; d.life = d.maxLife = rand(1.0, 1.75);
    d.pos.set(x + rand(-0.38, 0.38), rand(0.3, 0.85), z + rand(-0.38, 0.38));
    const ang = Math.random() * Math.PI * 2, sp = rand(1.7, 6.2);
    d.vel.set(Math.cos(ang) * sp, rand(3.2, 7.6), Math.sin(ang) * sp);
    d.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    d.rv.set(rand(-10, 10), rand(-10, 10), rand(-10, 10));
    const s = rand(0.2, 0.42);
    d.size.set(s * rand(0.85, 1.5), s * rand(0.5, 0.9), s * rand(0.85, 1.4));
    d.groundY = d.size.y * 0.5 + 0.012;
    const col = tint ? tint : (Math.random() < 0.16 ? '#f6dcb4' : pick(brickDebrisColors));
    debrisMesh.setColorAt(idx, _col.set(col));
    debrisMesh.instanceColor.needsUpdate = true;
  }
}

function spawnSparks(x, y, z, count, colors, power = 1) {
  for (let n = 0; n < count; n++) {
    let idx = -1;
    for (let i = 0; i < MAX_SPARKS; i++) { if (!sparks[i].alive) { idx = i; break; } }
    if (idx < 0) return;
    const p = sparks[idx];
    p.alive = true; p.life = p.maxLife = rand(0.35, 0.85) * (0.8 + power * 0.2);
    const ang = Math.random() * Math.PI * 2, elev = rand(0.15, 1.25), sp = rand(1.2, 4.6) * power;
    const ch = Math.cos(elev) * sp;
    p.vel.set(Math.cos(ang) * ch, Math.sin(elev) * sp + 0.6, Math.sin(ang) * ch);
    const c = new THREE.Color(pick(colors));
    p.r = c.r; p.g = c.g; p.b = c.b;
    sparkPos[idx * 3] = x + rand(-0.12, 0.12);
    sparkPos[idx * 3 + 1] = y + rand(-0.1, 0.1);
    sparkPos[idx * 3 + 2] = z + rand(-0.12, 0.12);
    sparkCol[idx * 3] = p.r; sparkCol[idx * 3 + 1] = p.g; sparkCol[idx * 3 + 2] = p.b;
  }
}

function spawnRing(x, z, color, r0 = 0.3, r1 = 2.4, life = 0.5) {
  const r = rings.find((q) => !q.alive) || rings.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
  r.alive = true; r.age = 0; r.life = life; r.r0 = r0; r.r1 = r1;
  r.mat.color.set(color); r.mat.opacity = 1;
  r.mesh.position.set(x, 0.055, z);
  r.mesh.visible = true;
}

function resetFx() {
  for (let i = 0; i < MAX_DEBRIS; i++) {
    debris[i].alive = false;
    _dummy.position.set(0, -100, 0); _dummy.rotation.set(0, 0, 0); _dummy.scale.setScalar(0.0001); _dummy.updateMatrix();
    debrisMesh.setMatrixAt(i, _dummy.matrix);
  }
  debrisMesh.instanceMatrix.needsUpdate = true;
  for (let i = 0; i < MAX_SPARKS; i++) {
    sparks[i].alive = false;
    sparkPos[i * 3 + 1] = -999;
    sparkCol[i * 3] = 0; sparkCol[i * 3 + 1] = 0; sparkCol[i * 3 + 2] = 0;
  }
  sparkGeo.attributes.position.needsUpdate = true;
  sparkGeo.attributes.color.needsUpdate = true;
  for (const r of rings) { r.alive = false; r.mesh.visible = false; }
  for (const p of popups) { p.alive = false; p.el.style.opacity = '0'; }
  shakeAmp = 0; deathFlash = 0;
}

// ---------------------------------------------------------------------------
// Scoring, power-up, smash actions
// ---------------------------------------------------------------------------
function addScore(n) {
  score += n;
  updateHud();
  bumpStat('statScore');
}

function flashSmashHud() {
  const el = document.getElementById('smash');
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

function smashBrick(key, gx, gz) {
  const b = bricks.get(key);
  if (!b) return;
  bricks.delete(key);
  scene.remove(b.mesh);
  bricksSmashed++;
  combo = comboTimer > 0 ? combo + 1 : 1;
  comboTimer = 1.7;
  const bonus = 50 + 25 * Math.min(combo - 1, 4);
  const wx = cellToWorld(gx), wz = cellToWorld(gz);
  addScore(bonus);
  spawnPopup(combo > 1 ? `+${bonus} SMASH \u00d7${combo}` : `+${bonus} SMASH`, 'gold', wx, 1.05, wz, 1.05);
  spawnDebris(wx, wz, 18);
  spawnSparks(wx, 0.55, wz, 22, ['#ffc23d', '#ff9a2e', '#fff0b0', '#ff6a3a'], 1.15);
  spawnRing(wx, wz, '#ffb02e', 0.35, 2.3 + combo * 0.12, 0.42);
  addShake(0.22 + Math.min(combo - 1, 4) * 0.025);
  audio.sfxSmash(combo);
  if (bricks.size === 0) {
    waveRespawnTimer = WAVE_DELAY;
    addScore(100);
    spawnPopup('+100 WALLS CLEARED', 'gold', wx, 1.45, wz, 1.4);
    audio.sfxWallClear();
  }
}

function activateSmash() {
  smashActive = true;
  smashTimeLeft = SMASH_DURATION;
  combo = 0; comboTimer = 0;
  const head = snake.cells[0];
  const wx = cellToWorld(head.x), wz = cellToWorld(head.z);
  spawnRing(wx, wz, '#ffc23d', 0.3, 2.7, 0.55);
  spawnRing(wx, wz, '#fff0b0', 0.2, 1.9, 0.42);
  spawnSparks(wx, 0.6, wz, 30, ['#ffc23d', '#ffe89a', '#ff9a2e', '#ffffff'], 1.25);
  addShake(0.14);
  flashSmashHud();
}

function endSmash() {
  smashActive = false;
  smashTimeLeft = 0;
  combo = 0; comboTimer = 0;
  powerupSpawnTimer = POWERUP_RESPAWN;
  audio.sfxPowerdown();
}

function pickupPowerup() {
  if (!powerup) return;
  powerup = null;
  powerGroup.visible = false;
  score += 25;
  activateSmash();
  powerupSpawnTimer = POWERUP_RESPAWN;
  const head = snake.cells[0];
  spawnPopup('+25 SMASH READY', 'gold', cellToWorld(head.x), 1.25, cellToWorld(head.z), 1.15);
  audio.sfxPowerup();
  bumpStat('statScore');
  updateHud();
}

// ---------------------------------------------------------------------------
// World reset & run lifecycle
// ---------------------------------------------------------------------------
function resetWorld(preview) {
  clearBricks();
  resetFx();
  apple = null; appleGroup.visible = false;
  powerup = null; powerGroup.visible = false;

  snake = {
    cells: [{ x: 9, z: 9 }, { x: 8, z: 9 }, { x: 7, z: 9 }, { x: 6, z: 9 }],
    prevCells: [{ x: 9, z: 9 }, { x: 8, z: 9 }, { x: 7, z: 9 }, { x: 6, z: 9 }],
    dir: DIRS.right, queue: [], stepInterval: BASE_STEP, stepAcc: 0,
  };
  snakeYaw = Math.PI / 2;
  renderT = 1;

  score = 0; bricksSmashed = 0; applesEaten = 0;
  smashActive = false; smashTimeLeft = 0; smashBlend = 0; combo = 0; comboTimer = 0;
  waveIndex = 0; waveCount = 0; waveRespawnTimer = 0;
  powerupSpawnTimer = preview ? Infinity : POWERUP_FIRST_DELAY;
  deathCause = ''; newBest = false;
  bestAtStart = best;

  spawnWave(0, false);
  spawnApple();
  if (preview) { spawnPowerup(true); powerPop = 1; }
  applePop = 1;
  updateHud(true);
  syncSnakeVisuals(1, 0);
}

// ---------------------------------------------------------------------------
// DOM references & HUD / overlays
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const dom = {
  hud: $('hud'), score: $('score'), best: $('best'), len: $('len'),
  statScore: $('statScore'), statBest: $('statBest'), statLen: $('statLen'),
  smash: $('smash'), smashFill: $('smashFill'), smashLabel: $('smashLabel'), smashTime: $('smashTime'),
  btnPause: $('btnPause'), btnMute: $('btnMute'),
  icoPause: document.querySelector('#btnPause .ico-pause'), icoPlay: document.querySelector('#btnPause .ico-play'),
  titleScreen: $('titleScreen'), pauseScreen: $('pauseScreen'), overScreen: $('overScreen'),
  titleBest: $('titleBest'), btnPlay: $('btnPlay'), btnResume: $('btnResume'), btnRestartPause: $('btnRestartPause'), btnAgain: $('btnAgain'),
  causeChip: $('causeChip'), causeSub: $('causeSub'), finalScore: $('finalScore'), finalBricks: $('finalBricks'),
  finalLen: $('finalLen'), finalBest: $('finalBest'), newBest: $('newBest'),
};

const setText = (el, v) => { const s = String(v); if (el.textContent !== s) el.textContent = s; };
let _lastFill = -1, _lastSmashSig = '';

function bumpStat(id) {
  const el = dom[id];
  if (!el) return;
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
}

function updateHudLive() {
  const pct = smashActive ? clamp(smashTimeLeft / SMASH_DURATION, 0, 1) * 100 : 0;
  const rounded = Math.round(pct * 2) / 2;
  if (rounded !== _lastFill) { dom.smashFill.style.width = rounded + '%'; _lastFill = rounded; }
  let mode = 'idle', label = 'SMASH MODE', txt = 'STANDBY';
  if (smashActive) { mode = 'active'; txt = smashTimeLeft.toFixed(1) + 's'; }
  else if (powerup) { mode = 'ready'; label = 'SMASH CORE'; txt = 'GRAB IT'; }
  else if (waveRespawnTimer > 0) { mode = 'rebuild'; label = 'WALLS'; txt = 'REBUILDING'; }
  const sig = mode + '|' + label + '|' + txt;
  if (sig !== _lastSmashSig) {
    _lastSmashSig = sig;
    dom.smash.classList.toggle('active', mode === 'active');
    dom.smash.classList.toggle('ready', mode === 'ready');
    dom.smash.classList.toggle('rebuild', mode === 'rebuild');
    dom.smashLabel.textContent = label;
    dom.smashTime.textContent = txt;
  }
}

function updateHud(force) {
  if (!snake) return;
  setText(dom.score, score);
  setText(dom.best, Math.max(best, score));
  setText(dom.len, snake.cells.length);
  updateHudLive();
}

function showScreen(name) {
  dom.titleScreen.classList.toggle('show', name === 'title');
  dom.pauseScreen.classList.toggle('show', name === 'pause');
  dom.overScreen.classList.toggle('show', name === 'over');
  dom.hud.classList.toggle('show', name !== 'title');
}

function updatePauseIcon() {
  const playing = state === 'playing';
  dom.icoPause.style.display = playing ? '' : 'none';
  dom.icoPlay.style.display = playing ? 'none' : '';
  dom.btnPause.setAttribute('aria-label', playing ? 'Pause game' : 'Resume game');
  dom.btnPause.title = playing ? 'Pause (P)' : 'Resume (P)';
}

function updateMuteIcon() {
  dom.btnMute.classList.toggle('muted', audio.muted);
  dom.btnMute.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
  dom.btnMute.title = audio.muted ? 'Unmute (M)' : 'Mute (M)';
}

function fillTitleBest() {
  dom.titleBest.textContent = best > 0 ? 'BEST SCORE \u00b7 ' + best : '';
}

function fillGameOver() {
  const info = {
    Boundary: { chip: 'OUTER BOUNDARY', cls: 'boundary', sub: 'The neon rail is indestructible. Turn earlier and plan your exit lane.' },
    Brick: { chip: 'BRICK WALL', cls: 'brick', sub: 'Bricks are lethal without a Smash Core. Grab the gold crystal, then ram straight through.' },
    Self: { chip: 'SELF COLLISION', cls: 'self', sub: 'You bit your own coil. Leave yourself room to turn.' },
  }[deathCause] || { chip: 'RUN ENDED', cls: 'self', sub: '' };
  dom.causeChip.textContent = info.chip;
  dom.causeChip.className = 'cause ' + info.cls;
  dom.causeSub.textContent = info.sub;
  dom.finalScore.textContent = score;
  dom.finalBricks.textContent = bricksSmashed;
  dom.finalLen.textContent = snake.cells.length;
  dom.finalBest.textContent = best;
  dom.newBest.classList.toggle('show', newBest);
}

// ---------------------------------------------------------------------------
// State transitions
// ---------------------------------------------------------------------------
function startRun() {
  audio.unlock();
  audio.sfxClick();
  resetWorld(false);
  state = 'playing';
  showScreen(null);
  updatePauseIcon();
  updateHud(true);
}

function togglePause() {
  if (state === 'playing') {
    state = 'paused';
    showScreen('pause');
    updatePauseIcon();
    audio.sfxClick();
  } else if (state === 'paused') {
    state = 'playing';
    showScreen(null);
    updatePauseIcon();
    audio.unlock();
    audio.sfxClick();
  }
}

function toggleMute() {
  audio.unlock();
  audio.setMuted(!audio.muted);
  saveStore(STORE_MUTE, audio.muted ? '1' : '0');
  updateMuteIcon();
  if (!audio.muted) audio.sfxClick();
}

function die(cause) {
  if (state !== 'playing') return;
  deathCause = cause;
  state = 'gameover';
  renderT = 1;
  const head = snake.cells[0];
  const hx = cellToWorld(head.x), hz = cellToWorld(head.z);
  const ix = hx + snake.dir.x * 0.42, iz = hz + snake.dir.z * 0.42;
  addShake(cause === 'Boundary' ? 0.62 : 0.46);
  const cols = cause === 'Brick' ? ['#ff9a3a', '#ffc23d', '#ff5a2a', '#f0d2a8', '#ffffff']
    : cause === 'Boundary' ? ['#ff4d86', '#ff8fb0', '#ffffff', '#ffc23d']
    : ['#3de8ff', '#9af4ff', '#ffffff', '#5dffd0'];
  spawnSparks(ix, 0.5, iz, 36, cols, 1.3);
  spawnRing(hx, hz, cause === 'Boundary' ? '#ff4d86' : cause === 'Brick' ? '#ff9a3e' : '#3de8ff', 0.4, 2.8, 0.6);
  if (cause === 'Brick') spawnDebris(ix, iz, 7);
  newBest = score > bestAtStart && score > 0;
  if (score > best) { best = score; saveStore(STORE_BEST, best); }
  audio.sfxGameOver();
  if (newBest) audio.sfxBest();
  fillGameOver();
  showScreen('over');
  updatePauseIcon();
  updateHud(true);
}

// ---------------------------------------------------------------------------
// Core gameplay step
// ---------------------------------------------------------------------------
function queueDir(name) {
  const d = DIRS[name];
  if (!d || state !== 'playing') return;
  const effective = snake.queue.length ? snake.queue[snake.queue.length - 1] : snake.dir;
  // anti-reversal: ignore 180-degree turns relative to the last queued/active heading
  if (d.x === -effective.x && d.z === -effective.z) return;
  // ignore duplicate heading
  if (d.x === effective.x && d.z === effective.z) return;
  if (snake.queue.length >= 2) return;
  snake.queue.push(d);
}

function sfxWaveRise() { audio.sfxWaveRise(); }

function advanceStep() {
  const dir = snake.queue.length ? snake.queue.shift() : snake.dir;
  if (dir !== snake.dir) { snake.dir = dir; audio.sfxTurn(); }
  const head = snake.cells[0];
  const nx = head.x + dir.x, nz = head.z + dir.z;
  // 1. outer boundary (always solid)
  if (nx < 0 || nx >= N || nz < 0 || nz >= N) { die('Boundary'); return false; }
  // 2. interior brick wall — smashable only while powered
  const k = cellKey(nx, nz);
  if (bricks.has(k)) {
    if (smashActive) smashBrick(k, nx, nz);
    else { die('Brick'); return false; }
  }
  // 3. self collision (the current tail cell is vacated unless growing, and apples never sit on the tail)
  for (let i = 0; i < snake.cells.length - 1; i++) {
    if (snake.cells[i].x === nx && snake.cells[i].z === nz) { die('Self'); return false; }
  }
  const ateApple = !!(apple && apple.gx === nx && apple.gz === nz);
  const atePower = !!(powerup && powerup.gx === nx && powerup.gz === nz);
  snake.prevCells = snake.cells.map((c) => ({ x: c.x, z: c.z }));
  snake.cells.unshift({ x: nx, z: nz });
  if (!ateApple) snake.cells.pop();

  if (ateApple) {
    applesEaten++;
    snake.stepInterval = Math.max(MIN_STEP, BASE_STEP - applesEaten * STEP_GAIN);
    const wx = cellToWorld(nx), wz = cellToWorld(nz);
    addScore(10);
    bumpStat('statLen');
    spawnPopup('+10', 'cyan', wx, 1.0, wz, 0.85);
    spawnSparks(wx, 0.5, wz, 24, ['#ff4d5e', '#ff8f6a', '#ffe0a0', '#5dff9a'], 1.05);
    spawnDebris(wx, wz, 4, '#ff4d5e');
    spawnRing(wx, wz, '#ff5c6e', 0.25, 1.5, 0.36);
    addShake(0.05);
    audio.sfxEat();
    spawnApple();
  }
  if (atePower) pickupPowerup();
  updateHud();
  return true;
}

function updatePlaying(dt) {
  // smash timer
  if (smashActive) {
    smashTimeLeft -= dt;
    if (comboTimer > 0) { comboTimer -= dt; if (comboTimer <= 0) { comboTimer = 0; combo = 0; } }
    if (smashTimeLeft <= 0) { smashTimeLeft = 0; endSmash(); }
  }
  // power-up field lifetime & respawn scheduling
  if (powerup) {
    if (Number.isFinite(powerup.field)) {
      powerup.field -= dt;
      if (powerup.field <= 0) {
        const wx = cellToWorld(powerup.gx), wz = cellToWorld(powerup.gz);
        spawnSparks(wx, 0.7, wz, 12, ['#ffc23d', '#fff0b0'], 0.7);
        powerup = null;
        powerGroup.visible = false;
        powerupSpawnTimer = 4.0;
      }
    }
  } else if (!smashActive) {
    powerupSpawnTimer -= dt;
    if (powerupSpawnTimer <= 0) {
      if (spawnPowerup(false)) {
        powerupSpawnTimer = 0;
        const wx = cellToWorld(powerup.gx), wz = cellToWorld(powerup.gz);
        spawnRing(wx, wz, '#ffc23d', 0.2, 1.8, 0.5);
      } else powerupSpawnTimer = 1.0;
    }
  }
  // rebuild wave once every brick is gone
  if (bricks.size === 0 && waveRespawnTimer > 0) {
    waveRespawnTimer -= dt;
    if (waveRespawnTimer <= 0) {
      waveRespawnTimer = 0;
      if (bricks.size === 0) spawnWave(waveIndex + 1, true);
    }
  }
  // grid stepping
  snake.stepAcc += dt;
  let guard = 0;
  while (state === 'playing' && snake.stepAcc >= snake.stepInterval && guard++ < 4) {
    snake.stepAcc -= snake.stepInterval;
    advanceStep();
  }
  if (state === 'playing' && snake.stepAcc > snake.stepInterval) snake.stepAcc = snake.stepInterval;
}

// ---------------------------------------------------------------------------
// Visual updates
// ---------------------------------------------------------------------------
const _haloA = new THREE.Color('#3de8ff'), _haloB = new THREE.Color('#ffb02e'), _haloTmp = new THREE.Color();

function syncSnakeVisuals(t, dt) {
  // --- material shift between normal (cyan) and smash (amber) forms
  for (let b = 0; b < BODY_BANDS; b++) {
    const m = bodyMats[b];
    m.color.lerpColors(bodyNormColor[b], bodySmashColor[b], smashBlend);
    m.emissive.lerpColors(bodyNormEmis[b], bodySmashEmis[b], smashBlend);
    m.emissiveIntensity = lerp(0.46, 0.92, smashBlend);
  }
  headMat.color.lerpColors(headNormColor, headSmashColor, smashBlend);
  headMat.emissive.lerpColors(headNormEmis, headSmashEmis, smashBlend);
  headMat.emissiveIntensity = lerp(0.48, 1.0, smashBlend);
  const pulse = 1 + Math.sin(time * 9) * 0.14;
  auraMat.opacity = smashBlend * 0.24 * pulse;
  auraMat.visible = smashBlend > 0.01;
  _haloTmp.lerpColors(_haloA, _haloB, smashBlend);
  headHalo.material.color.copy(_haloTmp);
  headHalo.material.opacity = lerp(0.22, 0.4, smashBlend) * pulse;
  headLight.color.copy(_haloTmp);
  headLight.intensity = lerp(12, 32, smashBlend) * pulse;

  const cells = snake.cells, prev = snake.prevCells, n = cells.length;
  // --- head
  const headC = cells[0], headP = prev[0] || headC;
  const hx = lerp(cellToWorld(headP.x), cellToWorld(headC.x), t);
  const hz = lerp(cellToWorld(headP.z), cellToWorld(headC.z), t);
  let dx = headC.x - headP.x, dz = headC.z - headP.z;
  let targetYaw = (dx !== 0 || dz !== 0) ? Math.atan2(dx, dz) : Math.atan2(snake.dir.x, snake.dir.z);
  snakeYaw += shortAngle(snakeYaw, targetYaw) * (dt > 0 ? Math.min(1, dt * 16) : 0);
  const headY = 0.43 + Math.sin(time * 5.2) * 0.012;
  headGroup.position.set(hx, headY, hz);
  headGroup.rotation.y = snakeYaw;
  if (state === 'gameover') headGroup.rotation.z = lerp(headGroup.rotation.z, 0.22, Math.min(1, dt * 6));
  else headGroup.rotation.z = 0;

  // --- body segments
  for (let j = 0; j < MAX_SEGMENTS; j++) {
    const i = j + 1;
    const body = segBodies[j], aura = segAuras[j];
    const active = i < n;
    if (!active) {
      if (body.visible) { body.visible = false; aura.visible = false; }
      continue;
    }
    body.visible = true;
    aura.visible = smashBlend > 0.01;
    const c = cells[i], p = prev[i] || c;
    const x = lerp(cellToWorld(p.x), cellToWorld(c.x), t);
    const z = lerp(cellToWorld(p.z), cellToWorld(c.z), t);
    const mdx = c.x - p.x, mdz = c.z - p.z;
    let yaw;
    if (mdx !== 0 || mdz !== 0) yaw = Math.atan2(mdx, mdz);
    else if (i - 1 > 0) yaw = Math.atan2(cells[i].x - cells[i - 1].x, cells[i].z - cells[i - 1].z);
    else yaw = snakeYaw;
    const taper = 1 - Math.min(i, 16) * 0.011;
    const y = 0.37 + Math.sin(time * 5.2 - i * 0.55) * 0.008 * (dt > 0 ? 1 : 0);
    body.position.set(x, y, z); body.rotation.y = yaw; body.scale.set(taper, taper, 1);
    aura.position.set(x, y, z); aura.rotation.y = yaw; aura.scale.set(taper * 1.01, taper * 1.01, 1.01);
  }
}

function updateWorldVisuals(dt) {
  // Apple
  if (apple) {
    applePop = Math.min(1, applePop + dt * 3.4);
    appleGroup.scale.setScalar(1.15 * Math.max(0.01, easeOutBack(applePop)));
    appleGroup.rotation.y += dt * 1.35;
    appleGroup.position.y = Math.sin(time * 2.6) * 0.045 + 0.03;
    appleHalo.material.opacity = 0.42 + 0.2 * Math.sin(time * 3.4);
    const hs = 1 + 0.08 * Math.sin(time * 3.4);
    appleHalo.scale.set(hs, hs, 1);
  }
  // Smash core
  if (powerup) {
    powerPop = Math.min(1, powerPop + dt * 3.0);
    const base = Math.max(0.01, easeOutBack(powerPop));
    const fade = Number.isFinite(powerup.field) ? clamp(powerup.field / 1.2, 0, 1) : 1;
    powerGroup.scale.setScalar(1.12 * base * (0.75 + 0.25 * fade));
    const cy = 0.74 + Math.sin(time * 2.9) * 0.085;
    powerParts.core.position.y = cy; powerParts.inner.position.y = cy;
    powerParts.core.rotation.y += dt * 1.9; powerParts.core.rotation.x = Math.sin(time * 1.4) * 0.25;
    powerParts.inner.rotation.y -= dt * 2.8;
    powerParts.ringA.position.y = cy; powerParts.ringB.position.y = cy;
    powerParts.ringA.rotation.x = time * 1.7; powerParts.ringA.rotation.y = time * 0.95;
    powerParts.ringB.rotation.x = -time * 1.35 + 0.9; powerParts.ringB.rotation.y = time * 2.0;
    const ph = (time * 1.15) % 1, ph2 = (time * 1.15 + 0.5) % 1;
    powerParts.beacon.scale.setScalar(0.6 + ph * 1.9);
    powerParts.beacon.material.opacity = (1 - ph) * 0.8;
    powerParts.beacon2.scale.setScalar(0.6 + ph2 * 1.9);
    powerParts.beacon2.material.opacity = (1 - ph2) * 0.8;
    powerParts.halo.material.opacity = 0.42 + 0.18 * Math.sin(time * 4.2);
    powerParts.light.intensity = 22 + Math.sin(time * 5.1) * 6;
  }
  // Brick rise-in animation
  for (const b of bricks.values()) {
    if (b.age < 98) {
      b.age += dt;
      const lt = clamp((b.age - b.delay) / 0.42, 0, 1);
      b.mesh.scale.y = Math.max(0.02, lt >= 1 ? 1 : easeOutBack(lt));
      if (lt >= 1) { b.mesh.scale.y = 1; b.age = 99; }
    }
  }
}

function updateDebris(dt) {
  let any = false;
  for (let i = 0; i < MAX_DEBRIS; i++) {
    const d = debris[i];
    if (!d.alive) continue;
    any = true;
    d.life -= dt;
    if (d.life <= 0) {
      d.alive = false;
      _dummy.position.set(0, -100, 0); _dummy.rotation.set(0, 0, 0); _dummy.scale.setScalar(0.0001); _dummy.updateMatrix();
      debrisMesh.setMatrixAt(i, _dummy.matrix);
      continue;
    }
    d.vel.y -= 16.5 * dt;
    d.pos.addScaledVector(d.vel, dt);
    if (d.pos.y < d.groundY) {
      d.pos.y = d.groundY;
      d.vel.y = -d.vel.y * 0.34;
      d.vel.x *= 0.7; d.vel.z *= 0.7;
      d.rv.multiplyScalar(0.62);
      if (Math.abs(d.vel.y) < 0.7) d.vel.y = 0;
    }
    d.rot.x += d.rv.x * dt; d.rot.y += d.rv.y * dt; d.rot.z += d.rv.z * dt;
    const fade = Math.min(1, d.life / 0.32);
    _dummy.position.copy(d.pos);
    _dummy.rotation.copy(d.rot);
    _dummy.scale.copy(d.size).multiplyScalar(fade);
    _dummy.updateMatrix();
    debrisMesh.setMatrixAt(i, _dummy.matrix);
  }
  if (any) debrisMesh.instanceMatrix.needsUpdate = true;
}

function updateSparks(dt) {
  let any = false;
  for (let i = 0; i < MAX_SPARKS; i++) {
    const p = sparks[i];
    if (!p.alive) continue;
    any = true;
    p.life -= dt;
    if (p.life <= 0) {
      p.alive = false;
      sparkPos[i * 3 + 1] = -999;
      sparkCol[i * 3] = sparkCol[i * 3 + 1] = sparkCol[i * 3 + 2] = 0;
      continue;
    }
    p.vel.y -= 7.5 * dt;
    const drag = Math.exp(-dt * 1.8);
    p.vel.x *= drag; p.vel.z *= drag;
    sparkPos[i * 3] += p.vel.x * dt;
    sparkPos[i * 3 + 1] += p.vel.y * dt;
    sparkPos[i * 3 + 2] += p.vel.z * dt;
    if (sparkPos[i * 3 + 1] < 0.04) { sparkPos[i * 3 + 1] = 0.04; p.vel.y = Math.abs(p.vel.y) * 0.4; }
    const f = clamp(p.life / (p.maxLife * 0.55), 0, 1);
    sparkCol[i * 3] = p.r * f; sparkCol[i * 3 + 1] = p.g * f; sparkCol[i * 3 + 2] = p.b * f;
  }
  if (any) {
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;
  }
}

function updateRings(dt) {
  for (const r of rings) {
    if (!r.alive) continue;
    r.age += dt;
    const t = r.age / r.life;
    if (t >= 1) { r.alive = false; r.mesh.visible = false; continue; }
    const rad = lerp(r.r0, r.r1, easeOutCubic(t));
    r.mesh.scale.set(rad, rad, rad);
    r.mat.opacity = Math.pow(1 - t, 1.5);
  }
}

function updateFx(dt) {
  updateDebris(dt);
  updateSparks(dt);
  updateRings(dt);
}

const _proj = new THREE.Vector3();
function updatePopups(dt) {
  const w = window.innerWidth, h = window.innerHeight;
  for (const p of popups) {
    if (!p.alive) continue;
    p.life -= dt;
    if (p.life <= 0) { p.alive = false; p.el.style.opacity = '0'; continue; }
    const k = 1 - p.life / p.maxLife;
    _proj.copy(p.world).project(camera);
    if (_proj.z > 1) { p.el.style.opacity = '0'; continue; }
    const x = (_proj.x * 0.5 + 0.5) * w;
    const y = (-_proj.y * 0.5 + 0.5) * h - k * 54;
    const sc = 0.85 + Math.min(1, k * 6) * 0.2;
    p.el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${sc.toFixed(3)})`;
    p.el.style.opacity = String(clamp(p.life / 0.3, 0, 1));
  }
}

// ---------------------------------------------------------------------------
// Camera: responsive auto-fit + gentle title orbit + shake
// ---------------------------------------------------------------------------
const _corner = new THREE.Vector3();
const _corners = [];
{
  const ext = HALF + WALL_T + 0.34;
  for (const x of [-ext, ext]) for (const z of [-ext, ext]) for (const y of [0, WALL_H + 0.32]) _corners.push(new THREE.Vector3(x, y, z));
}
function fitCamera() {
  let lo = 8, hi = 95;
  for (let it = 0; it < 26; it++) {
    const mid = (lo + hi) / 2;
    camera.position.copy(CAM_TARGET).addScaledVector(CAM_DIR, mid);
    camera.lookAt(CAM_TARGET);
    camera.updateMatrixWorld(true);
    let ok = true;
    for (const c of _corners) {
      _corner.copy(c).project(camera);
      if (Math.abs(_corner.x) > 0.9 || _corner.y > 0.7 || _corner.y < -0.84) { ok = false; break; }
    }
    if (ok) hi = mid; else lo = mid;
  }
  camFitDist = hi;
  // keep fog beyond the arena no matter how far the camera sits (portrait viewports pull back)
  sceneFog.near = camFitDist + 10;
  sceneFog.far = camFitDist + 36;
}
function resize() {
  const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fitCamera();
}

function updateCamera(dt) {
  const targetYaw = state === 'title' ? Math.sin(time * 0.33) * 0.22 : 0;
  if (dt > 0) camYaw += shortAngle(camYaw, targetYaw) * Math.min(1, dt * 3.2);
  const cy = Math.cos(camYaw), sy = Math.sin(camYaw);
  const dx = CAM_DIR.x * cy + CAM_DIR.z * sy;
  const dz = -CAM_DIR.x * sy + CAM_DIR.z * cy;
  let px = CAM_TARGET.x + dx * camFitDist;
  let py = CAM_TARGET.y + CAM_DIR.y * camFitDist;
  let pz = CAM_TARGET.z + dz * camFitDist;
  if (state === 'title') { px += Math.sin(time * 0.5) * 0.18; }
  let tx = CAM_TARGET.x, ty = CAM_TARGET.y, tz = CAM_TARGET.z;
  if (shakeAmp > 0.0005) {
    const s = shakeAmp;
    px += (Math.random() - 0.5) * s * 2.2;
    py += (Math.random() - 0.5) * s * 2.2;
    pz += (Math.random() - 0.5) * s * 1.2;
    tx += (Math.random() - 0.5) * s * 0.7;
    ty += (Math.random() - 0.5) * s * 0.7;
  }
  camera.position.set(px, py, pz);
  camera.lookAt(tx, ty, tz);
}

// ---------------------------------------------------------------------------
// Input: keyboard (Arrows + WASD + shortcuts), swipe, buttons
// ---------------------------------------------------------------------------
const KEY_DIRS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  w: 'up', W: 'up', s: 'down', S: 'down', a: 'left', A: 'left', d: 'right', D: 'right',
};

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const dir = KEY_DIRS[e.code] || KEY_DIRS[e.key];
  const isEnter = e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Enter';
  const isSpace = e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar';
  const isP = e.code === 'KeyP' || e.key === 'p' || e.key === 'P';
  const isEsc = e.code === 'Escape' || e.key === 'Escape' || e.key === 'Esc';
  const isM = e.code === 'KeyM' || e.key === 'm' || e.key === 'M';

  if (dir) {
    if (state === 'playing') { e.preventDefault(); if (!e.repeat) queueDir(dir); }
    else if (state === 'paused' && (e.code === 'Space')) { /* unreachable */ }
    return;
  }
  if (isSpace || isEnter) {
    e.preventDefault();
    if (e.repeat) return;
    if (state === 'title' || state === 'gameover') startRun();
    else if (state === 'paused') togglePause();
    return;
  }
  if (isP || isEsc) {
    if (e.repeat) return;
    if (state === 'playing' || state === 'paused') { e.preventDefault(); togglePause(); }
    return;
  }
  if (isM) {
    if (!e.repeat) toggleMute();
  }
});

// Swipe steering on the arena (touch / pen / mouse drag)
let swipe = null;
canvas.addEventListener('pointerdown', (e) => {
  if (state !== 'playing') { swipe = null; return; }
  swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', (e) => {
  if (!swipe || swipe.id !== e.pointerId || state !== 'playing') { swipe = null; return; }
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  swipe = null;
  if (Math.hypot(dx, dy) < 24) return;
  if (Math.abs(dx) > Math.abs(dy)) queueDir(dx > 0 ? 'right' : 'left');
  else queueDir(dy > 0 ? 'down' : 'up');
});
canvas.addEventListener('pointercancel', () => { swipe = null; });

function bindClick(el, fn) {
  el.addEventListener('click', (e) => { fn(e); if (el && el.blur) el.blur(); });
}
bindClick(dom.btnPlay, () => startRun());
bindClick(dom.btnAgain, () => startRun());
bindClick(dom.btnResume, () => togglePause());
bindClick(dom.btnRestartPause, () => startRun());
bindClick(dom.btnPause, () => { if (state === 'playing' || state === 'paused') togglePause(); });
bindClick(dom.btnMute, () => toggleMute());

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') togglePause();
});
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 60));

// ---------------------------------------------------------------------------
// Main loop (single requestAnimationFrame chain for the lifetime of the page)
// ---------------------------------------------------------------------------
let lastFrame = performance.now();
let frameCount = 0;

function frame(now) {
  requestAnimationFrame(frame);
  frameCount++;
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (!(dt > 0)) dt = 0.016;
  dt = Math.min(dt, 0.05);

  if (state !== 'paused') {
    time += dt;
    const targetBlend = smashActive ? 1 : 0;
    smashBlend += (targetBlend - smashBlend) * Math.min(1, dt * 11);
    if (Math.abs(smashBlend - targetBlend) < 0.002) smashBlend = targetBlend;

    if (state === 'playing') {
      updatePlaying(dt);
    }
    // effects and ambience keep animating on title and after game over
    updateFx(dt);
    updateWorldVisuals(dt);
    updateHudLive();
    shakeAmp *= Math.exp(-dt * 6.5);
    if (shakeAmp < 0.0006) shakeAmp = 0;

    if (state === 'playing') renderT = clamp(snake.stepAcc / snake.stepInterval, 0, 1);
    else if (state === 'title') renderT = 1;
  }

  syncSnakeVisuals(state === 'title' ? 1 : renderT, state === 'paused' ? 0 : dt);
  updateCamera(state === 'paused' ? 0 : dt);
  updatePopups(state === 'paused' ? 0 : dt);
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
(function boot() {
  const sb = parseInt(loadStore(STORE_BEST, '0'), 10);
  best = Number.isFinite(sb) && sb > 0 ? sb : 0;
  audio.muted = loadStore(STORE_MUTE, '0') === '1';
  updateMuteIcon();
  fillTitleBest();

  state = 'title';
  resetWorld(true);
  showScreen('title');
  updatePauseIcon();
  resize();
  lastFrame = performance.now();
  requestAnimationFrame(frame);
  window.__bcBooted = true;
  const notice = document.getElementById('bootNotice');
  if (notice) notice.classList.remove('show');
})();

// Lightweight debug / test hooks (read state + drive deterministic scenarios)
window.__brickcoil = {
  get state() { return state; },
  get snake() { return snake; },
  get bricks() { return bricks; },
  get apple() { return apple; },
  get powerup() { return powerup; },
  get score() { return score; },
  get best() { return best; },
  get bricksSmashed() { return bricksSmashed; },
  get smashActive() { return smashActive; },
  get smashTimeLeft() { return smashTimeLeft; },
  get waveRespawnTimer() { return waveRespawnTimer; },
  get deathCause() { return deathCause; },
  get renderT() { return renderT; },
  get frames() { return frameCount; },
  get shakeAmp() { return shakeAmp; },
  get debrisAlive() { let n = 0; for (const d of debris) if (d.alive) n++; return n; },
  get sparksAlive() { let n = 0; for (const p of sparks) if (p.alive) n++; return n; },
  get ringsAlive() { let n = 0; for (const r of rings) if (r.alive) n++; return n; },
  get smashBlend() { return smashBlend; },
  arenaNdc() {
    let maxX = 0, maxY = -9, minY = 9;
    for (const cc of _corners) { _corner.copy(cc).project(camera); maxX = Math.max(maxX, Math.abs(_corner.x)); maxY = Math.max(maxY, _corner.y); minY = Math.min(minY, _corner.y); }
    return { maxX, maxY, minY, dist: camFitDist };
  },
  setSmashTime(t) { if (smashActive) smashTimeLeft = t; },
  setPowerupField(t) { if (powerup) powerup.field = t; },
  placeSnake(cellsArr, dirName) {
    snake.cells = cellsArr.map(([x, z]) => ({ x, z }));
    snake.prevCells = cellsArr.map(([x, z]) => ({ x, z }));
    snake.dir = DIRS[dirName] || DIRS.right;
    snake.queue = []; snake.stepAcc = 0;
  },
  startRun, togglePause, die, queueDir, spawnPowerup, spawnWave, smashBrick, advanceStep,
  spawnApple, resetWorld, audio,
};
