// 2D geometry for the keychain, mirroring pricedown_keychain.scad.
// All shapes are Clipper "paths": arrays of integer points {X, Y},
// in units of 1/SCALE mm. Fill rule is non-zero everywhere.

import ClipperLib from 'clipper-lib';

export const SCALE = 1000;          // clipper units per mm
const ARC_TOL = 0.01 * SCALE;       // max deviation of round offsets, 0.01 mm
const CIRCLE_SEGS = 64;
const CURVE_SEGS = 8;               // per bezier segment in glyph outlines
const EPS = 0.01;                   // mm, same role as eps in the .scad

const { Clipper, ClipperOffset, PolyType, ClipType, PolyFillType,
        JoinType, EndType, PolyTree } = ClipperLib;
const NZ = PolyFillType.pftNonZero;

// ---------- basic helpers ----------

const toInt = (pts) => pts.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));

function boolOp(type, subj, clip = []) {
  const c = new Clipper();
  if (subj.length) c.AddPaths(subj, PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, PolyType.ptClip, true);
  const out = [];
  c.Execute(type, out, NZ, NZ);
  return out;
}

export const union = (...sets) => boolOp(ClipType.ctUnion, sets.flat());
export const diff = (a, b) => boolOp(ClipType.ctDifference, a, b);

// offset(r = r) for round joins, offset(delta = r) for miter joins
export function offset(paths, r, round = true) {
  if (!paths.length || r === 0) return paths;
  const co = new ClipperOffset(round ? 2 : 10, ARC_TOL);
  co.AddPaths(paths, round ? JoinType.jtRound : JoinType.jtMiter, EndType.etClosedPolygon);
  const out = [];
  co.Execute(out, r * SCALE);
  return union(out);
}

export function circle(cx, cy, d, n = CIRCLE_SEGS) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + (d / 2) * Math.cos(a), cy + (d / 2) * Math.sin(a)]);
  }
  return pts;
}

function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function bounds(paths) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const path of paths) for (const p of path) {
    if (p.X < minX) minX = p.X; if (p.X > maxX) maxX = p.X;
    if (p.Y < minY) minY = p.Y; if (p.Y > maxY) maxY = p.Y;
  }
  return { minX, minY, maxX, maxY };
}

// ---------- text ----------

// Flatten an opentype.js path into float polygons (y up).
function flattenPath(path) {
  const polys = [];
  let cur = null, x = 0, y = 0;
  for (const c of path.commands) {
    switch (c.type) {
      case 'M':
        if (cur && cur.length > 2) polys.push(cur);
        cur = [[c.x, -c.y]]; x = c.x; y = c.y; break;
      case 'L':
        cur.push([c.x, -c.y]); x = c.x; y = c.y; break;
      case 'Q':
        for (let i = 1; i <= CURVE_SEGS; i++) {
          const t = i / CURVE_SEGS, u = 1 - t;
          cur.push([u * u * x + 2 * u * t * c.x1 + t * t * c.x,
                    -(u * u * y + 2 * u * t * c.y1 + t * t * c.y)]);
        }
        x = c.x; y = c.y; break;
      case 'C':
        for (let i = 1; i <= CURVE_SEGS; i++) {
          const t = i / CURVE_SEGS, u = 1 - t;
          cur.push([u * u * u * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
                    -(u * u * u * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y)]);
        }
        x = c.x; y = c.y; break;
      case 'Z':
        if (cur && cur.length > 2) polys.push(cur);
        cur = null; break;
    }
  }
  if (cur && cur.length > 2) polys.push(cur);
  return polys;
}

// Cap height of the font in font units (fallback: ink height of "H").
function capHeight(font) {
  const os2 = font.tables.os2;
  if (os2 && os2.sCapHeight > 0) return os2.sCapHeight;
  const bb = font.charToGlyph('H').getBoundingBox();
  return bb.y2 - bb.y1 || font.unitsPerEm * 0.7;
}

// Horizontal ink profile of polygons: for each band of height bandH starting
// at y0, the min (left) and max (right) x of any edge inside that band.
function inkProfile(polys, y0, bandH, bands) {
  const L = new Array(bands).fill(Infinity), R = new Array(bands).fill(-Infinity);
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
      const lo = Math.min(ay, by), hi = Math.max(ay, by);
      const b0 = Math.max(0, Math.floor((lo - y0) / bandH));
      const b1 = Math.min(bands - 1, Math.floor((hi - y0) / bandH));
      for (let b = b0; b <= b1; b++) {
        // clip edge to band [ya, yb] and take x at the clipped ends
        const ya = Math.max(lo, y0 + b * bandH), yb = Math.min(hi, y0 + (b + 1) * bandH);
        for (const yy of [ya, yb]) {
          const x = by === ay ? (yy === ay ? Math.min(ax, bx) : ax) : ax + ((yy - ay) / (by - ay)) * (bx - ax);
          const x2 = by === ay ? Math.max(ax, bx) : x;
          if (x < L[b]) L[b] = x;
          if (x2 > R[b]) R[b] = x2;
        }
      }
    }
  }
  return { L, R };
}

