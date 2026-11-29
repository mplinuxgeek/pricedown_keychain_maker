import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import opentype from 'opentype.js';
import defaultFontData from '../../Pricedown Bl.otf';
import { buildKeychain } from './geometry.js';
import { buildPartGeometries, toSTL, to3MF, PARTS } from './mesh.js';

// ---------- parameters (same names as pricedown_keychain.scad) ----------

const GROUPS = [
  ['Text', [
    { key: 'name', label: 'Names', type: 'text', value: 'Daniel' },
    { key: 'all_caps', label: 'All caps', type: 'checkbox', value: false },
    { key: 'text_size', label: 'Letter height', unit: 'mm', min: 4, max: 40, step: 0.5, value: 16 },
    { key: 'text_spacing', label: 'Letter spacing', unit: '×', min: 0.7, max: 1.3, step: 0.01, value: 0.95 },
    { key: 'min_gap', label: 'Min letter gap', unit: 'mm', min: 0, max: 3, step: 0.1, value: 1.2 },
    { key: 'fit_text', label: 'Fit name/stars', type: 'select', value: 'balance',
      options: [['balance', 'Balance sizes'], ['grow', 'Grow short names'], ['always', 'Name = star width'], ['off', 'Off']] },
    { key: 'fit_limit', label: 'Balance limit', unit: '±%', min: 0, max: 50, step: 1, value: 25 },
  ]],
  ['Stars', [
    { key: 'star_count', label: 'Count', min: 0, max: 10, step: 1, value: 5 },
    { key: 'star_size', label: 'Size', unit: 'mm', min: 4, max: 30, step: 0.5, value: 13 },
    { key: 'star_pitch', label: 'Pitch', unit: 'mm', min: 4, max: 30, step: 0.5, value: 14.5 },
    { key: 'star_offset', label: 'Row X offset', unit: 'mm', min: -20, max: 20, step: 0.5, value: 0 },
    { key: 'star_y', label: 'Row Y', unit: 'mm', min: -30, max: 0, step: 0.5, value: -9 },
    { key: 'star_tilt', label: 'Tilt', unit: '°', min: -36, max: 36, step: 1, value: 0 },
    { key: 'star_round', label: 'Corner rounding', unit: 'mm', min: 0, max: 2, step: 0.1, value: 0.8 },
  ]],
  ['Outlines', [
    { key: 'outline_mode', label: 'Mode', type: 'select', value: 'contour',
      options: [['contour', 'Contour (hug letters)'], ['filled', 'Filled (smooth blob)']] },
    { key: 'inline_w', label: 'Inner black', unit: 'mm', min: 0, max: 3, step: 0.1, value: 0.8 },
    { key: 'white_w', label: 'White border', unit: 'mm', min: 0, max: 5, step: 0.1, value: 1.6 },
    { key: 'outer_w', label: 'Outer black', unit: 'mm', min: 0.4, max: 6, step: 0.1, value: 2.4 },
    { key: 'close_r', label: 'Gap fill (filled)', unit: 'mm', min: 0, max: 8, step: 0.1, value: 2.5 },
    { key: 'contour_close', label: 'Gap fill (contour)', unit: 'mm', min: 0, max: 2, step: 0.1, value: 0.4 },
  ]],
  ['Layer heights', [
    { key: 'base_h', label: 'Black base', unit: 'mm', min: 0.4, max: 6, step: 0.1, value: 3.0 },
    { key: 'white_h', label: 'White border', unit: 'mm', min: 0, max: 3, step: 0.1, value: 1.0 },
    { key: 'inline_h', label: 'Inner black', unit: 'mm', min: 0, max: 3, step: 0.1, value: 0.6 },
    { key: 'top_h', label: 'Text + stars', unit: 'mm', min: 0.2, max: 3, step: 0.1, value: 2.0 },
  ]],
  ['Key ring', [
    { key: 'ring_enable', label: 'Enabled', type: 'checkbox', value: true },
    { key: 'ring_gap', label: 'Gap to outline', unit: 'mm', min: 0, max: 6, step: 0.1, value: 1.0 },
    { key: 'ring_y', label: 'Height (Y)', unit: 'mm', min: -20, max: 40, step: 0.5, value: 11 },
    { key: 'ring_d', label: 'Tab diameter', unit: 'mm', min: 4, max: 16, step: 0.5, value: 9 },
    { key: 'hole_d', label: 'Hole diameter', unit: 'mm', min: 1, max: 10, step: 0.1, value: 4 },
    { key: 'ring_merge', label: 'Merge into body', unit: 'mm', min: 0, max: 10, step: 0.5, value: 3 },
  ]],
  ['Colours', [
    { key: 'color_black', label: 'Base / inner', type: 'color', value: '#151515' },
    { key: 'color_white', label: 'Border / text', type: 'color', value: '#f4f4f4' },
    { key: 'color_yellow', label: 'Stars', type: 'color', value: '#f5c800' },
  ]],
];

