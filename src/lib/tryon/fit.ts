/**
 * Try-on fitting math (SPIKE_PLAN §5.3–§5.4). Pure functions only — no React,
 * no three.js, no MediaPipe types — so the reviewer can test them without a
 * browser. All coordinates are in the VIDEO frame's own space unless a
 * function says otherwise.
 *
 * Conventions (picked once, documented here — SPIKE_PLAN §5.3 mirroring):
 * the front-camera video is displayed UNMIRRORED, and landmark coordinates
 * are used as-is in that same space for the 2D overlay and the 3D placement.
 * Nothing flips x anywhere, so the grillz cannot track to the mirror image
 * of the mouth. (A selfie-mirror display would need the flip applied to the
 * video AND the overlay together; that is a later UX decision, not a fit
 * change.)
 *
 * Landmark indices are the canonical MediaPipe FaceMesh ones. They must be
 * confirmed visually (draw the contour on a test clip and check it hugs the
 * lips) before fitting anything to them — do not trust this list blind.
 */

/** MediaPipe FaceMesh landmark indices the fit uses. */
export const LM = {
  /** Mouth corners. */
  mouthLeft: 61,
  mouthRight: 291,
  /** Upper-lip centre / lower-lip centre. */
  upperLip: 13,
  lowerLip: 14,
  /** Nose tip (head-turn cross-check). */
  noseTip: 1,
  /** Face sides (head-turn cross-check). */
  faceLeft: 234,
  faceRight: 454,
} as const;

/**
 * The inner-lip contour (MediaPipe FaceMesh `FACEMESH_LIPS` inner loop),
 * in loop order — used by the debug landmark overlay (§0) to check the
 * contour hugs the lips before any fit constant is trusted.
 */
export const INNER_LIP_CONTOUR = [
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95,
] as const;

export type Landmark = { x: number; y: number; z: number };

/** Mouth geometry in video pixels, from one frame of landmarks. */
export type MouthGeometry = {
  /** Centre of the lip opening, video px. */
  centreX: number;
  centreY: number;
  /**
   * The bite line, video px — where the upper and lower teeth meet when
   * closed. The piece origin IS the bite line, so the piece is positioned
   * here, not at the lip-opening centre (FIX_PLAN §1.3 step 3): upper
   * crowns (~9.6 mm) are taller than lower crowns (~7 mm), so the bite
   * line sits below the opening centre by BITE_FRACTION of the gap.
   */
  biteY: number;
  /** Corner-to-corner mouth width, video px. */
  widthPx: number;
  /** Roll of the 61→291 line, radians, in screen space (y down, so a head
   * tilt to the viewer's right is positive). */
  rollRad: number;
  /** 13–14 gap, video px — the raw mouth-open signal. */
  gapPx: number;
};

export function mouthGeometry(landmarks: readonly Landmark[], videoWidth: number, videoHeight: number): MouthGeometry {
  const px = (index: number) => ({
    x: landmarks[index].x * videoWidth,
    y: landmarks[index].y * videoHeight,
  });
  const left = px(LM.mouthLeft);
  const right = px(LM.mouthRight);
  const upper = px(LM.upperLip);
  const lower = px(LM.lowerLip);
  const gapPx = Math.hypot(lower.x - upper.x, lower.y - upper.y);
  return {
    centreX: (left.x + right.x) / 2,
    centreY: (upper.y + lower.y) / 2,
    biteY: upper.y + TRYON_TUNING.biteFraction * gapPx,
    widthPx: Math.hypot(right.x - left.x, right.y - left.y),
    rollRad: Math.atan2(right.y - left.y, right.x - left.x),
    gapPx,
  };
}

/**
 * Normalised mouth-open, 0 closed to 1 open. The constants are NOT in this
 * file: they must be derived from the test clips and recorded (SPIKE_PLAN
 * §5.3) — closed-gap and open-gap measured on the test face. Callers pass
 * them in; the defaults below are starting values only, tuned from clips.
 */
export function normaliseOpen(gapPx: number, closedGapPx: number, openGapPx: number): number {
  if (openGapPx <= closedGapPx) return gapPx > closedGapPx ? 1 : 0;
  return Math.min(1, Math.max(0, (gapPx - closedGapPx) / (openGapPx - closedGapPx)));
}

/** `jawOpen` blendshape score (0–1) for a frame, or null when absent. */
export function blendshapeJawOpen(categories: readonly { categoryName: string; score: number }[] | undefined): number | null {
  if (!categories) return null;
  const found = categories.find((category) => category.categoryName === 'jawOpen');
  return found ? found.score : null;
}

