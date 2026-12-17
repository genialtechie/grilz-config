/**
 * Teeth-gold math (SNAP_REF build, Dec 17 2026). Pure functions only — no
 * React, no three.js, no ONNX Runtime.
 *
 * The reference (Haleem's Snapchat clip) does not paste geometry over the
 * mouth: it RECOLOURS THE REAL TEETH PIXELS through a teeth mask, so the
 * tooth shapes, the gaps and the shading are his own. This build does the
 * same with gold. The mask has two halves, each covering the other's
 * measured weakness:
 *
 * - The segmenter (EasyPortrait SegFormer-B0, 224 full frame) knows WHERE
 *   teeth and lips are — on Haleem's own phone frames it labels the whole
 *   visible arch, and it labels a sun-blown white lower lip as lips. But
 *   it is 224 px coarse and runs twice a second.
 * - Per-pixel colour in the live video knows the exact EDGES, every
 *   frame with no lag — but colour alone puts "teeth" on a blown-out lip
 *   (measured: teeth-model colour tests, and the Dec 17 prototype).
 *
 * So each segmenter run yields (a) a soft teeth / lips probability map —
 * the PRIOR the shader multiplies in — and (b) a colour calibration taken
 * from the pixels the model itself labelled: how bright this person's
 * teeth are in this light, and the "pinkness" threshold that splits their
 * teeth from their lips and gums. The shader then classifies every video
 * pixel, every frame, against that calibration.
 */

import { TEETH_MODEL } from './teethFit';

/** Luma of an sRGB pixel, 0–1 (display space — no linearisation, the
 *  shader does the same arithmetic on the raw video texture). */
export function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * "Pinkness": how far a pixel leans red-over-green, minus half its
 * yellow lean, normalised by brightness. Lips, gums and tongue score
 * high; teeth (white to yellowish) score low. Inputs 0–1. The 0.06 in
 * the denominator keeps near-black pixels from exploding.
 */
export function pinkness(r: number, g: number, b: number): number {
  return (r - g - 0.5 * (g - b)) / (r + g + b + 0.06);
}

/**
 * Soft teeth + lips probabilities from the class logits (flat,
 * [classes, size, size]): a per-pixel softmax, written interleaved as
 * [teeth, lips] bytes (0–255) — the layout of the RG prior texture.
 */
export function teethLipsProb(logits: Float32Array, classes: number, size: number): Uint8Array {
  const plane = size * size;
  const out = new Uint8Array(plane * 2);
  for (let i = 0; i < plane; i++) {
    let max = -Infinity;
    for (let c = 0; c < classes; c++) {
      const value = logits[c * plane + i];
      if (value > max) max = value;
    }
    let sum = 0;
    for (let c = 0; c < classes; c++) sum += Math.exp(logits[c * plane + i] - max);
    out[i * 2] = Math.round((Math.exp(logits[TEETH_MODEL.teethClass * plane + i] - max) / sum) * 255);
    out[i * 2 + 1] = Math.round((Math.exp(logits[TEETH_MODEL.lipsClass * plane + i] - max) / sum) * 255);
  }
  return out;
}

/** The colour calibration the shader classifies against. */
export type TeethColour = {
  /** 90th-percentile luma of the labelled teeth, 0–1 — "white" in this light. */
  lRef: number;
  /** Pinkness threshold: below = teeth, above = lip / gum / tongue. */
  pinkT: number;
  /** 0–1: how far to trust the pinkness test. 0 when this frame's teeth
   *  and lips do not separate in colour (e.g. blown highlights) — the
   *  mask then rests on the prior alone. */
  chromaOn: number;
  /** Labelled teeth pixels the calibration was taken from. */
  samples: number;
  /**
   * The room light's colour, from the median labelled-tooth RGB divided
   * by its luma (so a neutral room gives [1, 1, 1]), clamped per channel.
   * ROUND 2 (Dec 17 phone test): the gold glowed orange in dim warm light
   * partly because it was lit by an imaginary neutral studio. The shader
   * tints the gold by this, so it sits in the same light as the teeth.
   */
  tint: [number, number, number];
};

/** Fewest labelled teeth / lips pixels a calibration is taken from. */
export const CALIBRATION_MIN_TEETH = 6;
export const CALIBRATION_MIN_LIPS = 20;

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const position = Math.min(sorted.length - 1, Math.max(0, q * (sorted.length - 1)));
  const low = Math.floor(position);
  const high = Math.min(sorted.length - 1, low + 1);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

/**
 * Colour calibration from the segmenter's own labels. `rgba` is the
 * model-input image (size x size), `teeth` / `lips` the argmax masks on
 * the same grid. Interior pixels only (all 4 neighbours the same class)
 * so mixed edge pixels do not pollute the statistics — falling back to
 * every labelled pixel when the interior is too small. Returns null when
 * there is not enough of either class to calibrate.
 *
 * The teeth side uses the MEDIAN pinkness, not a high percentile: the
 * model's teeth label includes some gum, and gum is exactly what the
 * threshold must exclude.
 */