const FIELDS = GROUPS.flatMap(([, f]) => f);
const STORE_KEY = 'pricedown-keychain-params-v3';
const params = Object.fromEntries(FIELDS.map((f) => [f.key, f.value]));
try {
  const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
  for (const f of FIELDS) if (f.key in saved && typeof saved[f.key] === typeof f.value) params[f.key] = saved[f.key];
  params.name = cleanNames(params.name);
} catch { /* storage unavailable */ }

// URL query parameters override saved settings, so a shared link opens
// the exact config. Only values that differ from the defaults are written.
function parseField(f, raw) {
  if (typeof f.value === 'number') {
    const n = Number(raw);
    return raw !== '' && Number.isFinite(n) ? n : undefined;
  }
  if (typeof f.value === 'boolean') return raw === '1' || raw === 'true';
  if (f.type === 'select') return f.options.some(([v]) => v === raw) ? raw : undefined;
  if (f.type === 'color') return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : undefined;
  return cleanNames(raw);
}

// One keychain per line: max MAX_NAMES lines of MAX_CHARS characters.
const MAX_NAMES = 30, MAX_CHARS = 24;
function cleanNames(raw) {
  return String(raw).replace(/\r/g, '').split('\n').slice(0, MAX_NAMES).map((l) => l.slice(0, MAX_CHARS)).join('\n');
}
const nameList = () => {
  const l = params.name.split('\n').map((s) => s.trim()).filter(Boolean)
    .map((s) => (params.all_caps ? s.toUpperCase() : s));
  return l.length ? l : [''];
};

const query = new URLSearchParams(location.search);
for (const f of FIELDS) {
  if (!query.has(f.key)) continue;
  const v = parseField(f, query.get(f.key));
  if (v !== undefined) params[f.key] = v;
}

function shareURL() {
  const q = new URLSearchParams();
  for (const f of FIELDS) {
    const v = params[f.key];
    if (v === f.value) continue;
    q.set(f.key, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  }
  const qs = q.toString();
  return location.origin + location.pathname + (qs ? '?' + qs : '') + location.hash;
}

let urlTimer = 0;
function updateURL() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    try { history.replaceState(null, '', shareURL()); } catch { /* e.g. file:// in some browsers */ }
  }, 250);
}

const save = () => {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(params)); } catch { /* ignore */ }
  updateURL();
};

// ---------- controls ----------

const $ = (s) => document.querySelector(s);
const controls = $('#controls');
const inputs = {};