// Name laid out left-aligned on baseline y = 0. text_size = cap height in mm.
// Letters advance by (advance * spacing + kerning); then any letter whose ink
// comes closer than minGap mm to the letters before it is pushed right.
function textPaths(font, str, size, spacing, minGap) {
  if (!str) return [];
  const fontSize = (size / capHeight(font)) * font.unitsPerEm; // mm per em
  const unit = fontSize / font.unitsPerEm;
  const glyphs = font.stringToGlyphs(str);

  const y0 = Math.min(font.descender, -0.3 * font.unitsPerEm) * unit;
  const y1 = Math.max(font.ascender, font.unitsPerEm) * unit;
  const bandH = Math.max(0.05, Math.min(0.25, minGap / 2 || 0.25));
  const bands = Math.ceil((y1 - y0) / bandH);
  const reach = minGap > 0 ? Math.ceil(minGap / bandH) : 0; // vertical neighbourhood
  const accR = new Array(bands).fill(-Infinity);

  const polys = [];
  let pen = 0;
  glyphs.forEach((g, i) => {
    const gp = flattenPath(g.getPath(0, 0, fontSize));
    let x = pen;
    if (gp.length && minGap > 0) {
      const { L, R } = inkProfile(gp, y0, bandH, bands);
      for (let b = 0; b < bands; b++) {
        if (L[b] === Infinity) continue;
        for (let n = Math.max(0, b - reach); n <= Math.min(bands - 1, b + reach); n++) {
          if (accR[n] === -Infinity) continue;
          const dy = Math.max(0, Math.abs(n - b) - 1) * bandH;
          const need = Math.sqrt(Math.max(0, minGap * minGap - dy * dy));
          x = Math.max(x, accR[n] + need - L[b]);
        }
      }
      for (let b = 0; b < bands; b++) if (R[b] > -Infinity) accR[b] = Math.max(accR[b], x + R[b]);
    }
    for (const poly of gp) polys.push(poly.map(([px, py]) => [px + x, py]));
    pen = x + (g.advanceWidth || 0) * unit * spacing;
    if (i < glyphs.length - 1) pen += font.getKerningValue(g, glyphs[i + 1]) * unit;
  });
  return union(polys.map(toInt));
}

// ---------- stars ----------

// Star row: `count` stars of diameter `size`, first centre at (x0, cy).
function starPaths(p, x0, cy, size, pitch, round) {
  const out = [];
  const ro = size / 2, ri = ro * 0.5;
  const rot = (p.star_tilt * Math.PI) / 180;
  for (let s = 0; s < p.star_count; s++) {
    const cx = x0 + s * pitch;
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? ro : ri;
      const a = Math.PI / 2 + (i * Math.PI) / 5 + rot;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    out.push(...offset(offset([toInt(pts)], -round, false), round, true));
  }
  return union(out);
}

// Scale factors for name (st) and star row (ss) so their widths match.
//   balance: split the correction between both, each within +-limit, so
//            neither the letters nor the stars change size by much
//   grow:    scale the name up (only) to the row width
//   always:  scale the name to exactly the row width
//   off:     no scaling
// Whatever mismatch is left is handled by centring the narrower one.
function fitScales(mode, textW, rowW, limit) {
  if (!(textW > 0 && rowW > 0)) return { st: 1, ss: 1 };
  const r = textW / rowW;
  if (mode === 'always') return { st: 1 / r, ss: 1 };
  if (mode === 'grow') return { st: r < 1 ? 1 / r : 1, ss: 1 };
  if (mode !== 'balance') return { st: 1, ss: 1 };
  const lo = 1 - limit, hi = 1 + limit;
  const clamp = (v) => Math.min(hi, Math.max(lo, v));
  // meet in the middle (geometric mean), then let the other side take the rest
  let ss = clamp(Math.sqrt(r));
  let st = clamp((ss * rowW) / textW);
  ss = clamp((st * textW) / rowW);
  return { st, ss };
}

// ---------- full design ----------

