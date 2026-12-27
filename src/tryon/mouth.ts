// Finds six upper teeth in one picture of a smile. The mouth is turned level and
// scaled to a fixed size, each pixel is read as tooth, gum or dark line, and a row
// of six boxes is fitted to it. Pixels in, boxes out: nothing leaves the device.

export type Point = number[];
/** A tooth's box in the level picture: left, top, right, bottom. */
export type Box = [number, number, number, number];
type Field = Float32Array;

export const KW = 512;
export const KH = 360;
/** The lip corners sit this far apart in the level picture. */
const MOUTH = 360;
/** The inner lip line in the face mesh, right round. */
export const INNER_LIPS = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];

export const clamp = (x: number, low: number, high: number) => (x < low ? low : x > high ? high : x);
export const gapBetween = (L: Point[], a: number, b: number) => Math.hypot(L[a][0] - L[b][0], L[a][1] - L[b][1]);

type Scratch = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** A canvas for reading pixels back, on the page or in a worker. */
export function scratch(width: number, height: number): Scratch {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

/** A Gaussian blur, reflected at the edges: along each row, then down each column. */
export function blur(a: Field, w: number, h: number, sx: number, sy = sx): Field {
  const run = (from: Field, sigma: number, step: number, n: number, lines: number, lineStep: number) => {
    const r = Math.ceil(sigma * 3);
    const kernel = new Float32Array(2 * r + 1);
    let total = 0;
    for (let i = -r; i <= r; i++) total += kernel[i + r] = Math.exp((-i * i) / 2 / sigma / sigma);
    for (let i = 0; i < kernel.length; i++) kernel[i] /= total;
    const out = new Float32Array(from.length);
    // Each line is read once into a strip with its ends mirrored, so the inner loop has nothing to check.
    const strip = new Float32Array(n + 2 * r);
    for (let j = 0; j < lines; j++) {
      const start = j * lineStep;
      for (let i = -r; i < n + r; i++) {
        const z = i < 0 ? -i : i >= n ? 2 * n - 2 - i : i;
        strip[i + r] = from[start + clamp(z, 0, n - 1) * step];
      }
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let q = 0; q < kernel.length; q++) sum += kernel[q] * strip[i + q];
        out[start + i * step] = sum;
      }
    }
    return out;
  };
  return run(run(a, sx, 1, w, h, w), sy, w, h, w, 1);
}

export const percentile = (values: ArrayLike<number>, p: number) => {
  const sorted = Float32Array.from(values).sort();
  return sorted[clamp(Math.floor(p * sorted.length), 0, sorted.length - 1)];
};
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const inside = (polygon: Point[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, b] = [polygon[i], polygon[j]];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
};

export type Level = {
  pixels: Uint8ClampedArray;
  /** The mouth's turn, its size and its middle in the frame. */
  roll: number;
  scale: number;
  middle: Point;
  lips: Point[];
};

