/**
 * Teeth-segmenter math (BUILD_PLAN §2, no-training variant). Pure functions
 * only — no React, no three.js, no ONNX Runtime — so the reviewer can test
 * them without a browser. All coordinates are in the VIDEO frame's own
 * space unless a function says otherwise.
 *
 * What the off-the-shelf EasyPortrait SegFormer-B0 can and cannot do is
 * MEASURED, not assumed (teeth-model/proof4-facecrop-m125/m160/m200):
 *
 * - Fed the FULL frame resized to 224 (squashed, as its training frames
 *   were), it fires on real teeth, stays off closed mouths and blank
 *   screens. No hard fails on the 6 PROOF3 stills.
 * - Fed ANY face-centred crop (margins 1.25 / 1.6 / 2.0), it fires teeth
 *   on CLOSED mouths (369–510 px where the full frame gives 0). Crops
 *   are out of distribution for this model. The runtime MUST use the
 *   full frame. The model's ONNX input is fixed 224x224, so the plan's
 *   384-input idea is dead for the off-the-shelf weights.
 * - Coverage: the teeth mask covers only the central ~37% of the mouth
 *   width (a2: mask 39 px vs mouth 107 px; d-turned: 55 vs 145) and
 *   roughly the teeth band vertically. It CANNOT drive fit geometry
 *   (width, bite line) and CANNOT be a hard stencil — a stencil at the
 *   mask would clip the outer 60% of the grillz. The mask's reliable
 *   properties are exactly two: teeth present vs absent, and a rough
 *   horizontal centre (within ~9 px of the landmark mouth centre).
 *
 * So the no-training build uses the mask for what it can do and nothing
 * else:
 * - a teeth-PRESENCE signal that confirms the smile gate (grillz show
 *   only when teeth were recently seen; they hide when the mask empties,
 *   even if the lip-gap ratio lags),
 * - a mouth-opening STENCIL whose SHAPE comes from the landmarks (the
 *   mouth ellipse, dilated) and whose ON/OFF comes from the mask. The
 *   stencil clips caps that float onto lips/skin; it never clips a
 *   correctly fitted piece (its radii contain the piece's own measured
 *   bounding box, inflated).
 * The fit itself stays landmark-driven. If a fine-tuned model later
 * covers the full band, the stencil shape can switch to the mask with
 * no other rework — the weights file is the only thing that changes
 * (see teethSegmenter.ts).
 */

/** The off-the-shelf weights this build uses, as-is, no fine-tuning. */
export const TEETH_MODEL = {
  /** Served from the repo so the phone test never depends on a third party. */
  url: '/tryon/segformer_b0_fp_224.onnx',
  /** SHA-256 of the file as downloaded (PROOF4 records the same prefix). */
  sha256: 'd0ebb5446148fe3b836a479df5168100c8d78939261c1377ef242dfa596c4fb3',
  /** Source of the weights: EasyPortrait face-parsing weights, ONNX export. */
  source: 'sadzip/EasyPortrait-ONNX (EasyPortrait weights, github.com/hukenovs/easyportrait)',
  /** CC BY-SA 4.0 variant — attribution + share-alike on ADAPTED weights.
   *  These weights are used as-is, so no adapted weights exist in this
   *  build and nothing new is triggered. Fine-tuning later MUST share the
   *  adapted weights under the same license (BUILD_PLAN §1). */
  license: 'CC BY-SA 4.0 variant — commercial use allowed, attribution + share-alike on adapted weights',
  /** The ONNX graph's input is fixed 224x224 (verified from the graph). */
  inputSize: 224,
  /** Class indices in the 8-class EasyPortrait parse (teeth=7, lips=6). */
  teethClass: 7,
  lipsClass: 6,
  /** Preprocessing per the sadzip manifest: RGB input reversed to BGR. */
  mean: [143.55267075, 132.96705975, 126.94924335] as const,
  std: [60.2625333, 60.32740275, 59.30988645] as const,
} as const;

/**
 * Teeth-present threshold, in MODEL coordinates (224x224 grid). Calibrated
 * from the PROOF4 full-frame numbers: a smile gives ~46–64 teeth px in
 * model coords (a2: 1177 full-frame px ≈ 64; d-turned: 842 ≈ 46), a closed
 * mouth gives 0. 15 sits between, with margin on both sides.
 */
export const TEETH_PRESENT_MIN_PX = 15;

/** Hysteresis for the presence signal (runs at ~10 Hz): present after 2
 *  consecutive runs at/above the threshold, absent after 3 consecutive
 *  runs below it. A single missed run never hides the grillz. */
export const TEETH_PRESENT_FRAMES = 2;
export const TEETH_ABSENT_FRAMES = 3;

export type TeethPresenceState = 'unknown' | 'absent' | 'present';

export type TeethPresence = {
  state: TeethPresenceState;
  presentCount: number;
  absentCount: number;
};

