// Extrude 2D layers into meshes and export STL / 3MF.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { zipSync, strToU8 } from 'fflate';
import { toPolygons } from './geometry.js';

export const PARTS = ['black', 'white', 'yellow'];

function extrudeLayer(layer) {
  const geoms = [];
  for (const poly of toPolygons(layer.paths)) {
    const shape = new THREE.Shape(poly.outer.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of poly.holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    const g = new THREE.ExtrudeGeometry(shape, { depth: layer.h, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, layer.z0);
    geoms.push(g);
  }
  return geoms;
}

// { black: BufferGeometry|null, white: ..., yellow: ... }
export function buildPartGeometries(layers) {
  const out = {};
  for (const part of PARTS) {
    const geoms = layers.filter((l) => l.part === part).flatMap(extrudeLayer);
    out[part] = geoms.length ? mergeGeometries(geoms, false) : null;
    geoms.forEach((g) => g.dispose());
  }
  return out;
}

// ---------- STL ----------

export function toSTL(geom) {
  const pos = (geom.index ? geom.toNonIndexed() : geom).getAttribute('position').array;
  const tris = pos.length / 9;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  const header = 'Pricedown keychain';
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, tris, true);
  let o = 84;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let t = 0; t < tris; t++) {
    const k = t * 9;
    a.fromArray(pos, k); b.fromArray(pos, k + 3); c.fromArray(pos, k + 6);
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
    for (const v of [n, a, b, c]) {
      dv.setFloat32(o, v.x, true); dv.setFloat32(o + 4, v.y, true); dv.setFloat32(o + 8, v.z, true);
      o += 12;
    }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

// ---------- 3MF (one object with one part per colour) ----------

function meshXML(geom) {
  const pos = (geom.index ? geom.toNonIndexed() : geom).getAttribute('position').array;
  const index = new Map();
  const verts = [];
  const tris = [];
  const id = (k) => {
    const x = pos[k].toFixed(4), y = pos[k + 1].toFixed(4), z = pos[k + 2].toFixed(4);
    const key = x + ',' + y + ',' + z;
    let i = index.get(key);
    if (i === undefined) {
      i = verts.length;
      index.set(key, i);
      verts.push(`<vertex x="${x}" y="${y}" z="${z}"/>`);
    }
    return i;
  };
  for (let k = 0; k < pos.length; k += 9) {
    const v1 = id(k), v2 = id(k + 3), v3 = id(k + 6);
    if (v1 !== v2 && v2 !== v3 && v1 !== v3) tris.push(`<triangle v1="${v1}" v2="${v2}" v3="${v3}"/>`);
  }
  return `<mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh>`;
}

const hex = (c) => c.replace('#', '').toUpperCase().padEnd(6, '0') + 'FF';

// items: [{ name, parts: {black, white, yellow} }], already positioned.
// Each keychain becomes its own multi-part object so slicers keep them separate.
export function to3MF(items, colors) {
  const present = PARTS.filter((p) => items.some((it) => it.parts[p]));
  const mats = present.map((p) => `<base name="${p}" displaycolor="#${hex(colors[p])}"/>`).join('');
  let id = 2;
  const objects = [], builds = [];
  for (const it of items) {
    const comps = [];
    for (const p of present) {
      if (!it.parts[p]) continue;
      objects.push(`<object id="${id}" type="model" name="${p}" pid="1" pindex="${present.indexOf(p)}">${meshXML(it.parts[p])}</object>`);
      comps.push(`<component objectid="${id++}"/>`);
    }
    const safe = (it.name || 'keychain').replace(/[<>&"']/g, '');
    objects.push(`<object id="${id}" type="model" name="${safe}"><components>${comps.join('')}</components></object>`);
    builds.push(`<item objectid="${id++}"/>`);
  }
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<resources><basematerials id="1">${mats}</basematerials>${objects.join('\n')}
</resources><build>${builds.join('')}</build></model>`;
  return zipSync({
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`),
    '3D/3dmodel.model': strToU8(model),
  });
}
