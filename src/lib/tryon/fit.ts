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

export type Landmark = { x: number; y: number; z: number };

/** Mouth geometry in video pixels, from one frame of landmarks. */
export type MouthGeometry = {
  /** Centre of the lip opening, video px. */
  centreX: number;
  centreY: number;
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
  return {
    centreX: (left.x + right.x) / 2,
    centreY: (upper.y + lower.y) / 2,
    widthPx: Math.hypot(right.x - left.x, right.y - left.y),
    rollRad: Math.atan2(right.y - left.y, right.x - left.x),
    gapPx: Math.hypot(lower.x - upper.x, lower.y - upper.y),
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

/** Tuning constants, with the plan's starting values (SPIKE_PLAN §5.4).
 * Final values are recorded in SPIKE_REPORT.md after the phone clips. */
export const TRYON_TUNING = {
  /** Grillz hide while open01 is below this. */
  hideOpenThreshold: 0.15,
  /** Grillz hide past this head turn (radians, ~30°). */
  maxYawRad: (30 * Math.PI) / 180,
  /** Smoothing alphas (exponential lerp per frame): position, scale, open. */
  alphaPosition: 0.35,
  alphaScale: 0.5,
  alphaOpen: 0.5,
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

/** Whether the grillz show this frame: face present, mouth open enough, head
 * not turned too far. Anything else hides them — never let them float beside
 * the face or sit on closed lips (SPIKE_PLAN §5.4, §6.5). */
export function shouldShowGrillz(facePresent: boolean, open01: number, yawRad: number, hideOpenThreshold = TRYON_TUNING.hideOpenThreshold, maxYawRad = TRYON_TUNING.maxYawRad): boolean {
  return facePresent && open01 >= hideOpenThreshold && Math.abs(yawRad) <= maxYawRad;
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
