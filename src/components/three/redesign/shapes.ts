import * as THREE from 'three';
import type { ShapeId, ShapeLook } from '../../../lib/renderSpec';
import { CAP_OFF, dkey, facePoint, memo, MM, orient, bufGeo, toFace, WIN, type ToothDef } from './sculpt';

// Hearts, stars and crosses, made the way real pieces are (MAG-201 step 4). In photos of real work the shape
// is never a thin plate laid on a gold cap. It is one of three things:
// - a window cut through a solid cap, the tooth showing in it, with a raised lip round the cut;
// - a solid shape standing inside an open face, its points touching the frame;
// - the piece itself: a thick open outline standing in front of the tooth, held by a band along the biting edge.
// Outlines are drawn upright round (0, 0), about 2 units tall, and laid on a tooth's face in millimetres.

type Pt = readonly [number, number];

/** How many points round every outline (each a multiple of its corners, so no corner is cut off). */
const N = 240;

const heart: Pt[] = Array.from({ length: N }, (_, k) => {
  // Drawn as four curves: from the notch round the right lobe to the point, and back up the left.
  const half = (t: number): Pt => {
    const b = (p: number[], u: number) => (1 - u) ** 3 * p[0] + 3 * (1 - u) ** 2 * u * p[1] + 3 * (1 - u) * u * u * p[2] + u ** 3 * p[3];
    return t < 0.5 ? [b([0, 0.36, 1.08, 1.08], t * 2), b([0.56, 1.12, 1.06, 0.3], t * 2)] : [b([1.08, 1.08, 0.42, 0], t * 2 - 1), b([0.3, -0.24, -0.6, -1], t * 2 - 1)];
  };
  const t = k / N;
  if (t < 0.5) return half(t * 2);
  const [x, y] = half(2 - t * 2);
  return [-x, y];
});

/** A polygon's edge, evenly walked, with its corners eased by `round` (0 = sharp). */
function walk(corners: Pt[], round: number): Pt[] {
  const per = N / corners.length;
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const z = corners[(i - 1 + corners.length) % corners.length];
    return Array.from({ length: per }, (_, k): Pt => {
      const t = k / per;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      // Near a corner, lean towards the middle of its two neighbours: a cast corner is never a knife edge.
      const near = Math.max(0, 1 - Math.min(t, 1 - t) / 0.16) ** 2 * round;
      const c = t < 0.5 ? a : b;
      const p = t < 0.5 ? z : a;
      const q = t < 0.5 ? b : corners[(i + 2) % corners.length];
      return [x + ((p[0] + q[0]) / 2 - c[0]) * near, y + ((p[1] + q[1]) / 2 - c[1]) * near];
    });
  });
}
const star = walk(
  Array.from({ length: 10 }, (_, k): Pt => {
    const r = k % 2 ? 0.47 : 1.1;
    const a = Math.PI / 2 - (k * Math.PI) / 5;
    return [r * Math.cos(a), r * Math.sin(a)];
  }),
  0.045,
);
/** A plain Latin cross with straight arms: no flared or fleur ends (those belong to a brand). */
const A = 0.23;
const cross = walk([[-A, 1.05], [A, 1.05], [A, 0.5], [0.72, 0.5], [0.72, 0.5 - 2 * A], [A, 0.5 - 2 * A], [A, -1.05], [-A, -1.05], [-A, 0.5 - 2 * A], [-0.72, 0.5 - 2 * A], [-0.72, 0.5], [-A, 0.5]], 0.02);

const OUTLINE: Record<ShapeId, Pt[]> = { heart, star, cross };
/** The point each outline is filled from: every point of its edge can be seen from here. */
const HUB: Record<ShapeId, Pt> = { heart: [0, 0], star: [0, 0], cross: [0, 0.5 - A] };

/** An outline as flat numbers (ax, ay, dx, dy, 1/len²): depth() asks thousands of times per tooth. */
const flat = new WeakMap<Pt[], Float64Array>();
function edges(pts: Pt[]) {
  let e = flat.get(pts);
  if (!e) {
    e = new Float64Array(pts.length * 5);
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const dx = pts[i][0] - pts[j][0];
      const dy = pts[i][1] - pts[j][1];
      e.set([pts[j][0], pts[j][1], dx, dy, 1 / (dx * dx + dy * dy || 1)], i * 5);
    }
    flat.set(pts, e);
  }
  return e;
}

