import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/*
 * Procedural, low-poly geometry for the iftar table world. Objects only:
 * table, plates, cups, dates, cushions, lanterns, arches, a distant skyline.
 * No figures of any kind.
 */

export const TOP = 0.36; // table top height (m)
export const SPACING = 0.8; // place-setting pair spacing along the table (m)
export const TABLE_DEPTH = 0.92;
/** Lantern position in a place setting's local frame (outward = +z). */
export const LANTERN_LOCAL = new THREE.Vector3(0.2, TOP, 0.07);
export const FLAME_Y = 0.055; // flame centre above the lantern base

/* ---------- small helpers ---------- */

function paint(geo: THREE.BufferGeometry, hex: string | number, jitter = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = jitter ? 1 + (Math.sin(i * 12.9898) * 43758.5453 % 1) * jitter : 1;
    arr[i * 3] = c.r * j;
    arr[i * 3 + 1] = c.g * j;
    arr[i * 3 + 2] = c.b * j;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function plain(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  return g;
}

function at(geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
  m.setPosition(x, y, z);
  geo.applyMatrix4(m);
  return geo;
}

function lathe(profile: [number, number][], segments = 20) {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map((p) => {
    if (p.attributes.uv) p.deleteAttribute('uv');
    return p;
  }), false);
  if (!merged) throw new Error('merge failed');
  merged.computeBoundingSphere();
  return merged;
}

/* ---------- place setting (one instanced mesh, vertex coloured) ---------- */

export function placeSettingGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // plate
  parts.push(
    at(
      paint(lathe([[0, 0], [0.085, 0], [0.09, 0.004], [0.112, 0.013], [0.116, 0.016], [0.108, 0.014], [0.088, 0.008], [0, 0.008]], 28), '#e8dcc6'),
      0, TOP, 0.25,
    ),
  );
  // dates on the plate
  const dates: [number, number, number][] = [[-0.02, 0.012, 0.6], [0.025, -0.008, 2.1], [0.004, 0.03, 4.0]];
  for (const [dx, dz, r] of dates) {
    const d = new THREE.SphereGeometry(0.012, 9, 6);
    d.scale(1.75, 0.8, 0.95);
    parts.push(at(paint(d, '#40190b', 0.12), dx, TOP + 0.017, 0.25 + dz, r));
  }
  // small bowl of soup (lentil) beside the plate
  parts.push(at(paint(lathe([[0, 0], [0.03, 0], [0.046, 0.028], [0.05, 0.034], [0.046, 0.034], [0.04, 0.026], [0, 0.026]], 20), '#d9c6a6'), -0.16, TOP, 0.17));
  parts.push(at(paint(new THREE.CircleGeometry(0.041, 18).rotateX(-Math.PI / 2), '#b5641f'), -0.16, TOP + 0.027, 0.17));
  // tea glass (warm amber tea)
  parts.push(
    at(paint(lathe([[0, 0], [0.017, 0], [0.019, 0.004], [0.015, 0.026], [0.02, 0.058], [0.0, 0.058]], 14), '#6e2a0c'), 0.13, TOP, 0.19),
  );
  // folded napkin
  parts.push(at(paint(new THREE.BoxGeometry(0.075, 0.008, 0.13), '#d3c7ae'), 0.2, TOP + 0.004, 0.32, 0.12));
  // floor cushion: a puffed box
  const cushion = new THREE.BoxGeometry(0.56, 0.13, 0.42, 8, 2, 8);
  const p = cushion.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / 0.28;
    const z = p.getZ(i) / 0.21;
    const y = p.getY(i);
    const puff = 1 - 0.55 * Math.pow(Math.max(Math.abs(x), Math.abs(z)), 4);
    p.setY(i, y * puff);
  }
  cushion.computeVertexNormals();
  parts.push(at(paint(cushion, '#7c2a20', 0.05), 0, 0.075, 0.8));
  // cushion top band (kilim stripe)
  const band = new THREE.BoxGeometry(0.5, 0.004, 0.06);
  parts.push(at(paint(band, '#c99a4a'), 0, 0.142, 0.8));
  return merge(parts);
}

/* ---------- table segment (one per pair of seats) ---------- */