let levelContext: Scratch | null = null;
/** The mouth, turned level, with the lip corners a fixed distance apart. */
export function level(frame: CanvasImageSource, L: Point[]): Level {
  const context = (levelContext ??= scratch(KW, KH));
  const [a, b] = [L[78], L[308]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const n = Math.hypot(dx, dy);
  const s = MOUTH / n;
  const [c, q] = [(dx / n) * s, (dy / n) * s];
  const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const M = [c, -q, q, c, KW / 2 - (c * mx + q * my), KH / 2 - (-q * mx + c * my)] as const;
  context.setTransform(...M);
  context.imageSmoothingQuality = 'high';
  context.drawImage(frame, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);
  return {
    pixels: context.getImageData(0, 0, KW, KH).data,
    roll: Math.atan2(dy, dx),
    scale: 1 / s,
    middle: [mx, my],
    lips: INNER_LIPS.map((i) => [M[0] * L[i][0] + M[2] * L[i][1] + M[4], M[1] * L[i][0] + M[3] * L[i][1] + M[5]]),
  };
}

/** What each pixel looks like: tooth, gum, a dark upright line (between teeth), a dark level line (a biting edge). */
export type Maps = { tooth: Field; gum: Field; upright: Field; edge: Field };

/** Reads only the part of the picture round the lips: the rest stays empty. */
export function readMouth(mouth: Level): Maps {
  const margin = 26;
  const xs = mouth.lips.map((p) => p[0]);
  const ys = mouth.lips.map((p) => p[1]);
  const x0 = clamp(Math.floor(Math.min(...xs)) - margin, 0, KW - 2);
  const y0 = clamp(Math.floor(Math.min(...ys)) - margin, 0, KH - 2);
  const w = clamp(Math.ceil(Math.max(...xs)) + margin, x0 + 2, KW) - x0;
  const h = clamp(Math.ceil(Math.max(...ys)) + margin, y0 + 2, KH) - y0;
  const N = w * h;
  const channels = [0, 1, 2].map((c) => {
    const a = new Float32Array(N);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = mouth.pixels[((y + y0) * KW + x + x0) * 4 + c];
    return blur(a, w, h, 1.6);
  });
  const linear = Float32Array.from({ length: 256 }, (_, i) => {
    const x = i / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  const at = (x: number) => {
    const i = clamp(x | 0, 0, 254);
    return linear[i] + (linear[i + 1] - linear[i]) * (x - i);
  };
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  // Lightness and the green to red axis of Lab.
  const light = new Float32Array(N);
  const red = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = at(channels[0][i]);
    const g = at(channels[1][i]);
    const b = at(channels[2][i]);
    const X = f((0.412453 * r + 0.35758 * g + 0.180423 * b) / 0.950456);
    const Y = f(0.212671 * r + 0.71516 * g + 0.072169 * b);
    light[i] = (116 * Y - 16) * 2.55;
    red[i] = 500 * (X - Y);
  }
  const cx = KW / 2;
  const cy = ys.reduce((sum, y) => sum + y, 0) / ys.length;
  const grown = mouth.lips.map((p) => {
    const d = Math.hypot(p[0] - cx, p[1] - cy) || 1;
    return [p[0] + ((p[0] - cx) / d) * 3, p[1] + ((p[1] - cy) / d) * 3];
  });
  const core = new Uint8Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) core[y * w + x] = inside(grown, x + x0, y + y0) ? 1 : 0;
  const pick = (a: Field, test?: (i: number) => boolean) => {
    const out: number[] = [];
    for (let i = 0; i < N; i += 3) if (core[i] && (!test || test(i))) out.push(a[i]);
    return out;
  };
  // This person's own tooth shade is the yardstick.
  const bright = percentile(pick(light), 0.88) || 1;
  const toothRed = percentile(pick(red, (i) => light[i] > bright * 0.86), 0.35) || 0;
  const whole = KW * KH;
  const maps: Maps = { tooth: new Float32Array(whole), gum: new Float32Array(whole), upright: new Float32Array(whole), edge: new Float32Array(whole) };
  const near = blur(light, w, h, 2.2);
  const wide = blur(light, w, h, 9, 2.2);
  const tall = blur(light, w, h, 2.2, 8);
  const flat = blur(light, w, h, 2.2, 1.6);
  for (let i = 0; i < N; i++)
    if (core[i]) {
      const o = (((i / w) | 0) + y0) * KW + (i % w) + x0;
      const l = light[i] / bright;
      maps.tooth[o] = smooth(0.46, 0.74, l) * (1 - smooth(5, 13, red[i] - toothRed));
      maps.gum[o] = smooth(5, 14, red[i] - toothRed) * smooth(0.25, 0.45, l);
      maps.upright[o] = clamp(((wide[i] - near[i]) / bright) * 7, 0, 1);
      maps.edge[o] = clamp(((tall[i] - flat[i]) / bright) * 9, 0, 1);
    }
  return maps;
}

const sample = (a: Field, x: number, y: number) => a[clamp(y | 0, 0, KH - 1) * KW + clamp(x | 0, 0, KW - 1)];

// How wide and tall the six are next to a front tooth, canine to canine.
const WIDTHS = [0.62, 0.76, 1, 1, 0.76, 0.62];
const HEIGHTS = [0.93, 0.87, 1, 1, 0.87, 0.93];
const WEIGHTS = [0.7, 0.9, 1.2, 1.2, 0.9, 0.7];
const ACROSS = [0.12, 0.272, 0.424, 0.576, 0.728, 0.88];
const DOWN = [0.08, 0.223, 0.367, 0.51, 0.653, 0.797, 0.94];

/** A row of six: middle, front tooth width, biting edge, tilt, curve, height, turn, gap in the middle. */
export type Row = number[];
export type Fit = { score: number; row: Row };

export function boxesOf(row: Row): Box[] {
  const [cx, s, y, tilt, curve, height, turn, gap] = row;
  const w = WIDTHS.map((r, i) => r * s * (i < 3 ? 1 + turn : 1 - turn));
  const left = [cx - gap / 2 - w[2] - w[1] - w[0], cx - gap / 2 - w[2] - w[1], cx - gap / 2 - w[2], cx + gap / 2, cx + gap / 2 + w[3], cx + gap / 2 + w[3] + w[4]];
  return left.map((a, i): Box => {
    const c = a + w[i] / 2;
    const q = (c - cx) / (2.4 * s);
    const bottom = y + tilt * (c - cx) - curve * s * q * q;
    return [a, bottom - height * s * HEIGHTS[i], a + w[i], bottom];
  });
}

/** Where the face says the teeth are, in the level picture: the middle of the biting edge, and a front tooth's width. */
export type Hint = { x: number; y: number; width: number };
// How far people really differ from it, and how far a fit may ever go.
const OFF = { x: 9, y: 0.32, width: 0.09 };
const MOST = { x: 24, y: 0.85, width: 0.2 };

/** How well six boxes lie on the teeth in the picture: the same measure for a new fit and for one already on. */
export function scoreBoxes(B: Box[], maps: Maps) {
  const s = (B[3][2] - B[2][0]) / 2;
  let total = 0;
  B.forEach((b, i) => {
    const X = ACROSS.map((g) => b[0] + g * (b[2] - b[0]));
    const middle = X.slice(1, -1);
    let tooth = 0;
    let gum = 0;
    let missing = 0;
    DOWN.forEach((g, j) => {
      const y = b[1] + g * (b[3] - b[1]);
      for (const x of X) {
        const t = sample(maps.tooth, x, y);
        tooth += t;
        gum += sample(maps.gum, x, y);
        if (j > 1) missing += 1 - t;
      }
    });
    const line = (a: Field, y: number) => middle.reduce((sum, x) => sum + sample(a, x, y), 0) / 4;
    total += WEIGHTS[i] * ((tooth / 42) * 1.6 - (gum / 42) * 1.5 - (missing / 30) * 0.55);
    // The biting edge: tooth above it, not below, and a dark line along it.
    const above = line(maps.tooth, b[3] - 0.12 * s);
    const below = line(maps.tooth, b[3] + 0.1 * s);
    const dark = Math.max(line(maps.edge, b[3] - 2), line(maps.edge, b[3] + 1), line(maps.edge, b[3] + 4));
    total += WEIGHTS[i] * 0.9 * Math.max(above - below, above * dark * 1.1);
    total -= WEIGHTS[i] * 0.4 * (line(maps.tooth, b[1] - 0.12 * s) + line(maps.tooth, b[1] - 0.3 * s));
    // No biting edge may run through a tooth: that is two rows taken for one.
    total -= WEIGHTS[i] * 0.7 * Math.max(0, ...[0.35, 0.5, 0.65, 0.78].map((q) => line(maps.edge, b[1] + q * (b[3] - b[1]))));
  });
  for (let k = 0; k < 7; k++) {
    const j = Math.min(k, 5);
    const x = k === 3 ? (B[3][0] + B[2][2]) / 2 : k < 6 ? B[k][0] : B[5][2];
    const y0 = B[j][1] + 0.35 * (B[j][3] - B[j][1]);
    const y1 = B[j][3] - 0.05 * s;
    let best = 0;
    for (const d of [-3, 0, 3]) {
      let q = 0;
      for (let i = 0; i < 7; i++) q += sample(maps.upright, x + d, y0 + ((y1 - y0) * i) / 6);
      best = Math.max(best, q / 7);
    }
    total += best * (k > 1 && k < 5 ? 0.75 : 0.5) * (k === 3 ? 1.5 : 1);
  }
  return total;
}
/** What a row is marked down for: an odd shape, and lying away from where the face says. */
function oddness(row: Row, hint: Hint) {
  const [x, s, y, tilt, , height, turn, gap] = row;
  return Math.abs(turn) * 2 + Math.abs(tilt) * 2.5 + ((height - 1.12) / 0.2) ** 2 * 0.3 + (gap / s) * 0.5 + (((x - hint.x) / OFF.x) ** 2 + ((y - hint.y) / (OFF.y * hint.width)) ** 2 + ((s / hint.width - 1) / OFF.width) ** 2) * 0.35;
}
const scoreRow = (row: Row, maps: Maps, hint: Hint) => scoreBoxes(boxesOf(row), maps) - oddness(row, hint);

/** The row that suits the picture best: many guesses, then more around the best ones. `quick` is for judging a frame. */
export function fitRow(maps: Maps, hint: Hint, quick = false): Fit | null {
  let seen = 0;
  for (let i = 0; i < maps.tooth.length; i += 7) if (maps.tooth[i] > 0.5) seen++;
  if (seen * 7 < hint.width * hint.width) return null;
  // The same picture always gets the same fit.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(6.2831853 * random());
  const { x, y, width: w } = hint;
  const mean = [x, w, y, 0, 0.35, 1.1, 0, 3];
  const spread = [OFF.x, OFF.width * w, OFF.y * w, 0.05, 0.35, 0.25, 0.1, 5];
  const low = [x - MOST.x, w * (1 - MOST.width), y - MOST.y * w, -0.16, -0.3, 0.45, -0.28, 0];
  const high = [x + MOST.x, w * (1 + MOST.width), y + MOST.y * w, 0.16, 0.8, 1.6, 0.28, 16];
  const guess = (centre: number[], deviation: number[]): Fit => {
    const row = centre.map((x, i) => clamp(x + deviation[i] * gauss(), low[i], high[i]));
    return { score: scoreRow(row, maps, hint), row };
  };
  const best = (a: Fit, b: Fit) => b.score - a.score;
  let fits = Array.from({ length: quick ? 260 : 900 }, () => guess(mean, spread));
  for (let round = 0; round < (quick ? 4 : 10); round++) {
    const elite = fits.sort(best).slice(0, quick ? 22 : 45);
    const centre = mean.map((_, i) => elite.reduce((sum, e) => sum + e.row[i], 0) / elite.length);
    const deviation = mean.map((_, i) => Math.sqrt(elite.reduce((sum, e) => sum + (e.row[i] - centre[i]) ** 2, 0) / elite.length) + spread[i] * 0.04);
    fits = elite.slice(0, 6).concat(Array.from({ length: quick ? 100 : 280 }, () => guess(centre, deviation)));
  }
  return fits.sort(best)[0];
}

/** Solves a small set of linear equations; null when they don't settle it. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    [b[i], b[p]] = [b[p], b[i]];
    if (Math.abs(A[i][i]) < 1e-9) return null;
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let c = i + 1; c < n; c++) sum -= A[i][c] * x[c];
    x[i] = sum / A[i][i];
  }
  return x;
}

/** Pulls each side onto the dark line it belongs to, then closes the gaps as a one-piece set does. */
export function snapRow(row: Row, maps: Maps): Box[] {
  const B = boxesOf(row);
  const s = row[1];
  const sides: number[] = [];
  for (let k = 0; k < 7; k++) {
    const b = B[Math.min(k, 5)];
    const x0 = k === 3 ? (B[2][2] + B[3][0]) / 2 : k < 6 ? b[0] : B[5][2];
    let best = [0.12, x0];
    for (let d = -9; d <= 9; d++) {
      let q = 0;
      for (let i = 0; i < 8; i++) q += sample(maps.upright, x0 + d, b[1] + (b[3] - b[1]) * (0.4 + (0.52 * i) / 7));
      q = q / 8 - Math.abs(d) * 0.012;
      if (q > best[0]) best = [q, x0 + d];
    }
    sides.push(best[1]);
  }
  const lows = B.map((b, i) => {
    const c = (sides[i] + sides[i + 1]) / 2;
    let best = [-9, b[3]];
    for (let d = -7; d <= 7; d++) {
      let q = 0;
      for (const x of [c - 0.2 * s, c - 0.07 * s, c + 0.07 * s, c + 0.2 * s]) q += sample(maps.tooth, x, b[3] + d - 5) - sample(maps.tooth, x, b[3] + d + 5) + sample(maps.edge, x, b[3] + d + 1) * 0.5;
      q = q / 4 - Math.abs(d) * 0.03;
      if (q > best[0]) best = [q, b[3] + d];
    }
    return best[0] > 0.25 ? best[1] : b[3];
  });
  // One smooth biting edge across all six: side teeth a touch shorter, never dropping onto the bottom row.
  const offset = [0, -0.05, 0, 0, -0.05, 0].map((q) => q * s);
  const weight = [0.35, 0.5, 1.6, 1.6, 0.5, 0.35];
  const u = B.map((_, i) => ((sides[i] + sides[i + 1]) / 2 - sides[3]) / (2.4 * s));
  const A = [0, 1, 2].map(() => [0, 0, 0]);
  const Y = [0, 0, 0];
  u.forEach((q, i) => {
    const r = [1, q, q * q];
    for (let a = 0; a < 3; a++) {
      Y[a] += weight[i] * r[a] * (lows[i] - offset[i]);
      for (let b = 0; b < 3; b++) A[a][b] += weight[i] * r[a] * r[b];
    }
  });
  A[2][2] += 0.6;
  Y[2] -= 0.6 * 0.16 * s;
  const curve = solve(A, Y) ?? [row[2], 0, -0.16 * s];
  curve[2] = clamp(curve[2], -0.42 * s, 0);
  curve[0] = (lows[2] + lows[3]) / 2 - curve[2] * u[3] ** 2;
  // Gum in view: the tooth's top is seen. None: the lip hides it, so the cap runs up under the lip.
  let gum = 0;
  for (const i of [2, 3]) for (let d = 2; d < 14; d += 3) gum += sample(maps.gum, (sides[i] + sides[i + 1]) / 2, B[i][1] - d) / 8;
  const tall = Math.max(row[5] * s, (gum > 0.35 ? 1.02 : 1.24) * s);
  return B.map((_, i): Box => {
    const y = curve[0] + curve[1] * u[i] + curve[2] * u[i] ** 2 + offset[i];
    return [sides[i] - 1 - (i ? 0 : 0.03 * s), y - tall * HEIGHTS[i] - 0.07 * s, sides[i + 1] + 1 + (i < 5 ? 0 : 0.03 * s), y + 0.03 * s];
  });
}

/** How much of the front four can be seen, 0 to 1: a smile to fit to shows most of them. */
export function toothInView(boxes: Box[], maps: Maps) {
  let tooth = 0;
  for (const i of [1, 2, 3, 4]) for (const g of DOWN) for (const h of ACROSS) tooth += sample(maps.tooth, boxes[i][0] + h * (boxes[i][2] - boxes[i][0]), boxes[i][3] - (1 - g) * (boxes[i][2] - boxes[i][0]));
  return tooth / (4 * DOWN.length * ACROSS.length);
}

/** The colour of the light on their teeth, so the metal sits in the same room. */
export function toothLight(boxes: Box[], maps: Maps, mouth: Level) {
  const seen: number[][] = [[], [], []];
  for (const b of boxes)
    for (let y = b[1]; y < b[3]; y += 5)
      for (let x = b[0]; x < b[2]; x += 5) {
        const i = clamp(y | 0, 0, KH - 1) * KW + clamp(x | 0, 0, KW - 1);
        if (maps.tooth[i] > 0.5) for (let j = 0; j < 3; j++) seen[j].push(mouth.pixels[i * 4 + j]);
      }
  const middle = seen.map((a) => percentile(a, 0.5) / 255 || 0.7);
  const most = Math.max(...middle);
  const white = [1, 0.94, 0.83];
  return { light: 0.42 + 0.72 * (percentile(seen[1], 0.7) / 255 || 0.7), tint: middle.map((x, j) => clamp(0.62 + (0.38 * (x / most)) / white[j], 0.7, 1.15)) };
}
