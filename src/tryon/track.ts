import { blur, clamp, gapBetween, INNER_LIPS, inside, scratch, solve, type Box, type Level, type Point } from './mouth';

// Follows one person's teeth from frame to frame. The skull says where the teeth
// should be (the upper teeth don't move against it), then the look of the teeth
// themselves takes out what is left over.

type Matrix = number[][];
/** A face in one frame: the mesh in pixels, and how the head is turned. */
export type Face = { L: Point[]; R: Matrix };

/** Points that move with the skull, not with the mouth. */
const SKULL = [1, 2, 4, 5, 6, 19, 94, 97, 98, 129, 168, 195, 197, 326, 327, 358, 33, 133, 362, 263, 8, 9];
const PW = 224;
const PH = 168;

const multiply = (A: Matrix, B: Matrix) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const transpose = (A: Matrix) => [0, 1, 2].map((i) => [A[0][i], A[1][i], A[2][i]]);
/** The turn in a face matrix (column first), in picture axes. */
export const turnOf = (m: ArrayLike<number>): Matrix => {
  const R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => m[c * 4 + r]));
  const n = Math.hypot(R[0][0], R[1][0], R[2][0]) || 1;
  const flip = [1, -1, 1];
  return R.map((r, i) => r.map((x, j) => (x / n) * flip[i] * flip[j]));
};
export const yawOf = (R: Matrix) => Math.atan2(R[0][2], R[2][2]);
export const pitchOf = (R: Matrix) => Math.asin(clamp(R[1][2], -1, 1));

type Patch = { fine: Float32Array; coarse: Float32Array; g: number; cx: number; cy: number };
let patchContext: CanvasRenderingContext2D | null = null;
/** The mouth in grey, small, always the same size. */
function patchOf(frame: CanvasImageSource, L: Point[]): Patch {
  const context = (patchContext ??= scratch(PW, PH));
  const cx = (L[78][0] + L[308][0]) / 2;
  const cy = (L[78][1] + L[308][1]) / 2;
  const g = 168 / gapBetween(L, 78, 308);
  context.setTransform(g, 0, 0, g, PW / 2 - g * cx, PH / 2 - g * cy);
  context.drawImage(frame, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);
  const d = context.getImageData(0, 0, PW, PH).data;
  const grey = new Float32Array(PW * PH);
  for (let i = 0; i < grey.length; i++) grey[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1) / 255;
  return { fine: blur(grey, PW, PH, 1), coarse: blur(grey, PW, PH, 3), g, cx, cy };
}
const read = (a: Float32Array, x: number, y: number) => {
  if (x < 1 || y < 1 || x > PW - 3 || y > PH - 3) return NaN;
  const i = x | 0;
  const j = y | 0;
  const [u, w, k] = [x - i, y - j, j * PW + i];
  return (a[k] * (1 - u) + a[k + 1] * u) * (1 - w) + (a[k + PW] * (1 - u) + a[k + PW + 1] * u) * w;
};

export type Pose = {
  /** Where a point of the level smile is in this frame. */
  map: (x: number, y: number) => [number, number];
  yaw: number;
  /** How much brighter or darker the teeth are than in the smile it was fitted to. */
  gain: number;
  /** 0 to 1: faded out on a shut mouth or a head turned too far. */
  shown: number;
};
type Match = { d: number[]; likeness: number; gain: number };

export class Tracker {
  boxes: Box[];
  readonly scale: number;
  private depth: number;
  private origin: number[];
  private middle: number;
  private points: { X: number[]; fine: number; coarse: number }[] = [];
  private shift = [0, 0, 0, 0];
  private steady: { c: number[]; at: number; shown: number; gain: number } | null = null;