export const initialTeethPresence: TeethPresence = { state: 'unknown', presentCount: 0, absentCount: 0 };

/**
 * Teeth-presence state machine. `teethPx` is the teeth pixel count in
 * model coords from the latest segmenter run, or null when that run failed
 * (a failed run holds the previous state — it never hides the grillz).
 * 'unknown' is the start state AND the fail-open state: while unknown, the
 * smile gate ignores the mask entirely and behaves exactly as before.
 */
export function updateTeethPresence(prev: TeethPresence, teethPx: number | null): TeethPresence {
  if (teethPx === null) return prev;
  const present = teethPx >= TEETH_PRESENT_MIN_PX;
  if (present) {
    const presentCount = prev.presentCount + 1;
    if (prev.state !== 'present' && presentCount >= TEETH_PRESENT_FRAMES) {
      return { state: 'present', presentCount, absentCount: 0 };
    }
    return { ...prev, presentCount, absentCount: 0 };
  }
  const absentCount = prev.absentCount + 1;
  if (prev.state !== 'absent' && absentCount >= TEETH_ABSENT_FRAMES) {
    return { state: 'absent', presentCount: 0, absentCount };
  }
  return { ...prev, presentCount: 0, absentCount };
}

/**
 * Preprocess RGBA pixels (already resized to the model input, 224x224) into
 * the NCHW float tensor the model expects: RGB -> BGR, minus the
 * EasyPortrait mean, divided by the EasyPortrait std. Pure — no canvas,
 * no ORT — so it is unit-testable. `data` is a Uint8ClampedArray of
 * length width * height * 4.
 */
export function preprocessRgba(data: Uint8ClampedArray, width: number, height: number): Float32Array {
  const out = new Float32Array(3 * width * height);
  const [mB, mG, mR] = TEETH_MODEL.mean;
  const [sB, sG, sR] = TEETH_MODEL.std;
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    // BGR order: channel 0 is B, 1 is G, 2 is R.
    out[i] = (b - mB) / sB;
    out[width * height + i] = (g - mG) / sG;
    out[2 * width * height + i] = (r - mR) / sR;
  }
  return out;
}

/**
 * Argmax over the class logits (flat, [classes, size, size], batch 0)
 * into teeth / lips boolean masks in model coords, plus the teeth pixel
 * count. Pure — no ORT.
 */
export function argmaxMasks(
  logits: Float32Array,
  classes: number,
  size: number,
): { teeth: Uint8Array; lips: Uint8Array; teethPx: number } {
  const teeth = new Uint8Array(size * size);
  const lips = new Uint8Array(size * size);
  let teethPx = 0;
  const plane = size * size;
  for (let i = 0; i < plane; i++) {
    let best = 0;
    let bestValue = logits[i];
    for (let c = 1; c < classes; c++) {
      const value = logits[c * plane + i];
      if (value > bestValue) {
        bestValue = value;
        best = c;
      }
    }
    if (best === TEETH_MODEL.teethClass) {
      teeth[i] = 1;
      teethPx++;
    } else if (best === TEETH_MODEL.lipsClass) {
      lips[i] = 1;
    }
  }
  return { teeth, lips, teethPx };
}

/**
 * The mouth-opening ellipse the stencil uses, in VIDEO pixels. Centre is
 * the lip-opening centre; the radii contain the fitted piece's own
 * measured bounding box (pieceWidthPx / pieceHeightPx are the front-6
 * caps' width/height in video px), inflated — so a correctly fitted piece
 * is never clipped, and only caps floating a crown or more outside the
 * mouth get discarded. The ellipse is NOT the teeth mask: the mask covers
 * 37% of the width and would clip real caps.
 */
export function mouthEllipse(
  centreX: number,
  centreY: number,
  widthPx: number,
  gapPx: number,
  pieceWidthPx: number,
  pieceHeightPx: number,
): { cx: number; cy: number; rx: number; ry: number } {
  return {
    cx: centreX,
    cy: centreY,
    rx: (Math.max(widthPx, pieceWidthPx) / 2) * 1.15,
    ry: (Math.max(gapPx, pieceHeightPx) / 2) * 1.2,
  };
}

/**
 * Build an RGBA image of the teeth (green) + lips (magenta) masks for the
 * debug overlay. Masks are in model coords (size x size); the caller
 * scales the image onto the stage. Teeth win where both fire.
 */
export function maskToRgba(teeth: Uint8Array, lips: Uint8Array, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    if (teeth[i]) {
      out[i * 4] = 0;
      out[i * 4 + 1] = 255;
      out[i * 4 + 2] = 0;
      out[i * 4 + 3] = 150;
    } else if (lips[i]) {
      out[i * 4] = 255;
      out[i * 4 + 1] = 0;
      out[i * 4 + 2] = 255;
      out[i * 4 + 3] = 110;
    }
  }
  return out;
}