/**
 * `mouthSmileLeft` / `mouthSmileRight` blendshape scores (0–1) for a frame,
 * or null each when absent. A cross-check for the smile gate (FIX_PLAN §2.3):
 * logged in the readout so the retest can see whether they separate a smile
 * from talking/yawning — they are NOT the gate this round.
 */
export function blendshapeSmile(categories: readonly { categoryName: string; score: number }[] | undefined): {
  left: number | null;
  right: number | null;
} {
  if (!categories) return { left: null, right: null };
  const score = (name: string) => categories.find((category) => category.categoryName === name)?.score ?? null;
  return { left: score('mouthSmileLeft'), right: score('mouthSmileRight') };
}

/**
 * Head pose from a facial transformation matrix (MediaPipe
 * `facialTransformationMatrixes[0].data`: a 4x4 column-major matrix from
 * canonical face coordinates to the detected face). Extracted as ZYX Euler
 * angles — the order that matches MediaPipe's conventions — in radians.
 *
 * Sign note: this is the one place the spike cannot verify without a phone.
 * The yaw/pitch signs assume the matrix maps the canonical face (x to the
 * subject's right, y up, z out of the face) into image space without an
 * extra mirror, because the video is displayed unmirrored. If the head-turn
 * clip (P1.3) shows the grillz turning the WRONG way, flip the sign of the
 * offending angle here — one line, not a redesign. The hide-past-30° gate
 * uses |yaw|, so it is correct whichever way the sign falls.
 */
export function eulerFromMatrix(data: ArrayLike<number>): { yaw: number; pitch: number; roll: number } {
  // Column-major 3x3 rotation part, de-scaled (the matrix carries a uniform
  // scale from canonical metres to image space; the angles don't need it).
  const m00 = data[0];
  const m10 = data[1];
  const m20 = data[2];
  const m21 = data[6];
  const m22 = data[10];
  const sx = Math.hypot(m00, m10, m20) || 1;
  const sy = Math.hypot(data[4], data[5], m21) || 1;
  const sz = Math.hypot(data[8], data[9], m22) || 1;
  const r00 = m00 / sx;
  const r10 = m10 / sx;
  const r20 = m20 / sx;
  const r21 = m21 / sy;
  const r22 = m22 / sz;
  // ZYX Euler for R = Rz(roll) · Ry(yaw) · Rx(pitch) — the same composition
  // three.js builds for Euler order 'ZYX' (verified numerically against the
  // installed three: setFromRotationMatrix(R, 'ZYX') recovers these angles),
  // so they assign straight onto a group with rotation.order = 'ZYX'.
  const yaw = Math.atan2(-r20, Math.hypot(r21, r22));
  const pitch = Math.atan2(r21, r22);
  const roll = Math.atan2(r10, r00);
  return { yaw, pitch, roll };
}

/** Head-turn direction from landmarks alone, as a cross-check on the matrix
 * yaw: +1 when the nose has shifted toward screen-right relative to the
 * face centre (face turned toward screen-right), -1 the other way, 0 when
 * the face is near-frontal. Sign only — the magnitude is not a yaw angle. */
export function landmarkTurnSign(landmarks: readonly Landmark[]): -1 | 0 | 1 {
  const noseX = landmarks[LM.noseTip].x;
  const centreX = (landmarks[LM.faceLeft].x + landmarks[LM.faceRight].x) / 2;
  const halfWidth = Math.abs(landmarks[LM.faceRight].x - landmarks[LM.faceLeft].x) / 2 || 1;
  const shift = (noseX - centreX) / halfWidth;
  if (shift > 0.08) return 1;
  if (shift < -0.08) return -1;
  return 0;
}

/** Tuning constants (FIX_PLAN §1–§2). Every value here is a STARTING value:
 * the §0 calibration session on Haleem's face sets the finals, which are
 * recorded in SPIKE_REPORT.md — never again as unmeasured defaults. */