for (const [title, fields] of GROUPS) {
  const det = document.createElement('details');
  det.open = title === 'Text' || title === 'Stars';
  det.innerHTML = `<summary>${title}</summary>`;
  const body = document.createElement('div');
  body.className = 'fields';
  for (const f of fields) {
    const row = document.createElement('label');
    row.className = 'field field-' + (f.type || 'number');
    const name = document.createElement('span');
    name.className = 'field-label';
    name.textContent = f.label;
    row.append(name);
    let el;
    if (f.type === 'select') {
      el = document.createElement('select');
      for (const [v, t] of f.options) el.add(new Option(t, v));
      el.value = params[f.key];
      el.addEventListener('change', () => set(f.key, el.value));
      row.append(el);
    } else if (f.type === 'text') {
      el = document.createElement('textarea');
      el.className = 'names';
      el.rows = 3; el.spellcheck = false;
      el.placeholder = 'One name per line';
      el.value = params[f.key];
      const fit = () => { el.rows = Math.min(10, Math.max(3, el.value.split('\n').length + 1)); };
      fit();
      el.addEventListener('input', () => { fit(); set(f.key, cleanNames(el.value)); });
      row.append(el);
      const hint = document.createElement('span');
      hint.className = 'field-hint';
      hint.textContent = 'One keychain per line, all exported on one plate.';
      row.append(hint);
    } else if (f.type === 'checkbox' || f.type === 'color') {
      el = document.createElement('input');
      el.type = f.type;
      if (f.type === 'checkbox') el.checked = params[f.key]; else el.value = params[f.key];
      el.addEventListener('input', () => set(f.key, f.type === 'checkbox' ? el.checked : el.value));
      row.append(el);
    } else {
      const wrap = document.createElement('span');
      wrap.className = 'range-wrap';
      const range = document.createElement('input');
      range.type = 'range';
      const num = document.createElement('input');
      num.type = 'number';
      for (const e of [range, num]) { e.min = f.min; e.max = f.max; e.step = f.step; e.value = params[f.key]; }
      num.min = ''; num.max = ''; // typed values may exceed slider range
      range.addEventListener('input', () => { num.value = range.value; set(f.key, +range.value); });
      num.addEventListener('input', () => {
        if (num.value === '' || isNaN(+num.value)) return;
        range.value = num.value; set(f.key, +num.value);
      });
      wrap.append(range, num);
      if (f.unit) {
        const u = document.createElement('span');
        u.className = 'unit'; u.textContent = f.unit;
        wrap.append(u);
      }
      row.append(wrap);
      el = { range, num };
    }
    inputs[f.key] = el;
    body.append(row);
  }
  det.append(body);
  controls.append(det);
}

function set(key, value) {
  params[key] = value;
  save();
  if (key.startsWith('color_')) applyColors(); else scheduleBuild();
}

$('#copy-link').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const url = shareURL();
  try {
    await navigator.clipboard.writeText(url);
    btn.textContent = 'Link copied';
  } catch {
    window.prompt('Copy this link:', url);
  }
  setTimeout(() => { btn.textContent = 'Copy share link'; }, 1500);
});

$('#reset').addEventListener('click', () => {
  for (const f of FIELDS) {
    params[f.key] = f.value;
    const el = inputs[f.key];
    if (el.range) { el.range.value = el.num.value = f.value; }
    else if (el.type === 'checkbox') el.checked = f.value;
    else el.value = f.value;
  }
  save(); applyColors(); scheduleBuild();
});

// ---------- font ----------

let font = null;
const fontStatus = $('#font-status');

function loadFont(buffer, label) {
  try {
    const ab = buffer instanceof ArrayBuffer ? buffer
      : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    font = opentype.parse(ab);
    fontStatus.textContent = label || font.names.fullName?.en || 'Custom font';
    scheduleBuild();
  } catch (e) {
    fontStatus.textContent = 'Could not read font: ' + e.message;
  }
}

$('#font-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (file) loadFont(await file.arrayBuffer(), file.name.replace(/\.[^.]+$/, ''));
});
$('#font-default').addEventListener('click', () => loadFont(defaultFontData, 'Pricedown Black'));

// ---------- 3D view ----------

const view = $('#view');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
view.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
camera.up.set(0, 0, 1);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(-60, -80, 140);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 0.5);
fill.position.set(80, 60, 40);
scene.add(fill);

const materials = Object.fromEntries(PARTS.map((p) => [p, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 })]));
function applyColors() {
  for (const p of PARTS) materials[p].color.set(params['color_' + p]);
}
applyColors();

const group = new THREE.Group();
scene.add(group);
let partGeoms = {};   // merged per colour across all keychains (preview, STL)
let items = [];       // [{ name, parts }] per keychain, positioned on the plate (3MF)
let framedKey = '';

function resize() {
  const { clientWidth: w, clientHeight: h } = view;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);

function frame() {
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const r = Math.max(size.x, size.y) * 0.5;
  const dist = r / Math.tan((camera.fov * Math.PI) / 360) * 1.25 / Math.min(1, camera.aspect);
  orbit.target.copy(c);
  camera.position.set(c.x, c.y - dist * 0.55, c.z + dist * 0.85);
  orbit.update();
}
$('#frame').addEventListener('click', frame);

(function loop() {
  requestAnimationFrame(loop);
  orbit.update();
  renderer.render(scene, camera);
})();

// ---------- build ----------

const info = $('#info');
let timer = 0;
function scheduleBuild() {
  clearTimeout(timer);
  timer = setTimeout(build, 60);
}