/** How far inside an outline a point is (negative outside). */
function depth(pts: Pt[], x: number, y: number) {
  const e = edges(pts);
  let best = Infinity;
  let inside = false;
  for (let i = 0; i < e.length; i += 5) {
    const px = x - e[i];
    const py = y - e[i + 1];
    const dx = e[i + 2];
    const dy = e[i + 3];
    if (py < dy !== py < 0 && px < (dx * py) / dy) inside = !inside;
    let t = (px * dx + py * dy) * e[i + 4];
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = px - dx * t;
    const ey = py - dy * t;
    const d = ex * ex + ey * ey;
    if (d < best) best = d;
  }
  return (inside ? 1 : -1) * Math.sqrt(best);
}

/** The outline on a tooth, in face millimetres. Upper teeth hang biting end down, so there "up" is the gum end. */
type Placed = { pts: Pt[]; hub: Pt; k: number; at: (x: number, y: number) => Pt };
function place(id: ShapeId, upper: boolean, cx: number, cy: number, k: number): Placed {
  const s = upper ? -1 : 1;
  const at = (x: number, y: number): Pt => [cx + x * k * s, cy + y * k * s];
  return { pts: OUTLINE[id].map(([x, y]) => at(x, y)), hub: at(...HUB[id]), k, at };
}

/** The largest the shape can be, near the middle of the face, with every point at least `inset` in from the cap's edge, no more than `most` mm to a unit. */
function fit(def: ToothDef, rise: number, id: ShapeId, upper: boolean, inset: number, most: number): Placed {
  const onTooth = toFace(def, rise);
  const mid0 = def[2] * 0.48;
  let best = place(id, upper, 0, mid0, 0.5);
  let score = 0;
  for (let cy = def[2] * 0.32; cy <= def[2] * 0.62; cy += 0.2) {
    let lo = 0.4;
    let hi = most;
    for (let n = 0; n < 12; n++) {
      const mid = (lo + hi) / 2;
      const p = place(id, upper, 0, cy, mid);
      if (p.pts.every(([x, y], k) => k % 4 !== 0 || onTooth.inset(x, y) >= inset)) lo = mid;
      else hi = mid;
    }
    // A little size is worth giving up to sit in the middle.
    const worth = lo - 0.25 * Math.abs(cy - mid0);
    if (worth > score) [best, score] = [place(id, upper, 0, cy, lo), worth];
  }
  return best;
}

const cutout = (def: ToothDef, rise: number, id: ShapeId, upper: boolean) =>
  memo(`sc${dkey(def, rise)}${id}${upper}`, () => fit(def, rise, id, upper, 1.15, def[2] * 0.27));

/** The cap's cut-away for a shape, laid out as maskTex (white = metal kept). `band`: only a strip along the biting edge is kept. */
function shapeMask(def: ToothDef, rise: number, key: string, keep: (x: number, y: number) => number) {
  return memo(`sm${dkey(def, rise)}${key}`, () => {
    const W = 144;
    const H = 192;
    const data = new Uint8Array(W * H * 4);
    for (let r = 0; r < H; r++) {
      for (let i = 0; i < W; i++) {
        const v = Math.round(255 * Math.min(1, Math.max(0, 0.5 + keep(((i + 0.5) / W - 0.5) * def[1], ((r + 0.5) / H) * (def[2] + 2) - 1) / 0.16)));
        const k = (r * W + i) * 4;
        data[k] = data[k + 1] = data[k + 2] = v;
        data[k + 3] = 255;
      }
    }
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  });
}