export const TRYON_TUNING = {
  /**
   * Smile-gate thresholds (FIX_PLAN §2.3), applied to the SMOOTHED ratio
   * r = gapPx / widthPx. Hysteresis: two thresholds, not one. Show at
   * 0.12, hide at 0.08 — deliberately well above the old trip point
   * (r ≈ 0.055, which provably failed on a closed mouth) and well below a
   * full smile (r ≈ 0.20–0.30). Calibrate both from the §0 session: set
   * showSmileR midway between measured r_closed and r_smile, and
   * hideSmileR = showSmileR − 0.04.
   */
  showSmileR: 0.12,
  hideSmileR: 0.08,
  /** Debounce (FIX_PLAN §2.3): consecutive frames before a gate change. */
  showFrames: 3,
  hideFrames: 5,
  /** Fade timings, ms (FIX_PLAN §2.3): ~180 ms in, ~120 ms out, ease-out. */
  fadeInMs: 180,
  fadeOutMs: 120,
  /** Grillz hide past this head turn (radians, ~30°). */
  maxYawRad: (30 * Math.PI) / 180,
  /** Smoothing alphas (exponential lerp per frame): position, scale, open. */
  alphaPosition: 0.35,
  alphaScale: 0.5,
  alphaOpen: 0.5,
  /**
   * Jaw cap (FIX_PLAN §1.3 step 1): the jaw is driven by the jawOpen
   * blendshape, capped at 0.5, so setJaw never exceeds ≈0.06 rad — a
   * smile's jaw drop is small, and the cap stops the lower row ever
   * floating a full crown below the teeth again.
   */
  jawCap: 0.5,
  /**
   * Width fraction (FIX_PLAN §1.3 step 2): the piece's front-6 width is
   * scaled to this fraction of the 61–291 lip-corner span. The lip corners
   * sit lateral to the canines, so the full span overstates the 6-tooth
   * design; 0.85 is the starting value, calibrated in the session (step
   * 0.05 per screenshot) so the gold span lands on the TEETH span — the
   * outer edges of the visible front teeth, not the lip corners.
   */
  widthFraction: 0.85,
  /**
   * Bite fraction (FIX_PLAN §1.3 step 3): biteY = upper.y +
   * biteFraction × gapPx. 0.55 is the starting value (upper crowns taller
   * than lower crowns), tuned in the session.
   */
  biteFraction: 0.55,
  /** Starting normalisation for the 13–14 gap (video px at 720p, scaled by
   * mouth width at runtime — see normaliseOpenScaled). Measured on the test
   * face; these are placeholders until the clips are measured. */
  closedGapPx: 2,
  openGapPx: 30,
} as const;

/**
 * Mouth-open normalised against gaps expressed as a FRACTION of mouth width,
 * so the same constants hold at any camera resolution / face distance.
 * Closed fraction ~0.02 and open fraction ~0.25 are starting values from
 * the plan's geometry (a 13–14 gap of ~2px closed / ~30px open on a ~120px
 * mouth at 720p); the report records the measured finals.
 */
export function normaliseOpenScaled(gapPx: number, widthPx: number, closedFraction = 0.02, openFraction = 0.25): number {
  if (widthPx <= 0) return 0;
  return normaliseOpen(gapPx / widthPx, closedFraction, openFraction);
}

/** Exponential lerp toward a target: the spike's smoothing (SPIKE_PLAN §5.4). */
export function lerpTowards(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
}

/**
 * The smile-gate signal (FIX_PLAN §2.3): r = gapPx / widthPx, the 13–14
 * distance ÷ the 61–291 distance. Lips together → small r; smile with teeth
 * showing → large r. A ratio, so it holds as the face leans in/out.
 */
export function smileRatio(gapPx: number, widthPx: number): number {
  if (widthPx <= 0) return 0;
  return gapPx / widthPx;
}

/**
 * The smile-gate state machine (FIX_PLAN §2.3), replacing the old bare
 * `shouldShowGrillz` boolean. Haleem's rule: the grillz stay hidden until
 * he smiles — they appear only when the mouth is open and teeth are
 * showing. No segmentation, no lip clipping: gating IS the occlusion
 * behaviour for this round.
 *
 * - `hidden → fading-in`: only after `showFrames` consecutive frames with
 *   smoothed r ≥ showSmileR (and face present, yaw within the gate).
 * - `visible → fading-out`: only after `hideFrames` consecutive frames
 *   with smoothed r ≤ hideSmileR (or face lost / turned too far). The
 *   longer hide delay is deliberate: while talking, the mouth closes
 *   briefly between words, and the grillz must ride through those
 *   closures instead of blinking on every syllable.
 * - `fading-in` / `fading-out` are real states with the `fadeInMs` /
 *   `fadeOutMs` timings; the canvas fades the canvas element's CSS opacity
 *   over them and only sets `group.visible = false` once fading-out
 *   completes. The yaw gate stays: |yaw| ≤ 30° must pass alongside the
 *   smile gate (both must pass).
 */
export type GrillzGateState = 'hidden' | 'fading-in' | 'visible' | 'fading-out';

export type SmileGate = {
  state: GrillzGateState;
  /** Consecutive frames meeting the show condition (while hidden). */
  showCount: number;
  /** Consecutive frames meeting the hide condition (while visible). */
  hideCount: number;
  /** performance.now() ms when the current fade started. */
  transitionAtMs: number;
};

export const initialSmileGate: SmileGate = { state: 'hidden', showCount: 0, hideCount: 0, transitionAtMs: 0 };