export function tableSegmentGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const half = TABLE_DEPTH / 2;
  // top slab, a hair longer than the spacing so joints don't show gaps
  parts.push(plain(at(new THREE.BoxGeometry(SPACING + 0.002, 0.045, TABLE_DEPTH, 6, 1, 3), 0, TOP - 0.0225, 0)));
  // aprons
  parts.push(plain(at(new THREE.BoxGeometry(SPACING, 0.05, 0.02), 0, TOP - 0.07, half - 0.05)));
  parts.push(plain(at(new THREE.BoxGeometry(SPACING, 0.05, 0.02), 0, TOP - 0.07, -half + 0.05)));
  // legs at the start of each segment (turned, slightly tapered)
  for (const z of [half - 0.07, -half + 0.07]) {
    parts.push(plain(at(new THREE.CylinderGeometry(0.026, 0.02, TOP - 0.045, 8), -SPACING / 2 + 0.06, (TOP - 0.045) / 2, z)));
  }
  return merge(parts);
}

/* ---------- brass lantern ---------- */

export function lanternBrassGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(plain(at(new THREE.CylinderGeometry(0.044, 0.05, 0.014, 12), 0, 0.007, 0)));
  parts.push(plain(at(new THREE.CylinderGeometry(0.03, 0.044, 0.008, 12), 0, 0.017, 0)));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    parts.push(plain(at(new THREE.BoxGeometry(0.006, 0.09, 0.006), Math.cos(a) * 0.039, 0.064, Math.sin(a) * 0.039, -a)));
  }
  parts.push(plain(at(new THREE.CylinderGeometry(0.043, 0.042, 0.01, 6), 0, 0.112, 0, Math.PI / 6)));
  parts.push(plain(at(new THREE.ConeGeometry(0.05, 0.055, 6), 0, 0.144, 0, Math.PI / 6)));
  parts.push(plain(at(new THREE.SphereGeometry(0.008, 8, 6), 0, 0.176, 0)));
  parts.push(plain(at(new THREE.ConeGeometry(0.004, 0.016, 6), 0, 0.19, 0)));
  parts.push(plain(at(new THREE.TorusGeometry(0.01, 0.0018, 5, 12), 0, 0.2, 0)));
  return merge(parts);
}

/** The perforated glass/brass shell that glows. Keeps uv (u around, v up). */
export function lanternShellGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.035, 0.04, 0.09, 6, 1, true);
  g.rotateY(Math.PI / 6);
  g.translate(0, 0.064, 0);
  return g;
}

/* ---------- architecture: one arcade bay, one parapet run ---------- */

export function arcadeBayGeometry(): THREE.BufferGeometry {
  const W = 2.6;
  const pier = 0.46;
  const spring = 2.05;
  const r = (W - pier) / 2;
  const top = 3.45;
  const parts: THREE.BufferGeometry[] = [];
  // spandrel with a horseshoe-ish arch cut out
  const s = new THREE.Shape();
  s.moveTo(-W / 2, spring - 0.12);
  s.lineTo(-r, spring - 0.12);
  s.lineTo(-r, spring);
  s.absarc(0, spring, r, Math.PI, 0, true);
  s.lineTo(r, spring - 0.12);
  s.lineTo(W / 2, spring - 0.12);
  s.lineTo(W / 2, top);
  s.lineTo(-W / 2, top);
  s.closePath();
  const spandrel = new THREE.ExtrudeGeometry(s, { depth: 0.44, bevelEnabled: false, curveSegments: 18 });
  spandrel.translate(0, 0, -0.22);
  parts.push(paint(spandrel, '#d9c19b', 0.03));
  // pier + capital + base
  parts.push(paint(at(new THREE.BoxGeometry(pier, spring - 0.12, 0.5), -W / 2 + pier / 2 - 0.0, (spring - 0.12) / 2, 0), '#d4bb93', 0.03));
  parts.push(paint(at(new THREE.BoxGeometry(pier + 0.12, 0.1, 0.6), -W / 2 + pier / 2, spring - 0.12, 0), '#cdb38a'));
  parts.push(paint(at(new THREE.BoxGeometry(pier + 0.1, 0.16, 0.58), -W / 2 + pier / 2, 0.08, 0), '#c4a881'));
  // cornice
  parts.push(paint(at(new THREE.BoxGeometry(W + 0.01, 0.16, 0.66), 0, top + 0.08, 0), '#cbb089'));
  parts.push(paint(at(new THREE.BoxGeometry(W + 0.01, 0.06, 0.74), 0, top + 0.19, 0), '#9e7f5c'));
  for (const p of parts) if (p.attributes.uv) p.deleteAttribute('uv');
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
}
export const ARCADE_BAY = 2.6;