export const cutoutMask = (def: ToothDef, rise: number, id: ShapeId, upper: boolean) => {
  const p = cutout(def, rise, id, upper);
  // Only near the shape is the exact distance worth working out: the rest of the cap is kept.
  const pts = p.pts.filter((_, k) => k % 2 === 0);
  const xs = p.pts.map((q) => q[0]);
  const ys = p.pts.map((q) => q[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs) - 0.2, Math.max(...xs) + 0.2, Math.min(...ys) - 0.2, Math.max(...ys) + 0.2];
  return shapeMask(def, rise, `${id}${upper}`, (x, y) => (x < x0 || x > x1 || y < y0 || y > y1 ? 1 : -depth(pts, x, y)));
};
/** What holds a standalone shape on: a strip of the cap along the biting edge. */
export const bandMask = (def: ToothDef, rise: number) => shapeMask(def, rise, 'band', (_, y) => y - (def[2] - 1.25));

/** The raised, rounded lip round a cut-out. */
export function lipGeo(def: ToothDef, rise: number, id: ShapeId, upper: boolean) {
  return memo(`sl${dkey(def, rise)}${id}${upper}`, () => {
    const { pts } = cutout(def, rise, id, upper);
    const onTooth = toFace(def, rise);
    const P = new THREE.Vector3();
    const Nn = new THREE.Vector3();
    const SEG = 8;
    const R = 0.17;
    const pos: number[] = [];
    const idx: number[] = [];
    pts.forEach(([x, y], k) => {
      const [px, py] = pts[(k - 1 + N) % N];
      const [qx, qy] = pts[(k + 1) % N];
      const len = Math.hypot(qx - px, qy - py) || 1;
      const ox = (qy - py) / len;
      const oy = -(qx - px) / len;
      for (let j = 0; j < SEG; j++) {
        const a = (j / SEG) * Math.PI * 2;
        onTooth.point(x + ox * Math.cos(a) * R, y + oy * Math.cos(a) * R, P, Nn);
        P.addScaledVector(Nn, 0.02 + Math.sin(a) * R).multiplyScalar(MM);
        pos.push(P.x, P.y, P.z);
        const b = ((k + 1) % N) * SEG;
        const j2 = (j + 1) % SEG;
        idx.push(k * SEG + j, b + j, k * SEG + j2, k * SEG + j2, b + j, b + j2);
      }
    });
    return orient(bufGeo(pos, idx), true);
  });
}

/** Rings from the hub out to the edge, closer together near the edge where a pillow curves most. */
const RINGS = 14;

/** A solid shape standing on the tooth's face (`framed`: filling an open face's window; else on the cap): a heart or cross rounded like a pillow, a star with a ridge down each arm. */
export function solidGeo(def: ToothDef, rise: number, id: ShapeId, upper: boolean, framed: boolean) {
  return memo(`ss${dkey(def, rise)}${id}${upper}${framed}`, () => {
    const p = framed ? fit(def, rise, id, upper, WIN - 0.45, 6) : cutout(def, rise, id, upper);
    const thick = framed ? 0.95 : 0.7;
    const base = framed ? -CAP_OFF : 0;
    const soft = (id === 'cross' ? A : 0.5) * p.k;
    const onTooth = toFace(def, rise);
    const P = new THREE.Vector3();
    const Nn = new THREE.Vector3();
    const pos: number[] = [];
    const idx: number[] = [];
    const put = (x: number, y: number, z: number) => {
      onTooth.point(x, y, P, Nn);
      P.addScaledVector(Nn, z).multiplyScalar(MM);
      pos.push(P.x, P.y, P.z);
    };
    /** `s`: how far out from the hub, 0–1. A star rises straight from its edge to its middle, which leaves a ridge down each arm. */
    const top = (x: number, y: number, s: number) => {
      const t = id === 'star' ? 1 - s : Math.min(1, Math.max(0, depth(p.pts, x, y)) / soft);
      return base + 0.3 + (id === 'star' ? thick : thick - 0.3) * (id === 'star' ? t : Math.sqrt(1 - (1 - t) ** 2));
    };
    put(p.hub[0], p.hub[1], top(...p.hub, 0));
    for (let r = 1; r <= RINGS; r++) {
      const s = 1 - (1 - r / RINGS) ** 1.7;
      p.pts.forEach(([x, y]) => {
        const X = p.hub[0] + (x - p.hub[0]) * s;
        const Y = p.hub[1] + (y - p.hub[1]) * s;
        put(X, Y, top(X, Y, s));
      });
    }
    // The side wall, down to the tooth.
    p.pts.forEach(([x, y]) => put(x, y, base - 0.1));
    for (let k = 0; k < N; k++) {
      const n = (k + 1) % N;
      idx.push(0, 1 + k, 1 + n);
      for (let r = 0; r <= RINGS; r++) {
        const a = 1 + r * N;
        if (r < RINGS) idx.push(a + k, a + N + k, a + n, a + n, a + N + k, a + N + n);
      }
    }
    return orient(bufGeo(pos, idx), false);
  });
}