  constructor(
    frame: CanvasImageSource,
    private face: Face,
    private mouth: Level,
    boxes: Box[],
    centre: number,
  ) {
    this.boxes = boxes;
    this.scale = mouth.scale;
    this.middle = centre;
    this.face = { L: face.L.map((p) => p.slice()), R: face.R };
    this.depth = -[78, 308, 13, 14].reduce((sum, i) => sum + face.L[i][2], 0) / 4;
    this.origin = this.lift(256, 180);
    const patch = patchOf(frame, face.L);
    const top = Math.min(...boxes.map((b) => b[1])) - 6;
    const bottom = Math.max(...boxes.map((b) => b[3])) + 22;
    for (let y = top; y < bottom; y += 4.6)
      for (let x = boxes[0][0] - 14; x < boxes[5][2] + 14; x += 5.2) {
        if (!inside(mouth.lips, x, y)) continue;
        const X = this.lift(x, y);
        const a = (X[0] - patch.cx) * patch.g + PW / 2;
        const b = (X[1] - patch.cy) * patch.g + PH / 2;
        const fine = read(patch.fine, a, b);
        if (!Number.isNaN(fine)) this.points.push({ X, fine, coarse: read(patch.coarse, a, b) });
      }
  }

  /** A point of the level smile on the curve of the teeth, in the space of the frame it was fitted to. */
  private lift(x: number, y: number) {
    const { roll, scale, middle } = this.mouth;
    const [dx, dy] = [x - 256, y - 180];
    const c = Math.cos(roll) * scale;
    const s = Math.sin(roll) * scale;
    return [middle[0] + c * dx - s * dy, middle[1] + s * dx + c * dy, this.depth - 0.00265 * (x - this.middle) ** 2 * scale];
  }

  /** Where the skull puts a point of that frame in this one. */
  private skull({ L, R }: Face) {
    const D = multiply(R, transpose(this.face.R));
    const from = SKULL.map((i) => {
      const p = this.face.L[i];
      const z = -p[2];
      return [D[0][0] * p[0] + D[0][1] * p[1] + D[0][2] * z, D[1][0] * p[0] + D[1][1] * p[1] + D[1][2] * z];
    });
    const to = SKULL.map((i) => L[i]);
    const mean = (a: Point[], j: number) => a.reduce((sum, p) => sum + p[j], 0) / a.length;
    const [ax, ay, bx, by] = [mean(from, 0), mean(from, 1), mean(to, 0), mean(to, 1)];
    let along = 0;
    let across = 0;
    let size = 0;
    from.forEach((a, i) => {
      const [x, y, p, q] = [a[0] - ax, a[1] - ay, to[i][0] - bx, to[i][1] - by];
      along += x * p + y * q;
      across += x * q - y * p;
      size += x * x + y * y;
    });
    const s = along / size;
    const w = across / size;
    return ([x, y, z]: number[]): [number, number] => {
      const a = D[0][0] * x + D[0][1] * y + D[0][2] * z - ax;
      const b = D[1][0] * x + D[1][1] * y + D[1][2] * z - ay;
      return [s * a - w * b + bx, s * b + w * a + by];
    };
  }

  /** The small move and turn that best lays the remembered teeth on the ones in this frame. */
  private match(start: number[], P: number[][], lips: Point[], patch: Patch, ox: number, oy: number): Match | null {
    let d = start.slice();
    let al = 1;
    let be = 0;
    let likeness = 0;
    let gain = 1;
    for (let round = 0; round < 8; round++) {
      const picture = round < 3 ? patch.coarse : patch.fine;
      const which = round < 3 ? 3 : 2;
      const A = Array.from({ length: 6 }, () => Array<number>(6).fill(0));
      const B = Array<number>(6).fill(0);
      let [n, st, si, stt, sii, sti] = [0, 0, 0, 0, 0, 0];
      for (const p of P) {
        const [X, Y] = [p[0] - ox, p[1] - oy];
        const x = p[0] + d[0] * X - d[1] * Y + d[2];
        const y = p[1] + d[1] * X + d[0] * Y + d[3];
        if (!inside(lips, x, y)) continue;
        const I = read(picture, x, y);
        const gx = (read(picture, x + 1, y) - read(picture, x - 1, y)) / 2;
        const gy = (read(picture, x, y + 1) - read(picture, x, y - 1)) / 2;
        if (Number.isNaN(I + gx + gy)) continue;
        const T = p[which];
        const off = T - (al * I + be);
        // A pixel that disagrees a lot (a highlight, a tongue) counts for little.
        const w = 1 / (1 + (off / 0.07) ** 2);
        const J = [al * (gx * X + gy * Y), al * (gy * X - gx * Y), al * gx, al * gy, I, 1];
        for (let a = 0; a < 6; a++) {
          B[a] += w * J[a] * off;
          for (let b = a; b < 6; b++) A[a][b] += w * J[a] * J[b];
        }
        n++;
        st += T;
        si += I;
        stt += T * T;
        sii += I * I;
        sti += T * I;
      }
      if (n < 90) return null;
      gain = clamp(si / st, 0.7, 1.35);
      likeness = (sti - (st * si) / n) / Math.sqrt((stt - (st * st) / n) * (sii - (si * si) / n) + 1e-12);
      for (let a = 0; a < 6; a++) for (let b = 0; b < a; b++) A[a][b] = A[b][a];
      [2, 2, 2e-5, 2e-5, 0.02, 0.02].forEach((k, i) => (A[i][i] += n * k));
      const x = solve(A, B);
      if (!x) return null;
      d = d.map((q, i) => q + x[i]);
      al = clamp(al + x[4], 0.3, 3);
      be = clamp(be + x[5], -0.6, 0.6);
    }
    return { d, likeness, gain };
  }