export function updateSmileGate(
  gate: SmileGate,
  input: {
    r: number;
    facePresent: boolean;
    yawOk: boolean;
    nowMs: number;
    /**
     * Teeth confirmation from the segmenter (teethFit.ts). Optional and
     * fail-open: while the segmenter is loading or unavailable
     * (`known: false`), the gate behaves exactly as before — the mask
     * can only confirm, never block on its own absence. Once known,
     * grillz show only while teeth were recently seen, and hide when
     * the mask empties even if the lip-gap ratio lags (the mask is a
     * direct teeth signal; r is only a proxy for it).
     */
    teeth?: { known: boolean; present: boolean };
  },
  tuning: Pick<typeof TRYON_TUNING, 'showSmileR' | 'hideSmileR' | 'showFrames' | 'hideFrames' | 'fadeInMs' | 'fadeOutMs'> = TRYON_TUNING,
): SmileGate {
  const teethKnown = input.teeth?.known ?? false;
  const teethPresent = input.teeth?.present ?? false;
  const showCondition = input.facePresent && input.yawOk && input.r >= tuning.showSmileR && (!teethKnown || teethPresent);
  const hideCondition =
    !input.facePresent || !input.yawOk || input.r <= tuning.hideSmileR || (teethKnown && !teethPresent);
  switch (gate.state) {
    case 'hidden': {
      const showCount = showCondition ? gate.showCount + 1 : 0;
      if (showCount >= tuning.showFrames) {
        return { state: 'fading-in', showCount: 0, hideCount: 0, transitionAtMs: input.nowMs };
      }
      return { ...gate, showCount, hideCount: 0 };
    }
    case 'fading-in': {
      if (input.nowMs - gate.transitionAtMs >= tuning.fadeInMs) {
        return { state: 'visible', showCount: 0, hideCount: 0, transitionAtMs: gate.transitionAtMs };
      }
      return gate;
    }
    case 'visible': {
      const hideCount = hideCondition ? gate.hideCount + 1 : 0;
      if (hideCount >= tuning.hideFrames) {
        return { state: 'fading-out', showCount: 0, hideCount: 0, transitionAtMs: input.nowMs };
      }
      return { ...gate, showCount: 0, hideCount };
    }
    case 'fading-out': {
      if (input.nowMs - gate.transitionAtMs >= tuning.fadeOutMs) {
        return { state: 'hidden', showCount: 0, hideCount: 0, transitionAtMs: gate.transitionAtMs };
      }
      return gate;
    }
  }
}

/** Scale for the piece wrapper: mouth width (screen px) over the measured
 * front-6 width of the dressed piece (scene units). No magic numbers — the
 * piece width is measured from the built piece, not assumed. */
export function fitScale(mouthWidthPx: number, pieceFront6Width: number): number {
  if (!pieceFront6Width || pieceFront6Width <= 0) return 1;
  return mouthWidthPx / pieceFront6Width;
}

/**
 * Map a point in video pixels onto the element that displays the video with
 * `object-fit: cover`. The video is scaled to cover the element and cropped
 * on the long side; this is the same crop the user sees.
 */
export function coverMap(
  x: number,
  y: number,
  videoWidth: number,
  videoHeight: number,
  elementWidth: number,
  elementHeight: number,
): { x: number; y: number; scale: number } {
  const scale = Math.max(elementWidth / videoWidth, elementHeight / videoHeight);
  return {
    x: x * scale + (elementWidth - videoWidth * scale) / 2,
    y: y * scale + (elementHeight - videoHeight * scale) / 2,
    scale,
  };
}

/** In-app-browser detection (SPIKE_PLAN §5.5). For messaging only — the
 * camera attempt is still made and its real outcome recorded, never assumed
 * from the UA string. */
export type InAppBrowser = 'instagram' | 'tiktok' | 'facebook' | 'other';
export function detectInAppBrowser(userAgent: string): InAppBrowser | null {
  if (/Instagram/i.test(userAgent)) return 'instagram';
  if (/musical_ly|BytedanceWebview/i.test(userAgent)) return 'tiktok';
  if (/FBAN|FBAV|FB_IAB/i.test(userAgent)) return 'facebook';
  if (/MicroMessenger|LinkedInApp/i.test(userAgent)) return 'other';
  return null;
}

/** The exact menu path out of the detected in-app browser, iOS (SPIKE_PLAN
 * §7.4). Wording varies by app version; the phone test (Proof 2) confirms
 * the label on the day. */
export const IN_APP_EXIT_PATH: Record<Exclude<InAppBrowser, 'other'>, string> = {
  instagram: 'Tap ••• (top right) → Open in Safari',
  tiktok: 'Tap ••• → Open in browser',
  facebook: 'Tap ••• → Open in Safari',
};