export function calibrateTeethColour(
  rgba: Uint8ClampedArray,
  teeth: Uint8Array,
  lips: Uint8Array,
  size: number,
): TeethColour | null {
  const collect = (mask: Uint8Array, interiorOnly: boolean) => {
    const lumas: number[] = [];
    const pinks: number[] = [];
    const channels: [number[], number[], number[]] = [[], [], []];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (!mask[i]) continue;
        if (interiorOnly) {
          if (x === 0 || y === 0 || x === size - 1 || y === size - 1) continue;
          if (!mask[i - 1] || !mask[i + 1] || !mask[i - size] || !mask[i + size]) continue;
        }
        const r = rgba[i * 4] / 255;
        const g = rgba[i * 4 + 1] / 255;
        const b = rgba[i * 4 + 2] / 255;
        lumas.push(luma(r, g, b));
        pinks.push(pinkness(r, g, b));
        channels[0].push(r);
        channels[1].push(g);
        channels[2].push(b);
      }
    }
    return { lumas, pinks, channels };
  };
  let teethStats = collect(teeth, true);
  if (teethStats.lumas.length < CALIBRATION_MIN_TEETH) teethStats = collect(teeth, false);
  let lipStats = collect(lips, true);
  if (lipStats.lumas.length < CALIBRATION_MIN_LIPS) lipStats = collect(lips, false);
  if (teethStats.lumas.length < CALIBRATION_MIN_TEETH || lipStats.lumas.length < CALIBRATION_MIN_LIPS) return null;
  const ascending = (a: number, b: number) => a - b;
  teethStats.lumas.sort(ascending);
  teethStats.pinks.sort(ascending);
  lipStats.pinks.sort(ascending);
  const teethPink = percentile(teethStats.pinks, 0.5);
  const lipPink = percentile(lipStats.pinks, 0.2);
  const separation = lipPink - teethPink;
  // Room-light tint from the median tooth colour. Teeth are yellowish on
  // their own, so the clamp keeps this a nudge, not a colour cast: in
  // Haleem's dim warm room it should land near [1.15, 1.0, 0.8].
  const median = teethStats.channels.map((channel) => {
    channel.sort(ascending);
    return percentile(channel, 0.5);
  });
  const medianLuma = Math.max(0.05, luma(median[0], median[1], median[2]));
  const clampTint = (value: number) => Math.min(1.25, Math.max(0.7, value));
  return {
    lRef: percentile(teethStats.lumas, 0.9),
    pinkT: teethPink + 0.62 * separation,
    chromaOn: Math.min(1, Math.max(0, (separation - 0.008) / 0.008)),
    samples: teethStats.lumas.length,
    tint: [
      clampTint(median[0] / medianLuma),
      clampTint(median[1] / medianLuma),
      clampTint(median[2] / medianLuma),
    ],
  };
}

/**
 * Blend a new calibration into the running one. Lighting changes slowly
 * and a single run's statistics come from as few as 6 pixels, so the
 * running value moves 40% of the way per run — the mask's colour
 * thresholds never jump between two frames.
 */
export function blendTeethColour(previous: TeethColour | null, next: TeethColour | null, alpha = 0.4): TeethColour | null {
  if (!next) return previous;
  if (!previous) return next;
  const mix = (a: number, b: number) => a + (b - a) * alpha;
  return {
    lRef: mix(previous.lRef, next.lRef),
    pinkT: mix(previous.pinkT, next.pinkT),
    chromaOn: mix(previous.chromaOn, next.chromaOn),
    samples: next.samples,
    tint: [
      mix(previous.tint[0], next.tint[0]),
      mix(previous.tint[1], next.tint[1]),
      mix(previous.tint[2], next.tint[2]),
    ],
  };
}

/** Prior freshness, ms: full strength up to FRESH, gone by STALE. The
 *  segmenter runs at most every 500 ms, so a healthy prior is < ~1 s old;
 *  past 2.5 s it is describing a different mouth and the gold fades out
 *  rather than sit where the teeth were. */
export const PRIOR_FRESH_MS = 1500;
export const PRIOR_STALE_MS = 2500;

/** Prior strength 0–1 from its age (smoothstep down from FRESH to STALE). */
export function priorStrength(ageMs: number): number {
  if (!(ageMs >= 0)) return 0;
  if (ageMs <= PRIOR_FRESH_MS) return 1;
  if (ageMs >= PRIOR_STALE_MS) return 0;
  const t = (ageMs - PRIOR_FRESH_MS) / (PRIOR_STALE_MS - PRIOR_FRESH_MS);
  return 1 - t * t * (3 - 2 * t);
}

/**
 * Axis-aligned box around the mouth polygon, video px, padded — the quad
 * the gold shader runs on (everything outside the polygon is discarded
 * anyway; the box only bounds the fragment cost). Null for an empty
 * polygon.
 */
export function mouthBox(
  polygon: readonly { x: number; y: number }[],
  padFraction = 0.12,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (polygon.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of polygon) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  const pad = Math.max(4, (maxX - minX) * padFraction);
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** Gold fade-in, ms (FIX ROUND): when the first prior that shows teeth
 *  arrives after the mouth opens, the gold ramps in over this long
 *  instead of popping. Short on purpose — it softens the pop, it must
 *  not add to the wait. */
export const GOLD_FADE_IN_MS = 180;

/**
 * Fade-in factor 0–1. `sinceMs` is when gold last STARTED being drawable
 * (gate open, fresh prior, prior shows teeth) — null while it is not.
 * Anything that is not a clean, non-negative elapsed time gives 0: the
 * failure direction is "hidden".
 */
export function goldFadeIn(sinceMs: number | null, nowMs: number, fadeMs = GOLD_FADE_IN_MS): number {
  if (sinceMs === null) return 0;
  const elapsed = nowMs - sinceMs;
  if (!(elapsed >= 0)) return 0;
  if (!(fadeMs > 0)) return 1;
  return Math.min(1, elapsed / fadeMs);
}