  follow(frame: CanvasImageSource, face: Face, now: number): Pose {
    const { L, R } = face;
    const skull = this.skull(face);
    const patch = patchOf(frame, L);
    const toPatch = ([x, y]: Point) => [(x - patch.cx) * patch.g + PW / 2, (y - patch.cy) * patch.g + PH / 2];
    const lips = INNER_LIPS.map((i) => toPatch(L[i]));
    const P = this.points.map((t) => [...toPatch(skull(t.X)), t.fine, t.coarse]);
    const origin = skull(this.origin);
    const [ox, oy] = toPatch(origin);
    const good = (m: Match | null): m is Match => Boolean(m && m.likeness > 0.5 && Math.abs(m.d[0]) < 0.2 && Math.abs(m.d[1]) < 0.2 && Math.hypot(m.d[2], m.d[3]) < 34);
    const found = [this.shift, [0, 0, 0, 0]]
      .map((start) => this.match(start, P, lips, patch, ox, oy))
      .filter(good)
      .sort((a, b) => b.likeness - a.likeness)[0] as Match | undefined;
    this.shift = found ? found.d : this.shift.map((x) => x * 0.92);
    const mouth = gapBetween(L, 78, 308);
    const c = [this.shift[0], this.shift[1], this.shift[2] / patch.g / mouth, this.shift[3] / patch.g / mouth];
    // Steady while they hold still, quick when they move.
    if (!this.steady || now - this.steady.at > 400) this.steady = { c, at: now, shown: 1, gain: found?.gain ?? 1 };
    const s = this.steady;
    const k = clamp(0.35 + Math.hypot(c[2] - s.c[2], c[3] - s.c[3]) * 28, 0.35, 1);
    s.c = c.map((x, i) => s.c[i] + (x - s.c[i]) * k);
    s.at = now;
    if (found) s.gain += (clamp(found.gain, 0.6, 1.5) - s.gain) * 0.15;
    const yaw = yawOf(R);
    const shut = !found && gapBetween(L, 13, 14) / mouth < 0.1;
    s.shown += ((Math.abs(yaw) > 0.75 || shut ? 0 : 1) - s.shown) * (shut ? 0.5 : 0.3);
    const e = s.c;
    return {
      yaw,
      gain: s.gain,
      shown: s.shown,
      map: (x, y) => {
        const p = skull(this.lift(x, y));
        const [X, Y] = [p[0] - origin[0], p[1] - origin[1]];
        return [p[0] + e[0] * X - e[1] * Y + e[2] * mouth, p[1] + e[1] * X + e[0] * Y + e[3] * mouth];
      },
    };
  }

  /** Nudged by a finger, in the level picture's pixels. */
  move(dx: number, dy: number) {
    this.boxes = this.boxes.map((b) => [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]);
  }
  resize(by: number) {
    const X = this.boxes.reduce((sum, b) => sum + (b[0] + b[2]) / 2, 0) / 6;
    const Y = this.boxes.reduce((sum, b) => sum + (b[1] + b[3]) / 2, 0) / 6;
    this.boxes = this.boxes.map((b) => [X + (b[0] - X) * by, Y + (b[1] - Y) * by, X + (b[2] - X) * by, Y + (b[3] - Y) * by]);
  }
}