function build() {
  if (!font) return;
  const t0 = performance.now();
  try {
    const names = nameList();
    const built = names.map((name) => {
      const { layers, info: meta } = buildKeychain(font, { ...params, name });
      const parts = buildPartGeometries(layers);
      const box = new THREE.Box3();
      for (const g of Object.values(parts)) if (g) { g.computeBoundingBox(); box.union(g.boundingBox); }
      return { name, parts, box, meta };
    });
    const plate = layoutPlate(built);
    for (const it of items) for (const g of Object.values(it.parts)) g && g.dispose();
    for (const g of Object.values(partGeoms)) g && g.dispose();
    group.clear();
    items = built.map(({ name, parts }) => ({ name, parts }));
    partGeoms = {};
    for (const p of PARTS) {
      const gs = items.map((it) => it.parts[p]).filter(Boolean);
      partGeoms[p] = gs.length ? (gs.length === 1 ? gs[0].clone() : mergeGeometries(gs, false)) : null;
      if (partGeoms[p]) group.add(new THREE.Mesh(partGeoms[p], materials[p]));
    }
    const ms = Math.round(performance.now() - t0);
    if (built.length === 1) {
      const meta = built[0].meta;
      info.textContent = `${meta.width.toFixed(1)} × ${meta.height.toFixed(1)} × ${meta.thickness.toFixed(1)} mm`
        + (meta.scaled ? ` · name ${Math.round(meta.textScale * 100)}%, stars ${Math.round(meta.starScale * 100)}%` : '')
        + ` · ${ms} ms`;
    } else {
      info.textContent = `${built.length} keychains · plate ${plate.w.toFixed(0)} × ${plate.h.toFixed(0)} mm`
        + (plate.w > PLATE || plate.h > PLATE ? ` (over ${PLATE} mm!)` : '') + ` · ${ms} ms`;
    }
    const key = String(built.length);
    if (framedKey !== key) { frame(); framedKey = key; }
  } catch (e) {
    console.error(e);
    info.textContent = 'Error: ' + e.message;
  }
}

// Shelf-pack keychains into rows no wider than PLATE, each row centred,
// whole layout centred on the origin. Moves the geometries in place.
const PLATE = 250, PLATE_GAP = 4;
function layoutPlate(built) {
  const rows = [];
  let row = null;
  for (const b of built) {
    const w = b.box.max.x - b.box.min.x;
    if (!row || (row.items.length && row.w + PLATE_GAP + w > PLATE)) rows.push(row = { items: [], w: 0, h: 0 });
    row.w += (row.items.length ? PLATE_GAP : 0) + w;
    row.h = Math.max(row.h, b.box.max.y - b.box.min.y);
    row.items.push(b);
  }
  const totalH = rows.reduce((s, r) => s + r.h, 0) + PLATE_GAP * (rows.length - 1);
  const maxW = Math.max(...rows.map((r) => r.w));
  let y = totalH / 2;
  for (const r of rows) {
    let x = -r.w / 2;
    for (const b of r.items) {
      const w = b.box.max.x - b.box.min.x, h = b.box.max.y - b.box.min.y;
      const dx = x - b.box.min.x, dy = y - (r.h - h) / 2 - b.box.max.y;
      for (const g of Object.values(b.parts)) if (g) g.translate(dx, dy, 0);
      x += w + PLATE_GAP;
    }
    y -= r.h + PLATE_GAP;
  }
  return { w: maxW, h: totalH };
}

// ---------- export ----------

function download(data, filename, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const baseName = () => {
  const n = nameList();
  const s = n.length > 1 ? `${n[0]}_and_${n.length - 1}_more` : n[0];
  return 'keychain_' + (s.trim().replace(/[^\w-]+/g, '_') || 'blank');
};

$('#export-3mf').addEventListener('click', () => {
  const colors = Object.fromEntries(PARTS.map((p) => [p, params['color_' + p]]));
  download(to3MF(items, colors), baseName() + '.3mf', 'model/3mf');
});
for (const p of PARTS) {
  $('#export-' + p).addEventListener('click', () => {
    if (partGeoms[p]) download(toSTL(partGeoms[p]), `${baseName()}_${p}.stl`, 'model/stl');
  });
}

loadFont(defaultFontData, 'Pricedown Black');
updateURL(); // reflect restored settings in the address bar