export function parapetGeometry(): THREE.BufferGeometry {
  const parts = [
    paint(at(new THREE.BoxGeometry(4.0, 0.92, 0.3), 0, 0.46, 0), '#cfb690', 0.04),
    paint(at(new THREE.BoxGeometry(4.0, 0.07, 0.4), 0, 0.955, 0), '#ab8d66'),
  ];
  const merged = mergeGeometries(parts.map((p) => {
    if (p.attributes.uv) p.deleteAttribute('uv');
    return p;
  }), false)!;
  return merged;
}
export const PARAPET_RUN = 4.0;

/* ---------- distant skyline + one minaret (silhouette, vertex colour = depth haze) ---------- */

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export { mulberry32 };

/** Skyline in a ring ahead of +x. `haze` attribute: 0 near, 1 far. */
export function skylineGeometry(): THREE.BufferGeometry {
  const rnd = mulberry32(7);
  const parts: THREE.BufferGeometry[] = [];
  const pushBox = (x: number, z: number, w: number, d: number, h: number, ry: number, haze: number) => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.translate(0, h / 2, 0);
    const g = at(plain(b), x, -0.5, z, ry);
    const n = g.attributes.position.count;
    const hz = new Float32Array(n).fill(haze);
    // slight vertical gradient (darker at the foot)
    const pos = g.attributes.position;
    for (let i = 0; i < n; i++) hz[i] = haze + (pos.getY(i) < 1 ? -0.08 : 0);
    g.setAttribute('haze', new THREE.BufferAttribute(hz, 1));
    parts.push(g);
  };
  // ring of flat-roofed blocks, ahead and to the sides
  for (let i = 0; i < 110; i++) {
    const ang = (rnd() - 0.5) * Math.PI * 1.35; // spread around +x
    const dist = 170 + rnd() * 150;
    const x = Math.cos(ang) * dist;
    const z = Math.sin(ang) * dist;
    const h = 4 + Math.pow(rnd(), 2) * 14;
    pushBox(x, z, 10 + rnd() * 22, 10 + rnd() * 18, h, rnd() * Math.PI, Math.min(1, (dist - 170) / 150));
    // occasional small dome
    if (rnd() < 0.12) {
      const dome = plain(new THREE.SphereGeometry(2 + rnd() * 2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2));
      at(dome, x, h - 0.5, z);
      const n = dome.attributes.position.count;
      dome.setAttribute('haze', new THREE.BufferAttribute(new Float32Array(n).fill(Math.min(1, (dist - 170) / 150)), 1));
      parts.push(dome);
    }
  }
  // the minaret: square shaft, gallery, lantern storey, small dome, finial, crescent
  const mx = 215;
  const mz = 38;
  const mh = 0; // haze
  const minaretParts: THREE.BufferGeometry[] = [
    at(plain(new THREE.BoxGeometry(4.2, 30, 4.2)), mx, 14.5, mz),
    at(plain(new THREE.BoxGeometry(5.0, 0.8, 5.0)), mx, 29.8, mz),
    at(plain(new THREE.BoxGeometry(2.6, 4.6, 2.6)), mx, 32.4, mz),
    at(plain(new THREE.BoxGeometry(3.0, 0.5, 3.0)), mx, 34.9, mz),
    at(plain(new THREE.SphereGeometry(1.25, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)), mx, 35.1, mz),
    at(plain(new THREE.CylinderGeometry(0.09, 0.09, 2.6, 6)), mx, 37.4, mz),
    at(plain(new THREE.SphereGeometry(0.3, 8, 6)), mx, 37.0, mz),
    at(plain(new THREE.TorusGeometry(0.55, 0.1, 6, 18, Math.PI * 1.3)), mx, 39.05, mz, Math.PI / 2, 0, -Math.PI * 0.15 + Math.PI),
  ];
  for (const g of minaretParts) {
    const n = g.attributes.position.count;
    g.setAttribute('haze', new THREE.BufferAttribute(new Float32Array(n).fill(mh), 1));
    parts.push(g);
  }
  // nearer, lower roofline behind the arcade (left of frame)
  for (let i = 0; i < 26; i++) {
    const x = -10 + i * 9 + rnd() * 4;
    pushBox(x, -34 - rnd() * 12, 7 + rnd() * 6, 6, 3 + rnd() * 5, 0, 0);
  }
  const merged = mergeGeometries(parts, false)!;
  merged.computeBoundingSphere();
  return merged;
}

/* ---------- sky helpers ---------- */

export function starGeometry(count = 700): THREE.BufferGeometry {
  const rnd = mulberry32(11);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = rnd() * Math.PI * 2;
    const y = 0.06 + Math.pow(rnd(), 0.8) * 0.94;
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(u) * r * 280, y * 280, Math.sin(u) * r * 280], i * 3);
    seed[i] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  return g;
}