/** How much of the outline a standalone shape's opening takes, and how thick its metal stands (units of the outline). */
const OPEN: Record<ShapeId, number> = { heart: 0.52, star: 0.52, cross: 0 };

/**
 * The standalone piece, in its own space (mm, facing +z): a thick rounded band following the outline, open in
 * the middle; a cross has no room for an opening, so it is solid. Made once per shape.
 */
function pieceGeo(id: ShapeId) {
  return memo(`sp${id}`, () => {
    const pts = OUTLINE[id];
    const hub = HUB[id];
    const inner = OPEN[id];
    const ROW = 14;
    const pos: number[] = [];
    const idx: number[] = [];
    // Across the band: over the front from the outer edge to the inner, and back behind.
    const rows = Array.from({ length: ROW }, (_, r) => {
      const a = (r / ROW) * Math.PI * 2;
      const front = Math.sin(a) > 0;
      return { t: 0.5 - Math.cos(a) / 2, z: front ? Math.sin(a) ** 0.8 * 0.42 : Math.sin(a) * 0.16 };
    });
    pts.forEach(([x, y]) => {
      rows.forEach(({ t, z }) => {
        const s = 1 - (1 - (inner || 0.001)) * t;
        const X = hub[0] + (x - hub[0]) * s;
        const Y = hub[1] + (y - hub[1]) * s;
        const soft = inner ? z : z > 0 ? 0.42 * Math.sqrt(1 - (1 - Math.min(1, Math.max(0, depth(pts, X, Y)) / A)) ** 2) : z;
        pos.push(X, Y, soft);
      });
    });
    for (let k = 0; k < N; k++) {
      const n = (k + 1) % N;
      for (let r = 0; r < ROW; r++) {
        const r2 = (r + 1) % ROW;
        idx.push(k * ROW + r, n * ROW + r, k * ROW + r2, k * ROW + r2, n * ROW + r, n * ROW + r2);
      }
    }
    return orient(bufGeo(pos, idx), true);
  });
}

const UPZ = new THREE.Vector3(0, 0, 1);

/** The parts a shape adds to a dressed tooth (the cap's own cut-away comes from shapeCapMask). */
export function buildShape(def: ToothDef, rise: number, upper: boolean, id: ShapeId, look: ShapeLook, gold: THREE.Material): THREE.Mesh[] {
  if (look === 'cutout') return [new THREE.Mesh(lipGeo(def, rise, id, upper), gold)];
  if (look !== 'piece') return [new THREE.Mesh(solidGeo(def, rise, id, upper, look === 'framed'), gold)];
  const mesh = new THREE.Mesh(pieceGeo(id), gold);
  const P = new THREE.Vector3();
  const Nn = new THREE.Vector3();
  facePoint(def, 0, def[2] * 0.52, P, Nn);
  // Wider than the tooth it stands on, as real ones are, but never taller than it.
  const k = Math.min((def[1] * 1.28) / 2.16, (def[2] * 0.98) / 2.1);
  mesh.position.copy(P).addScaledVector(Nn, 0.12 * k).multiplyScalar(MM);
  mesh.scale.setScalar(k * MM);
  mesh.quaternion.setFromUnitVectors(UPZ, Nn);
  if (upper) mesh.rotateZ(Math.PI);
  return [mesh];
}

/** What a shape cuts out of its cap; null when the cap stays as its finish has it. */
export const shapeCapMask = (def: ToothDef, rise: number, upper: boolean, id: ShapeId, look: ShapeLook) =>
  look === 'cutout' ? cutoutMask(def, rise, id, upper) : look === 'piece' ? bandMask(def, rise) : null;
