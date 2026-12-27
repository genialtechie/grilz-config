import { blur, clamp, gapBetween, INNER_LIPS, inside, scratch, type Box, type Hint, type Level, type Point } from './mouth';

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

/** What following needs of a frame. */
export type Patch = { fine: Float32Array; coarse: Float32Array; g: number; cx: number; cy: number };
let patchContext: ReturnType<typeof scratch> | null = null;
/** The mouth in grey, small, always the same size. */
export function patchOf(frame: CanvasImageSource, L: Point[]): Patch {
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

/** The place of the level smile in a frame, as numbers that can be sent between threads and mixed between two frames. */
export type Pose = {
  /** A point (x, y) is at a + b·x + c·y + d·(x − centre)², for each of the frame's two axes. */
  place: number[];
  centre: number;
  yaw: number;
  /** How much brighter or darker the teeth are than in the smile it was fitted to. */
  gain: number;
  /** 0 to 1: faded out on a shut mouth or a head turned too far. */
  shown: number;
};
export const placeOf = ({ place: p, centre }: Pick<Pose, 'place' | 'centre'>, x: number, y: number): [number, number] => {
  const q = (x - centre) * (x - centre);
  return [p[0] + p[1] * x + p[2] * y + p[3] * q, p[4] + p[5] * x + p[6] * y + p[7] * q];
};
type Match = { d: number[]; likeness: number; gain: number };

const DAMPING = [2, 2, 2e-5, 2e-5, 0.02, 0.02];

/** Solves the six equations held in the upper half of A. */
function solveSix(A: Float64Array, B: Float64Array): Float64Array | null {
  for (let a = 0; a < 6; a++) for (let b = 0; b < a; b++) A[a * 6 + b] = A[b * 6 + a];
  for (let i = 0; i < 6; i++) {
    const pivot = A[i * 7];
    // The damping keeps every pivot well above nothing.
    if (!(Math.abs(pivot) > 1e-9)) return null;
    for (let r = i + 1; r < 6; r++) {
      const f = A[r * 6 + i] / pivot;
      for (let c = i; c < 6; c++) A[r * 6 + c] -= f * A[i * 6 + c];
      B[r] -= f * B[i];
    }
  }
  const x = new Float64Array(6);
  for (let i = 5; i >= 0; i--) {
    let sum = B[i];
    for (let c = i + 1; c < 6; c++) sum -= A[i * 6 + c] * x[c];
    x[i] = sum / A[i * 7];
  }
  return x;
}

/** Which pixels of the patch are between the lips. */
function fill(lips: Point[]) {
  const open = new Uint8Array(PW * PH);
  const xs = lips.map((p) => p[0]);
  const ys = lips.map((p) => p[1]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(PH, Math.max(...ys)); y++)
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(PW, Math.max(...xs)); x++) if (inside(lips, x + 0.5, y + 0.5)) open[y * PW + x] = 1;
  return open;
}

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
    patch: Patch,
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

  /** The small move and turn that best lays the remembered teeth on the ones in this frame. `P`: x, y, fine, coarse for each point. */
  private match(start: number[], P: Float32Array, open: Uint8Array, patch: Patch, ox: number, oy: number): Match | null {
    let [d0, d1, d2, d3] = start;
    let al = 1;
    let be = 0;
    let likeness = 0;
    let gain = 1;
    const A = new Float64Array(36);
    const B = new Float64Array(6);
    const J = new Float64Array(6);
    J[5] = 1;
    for (let round = 0; round < 8; round++) {
      const picture = round < 3 ? patch.coarse : patch.fine;
      const which = round < 3 ? 3 : 2;
      A.fill(0);
      B.fill(0);
      let n = 0;
      let st = 0;
      let si = 0;
      let stt = 0;
      let sii = 0;
      let sti = 0;
      for (let k = 0; k < P.length; k += 4) {
        const X = P[k] - ox;
        const Y = P[k + 1] - oy;
        const x = P[k] + d0 * X - d1 * Y + d2;
        const y = P[k + 1] + d1 * X + d0 * Y + d3;
        if (!(x >= 2 && y >= 2 && x <= PW - 4 && y <= PH - 4)) continue;
        const i = x | 0;
        const j = y | 0;
        const at = j * PW + i;
        if (!open[at]) continue;
        // Value and slope from the four pixels round the point.
        const u = x - i;
        const v = y - j;
        const p00 = picture[at];
        const p10 = picture[at + 1];
        const p01 = picture[at + PW];
        const p11 = picture[at + PW + 1];
        const I = (p00 * (1 - u) + p10 * u) * (1 - v) + (p01 * (1 - u) + p11 * u) * v;
        const left = picture[at - 1] * (1 - v) + picture[at + PW - 1] * v;
        const right = picture[at + 2] * (1 - v) + picture[at + PW + 2] * v;
        const here = p00 * (1 - v) + p01 * v;
        const next = p10 * (1 - v) + p11 * v;
        const gx = (here * -u + next * (1 - u) + right * u - left * (1 - u)) / 2;
        const up = picture[at - PW] * (1 - u) + picture[at - PW + 1] * u;
        const down = picture[at + 2 * PW] * (1 - u) + picture[at + 2 * PW + 1] * u;
        const now = p00 * (1 - u) + p10 * u;
        const below = p01 * (1 - u) + p11 * u;
        const gy = (now * -v + below * (1 - v) + down * v - up * (1 - v)) / 2;
        const T = P[k + which];
        const off = T - (al * I + be);
        // A pixel that disagrees a lot (a highlight, a tongue) counts for little.
        const w = 1 / (1 + (off / 0.07) * (off / 0.07));
        J[0] = al * (gx * X + gy * Y);
        J[1] = al * (gy * X - gx * Y);
        J[2] = al * gx;
        J[3] = al * gy;
        J[4] = I;
        for (let a = 0; a < 6; a++) {
          const wa = w * J[a];
          B[a] += wa * off;
          for (let b = a; b < 6; b++) A[a * 6 + b] += wa * J[b];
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
      for (let a = 0; a < 6; a++) A[a * 7] += n * DAMPING[a];
      const x = solveSix(A, B);
      if (!x) return null;
      d0 += x[0];
      d1 += x[1];
      d2 += x[2];
      d3 += x[3];
      al = clamp(al + x[4], 0.3, 3);
      be = clamp(be + x[5], -0.6, 0.6);
      // Settled: the rest of the rounds would change nothing you can see.
      if (round > 3 && Math.abs(x[2]) + Math.abs(x[3]) < 0.03) break;
    }
    return { d: [d0, d1, d2, d3], likeness, gain };
  }

  follow(frame: CanvasImageSource, face: Face, now: number): Pose {
    const { L, R } = face;
    const skull = this.skull(face);
    const patch = patchOf(frame, L);
    const lips = INNER_LIPS.map((i) => [(L[i][0] - patch.cx) * patch.g + PW / 2, (L[i][1] - patch.cy) * patch.g + PH / 2]);
    const P = new Float32Array(this.points.length * 4);
    this.points.forEach((t, k) => {
      const p = skull(t.X);
      P[k * 4] = (p[0] - patch.cx) * patch.g + PW / 2;
      P[k * 4 + 1] = (p[1] - patch.cy) * patch.g + PH / 2;
      P[k * 4 + 2] = t.fine;
      P[k * 4 + 3] = t.coarse;
    });
    const origin = skull(this.origin);
    const ox = (origin[0] - patch.cx) * patch.g + PW / 2;
    const oy = (origin[1] - patch.cy) * patch.g + PH / 2;
    const open = fill(lips);
    const good = (m: Match | null): m is Match => Boolean(m && m.likeness > 0.5 && Math.abs(m.d[0]) < 0.2 && Math.abs(m.d[1]) < 0.2 && Math.hypot(m.d[2], m.d[3]) < 34);
    // From where they were; from scratch only when that is lost.
    const near = this.match(this.shift, P, open, patch, ox, oy);
    const fresh = good(near) && near.likeness > 0.8 ? null : this.match([0, 0, 0, 0], P, open, patch, ox, oy);
    const found = [near, fresh].filter(good).sort((a, b) => b.likeness - a.likeness)[0] as Match | undefined;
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
    const at = (x: number, y: number) => {
      const p = skull(this.lift(x, y));
      const X = p[0] - origin[0];
      const Y = p[1] - origin[1];
      return [p[0] + e[0] * X - e[1] * Y + e[2] * mouth, p[1] + e[1] * X + e[0] * Y + e[3] * mouth];
    };
    // The whole move is a tilt plus one bend across the arch: four points give it exactly.
    const cx = this.middle;
    const [mid, left, right, low] = [at(cx, 180), at(cx - 100, 180), at(cx + 100, 180), at(cx, 280)];
    const place = [0, 1].flatMap((i) => {
      const b = (right[i] - left[i]) / 200;
      const c = (low[i] - mid[i]) / 100;
      return [mid[i] - b * cx - c * 180, b, c, (right[i] + left[i] - 2 * mid[i]) / 20000];
    });
    return { place, centre: cx, yaw, gain: s.gain, shown: s.shown };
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

// Measured on faces with a known good fit, as shares of the distance between the outer corners of the eyes.
const TOOTH_WIDTH = 0.092;
/** From under the nose to the middle of the biting edge, down the face. */
const TO_EDGE = 0.307;
/** Seen from below (a phone held low), the edge drops away from the nose more than a turn alone explains. */
const FROM_BELOW = -0.19;

/** Where the skull says the upper teeth are, in the level picture. It holds whatever the lips do. */
export function hintOf({ L, R }: Face, mouth: Level): Hint {
  const eyes = Math.hypot(L[33][0] - L[263][0], L[33][1] - L[263][1], L[33][2] - L[263][2]);
  const at = [L[2][0] + eyes * R[0][1] * TO_EDGE, L[2][1] + eyes * (R[1][1] * TO_EDGE + R[1][2] * FROM_BELOW)];
  const [x, y] = toLevel(mouth, at);
  return { x, y, width: (TOOTH_WIDTH * eyes) / mouth.scale };
}
/** A point of the frame, in the level picture. */
export function toLevel({ roll, scale, middle }: Level, [x, y]: Point): Point {
  const [dx, dy] = [(x - middle[0]) / scale, (y - middle[1]) / scale];
  return [256 + Math.cos(roll) * dx + Math.sin(roll) * dy, 180 - Math.sin(roll) * dx + Math.cos(roll) * dy];
}