// Returns { layers: [{part, z0, h, paths}], info }
export function buildKeychain(font, p) {
  const natRowW = p.star_count > 0 ? (p.star_count - 1) * p.star_pitch + p.star_size : 0;

  let name = font ? textPaths(font, p.name, p.text_size, p.text_spacing, p.min_gap) : [];
  const nb = name.length ? bounds(name) : null;
  const natTextW = nb ? (nb.maxX - nb.minX) / SCALE : 0;

  const { st, ss } = fitScales(p.fit_text, natTextW, natRowW, (p.fit_limit ?? 25) / 100);
  const textW = natTextW * st, rowW = natRowW * ss;
  const width = Math.max(textW, rowW);
  const textScale = st;

  // name: ink left edge to 0, scale, centre over the row if narrower
  if (nb) {
    const dx = ((width - textW) / 2) * SCALE;
    name = name.map((path) => path.map((q) => ({
      X: Math.round((q.X - nb.minX) * st + dx),
      Y: Math.round(q.Y * st),
    })));
  }

  // stars: centred under the name; top edge stays where star_y puts it
  const size = p.star_size * ss;
  const rowLeft = (width - rowW) / 2 + p.star_offset;
  const cy = p.star_y + p.star_size / 2 - size / 2;
  const stars = p.star_count > 0
    ? starPaths(p, rowLeft + size / 2, cy, size, p.star_pitch * ss, p.star_round * ss)
    : [];
  const scaled = Math.abs(st - 1) > 1e-3 || Math.abs(ss - 1) > 1e-3;
  const design = union(name, stars);

  const gapR = p.outline_mode === 'filled' ? p.close_r : p.contour_close;
  // grow outline by w, then close gaps up to radius c
  const outline = (w, c = gapR) => offset(offset(design, w + c), -c);

  const outlineTotal = p.inline_w + p.white_w + p.outer_w;

  // key ring: U-shaped tab, hole fully outside the outline.
  // Placed against the body's actual left edge at the ring's height, so names
  // whose first letter is not flush left (e.g. "J") still get a joined tab.
  const base = outline(outlineTotal);
  let tab = [], hole = [];
  const ringY = p.ring_y * textScale; // follow the name when it is scaled
  if (p.ring_enable && base.length) {
    const bandH = 0.25;
    const y0 = ringY - p.ring_d / 2;
    const bands = Math.max(1, Math.ceil(p.ring_d / bandH));
    const mm = base.map((path) => path.map((q) => [q.X / SCALE, q.Y / SCALE]));
    const { L } = inkProfile(mm, y0, bandH, bands);
    const rows = L.filter((x) => x < Infinity);
    const b = bounds(base);
    const edgeMin = rows.length ? Math.min(...rows) : b.minX / SCALE; // hole clearance
    const edgeMax = rows.length ? Math.max(...rows) : b.minX / SCALE; // tab reach
    const ringX = edgeMin - p.ring_gap - p.hole_d / 2;
    const xIn = Math.max(edgeMax, edgeMin) + p.ring_merge;
    const hull = convexHull([
      ...circle(ringX, ringY, p.ring_d),
      [xIn, ringY - p.ring_d / 2],
      [xIn, ringY + p.ring_d / 2],
    ]);
    tab = [toInt(hull)];
    hole = [toInt(circle(ringX, ringY, p.hole_d))];
  }

  const zWhite = p.base_h;
  const zInline = zWhite + p.white_h;
  const zTop = zInline + p.inline_h;

  const layers = [
    { part: 'black',  z0: 0,       h: p.base_h,   paths: diff(union(base, tab), hole) },
    { part: 'white',  z0: zWhite,  h: p.white_h,  paths: outline(p.inline_w + p.white_w) },
    { part: 'black',  z0: zInline, h: p.inline_h, paths: outline(p.inline_w, gapR * 0.4) },
    { part: 'white',  z0: zTop,    h: p.top_h,    paths: diff(name, offset(stars, Math.max(p.inline_w, EPS))) },
    { part: 'yellow', z0: zTop,    h: p.top_h,    paths: stars },
  ].filter((l) => l.h > 0 && l.paths.length);

  const all = bounds(layers[0] ? layers[0].paths : design);
  return {
    layers,
    info: {
      width: (all.maxX - all.minX) / SCALE,
      height: (all.maxY - all.minY) / SCALE,
      thickness: zTop + p.top_h,
      textW, rowW, scaled, textScale: st, starScale: ss,
    },
  };
}

// Split paths into polygons with holes: [{outer: [[x,y]...], holes: [[[x,y]...]]}] in mm.
export function toPolygons(paths) {
  const c = new Clipper();
  c.AddPaths(paths, PolyType.ptSubject, true);
  const tree = new PolyTree();
  c.Execute(ClipType.ctUnion, tree, NZ, NZ);
  const mm = (path) => path.map((q) => [q.X / SCALE, q.Y / SCALE]);
  const out = [];
  const walk = (node) => {
    for (const child of node.Childs()) {
      if (child.IsHole()) continue;
      out.push({
        outer: mm(child.Contour()),
        holes: child.Childs().map((h) => mm(h.Contour())),
      });
      for (const h of child.Childs()) walk(h); // islands inside holes
    }
  };
  walk(tree);
  return out;
}
