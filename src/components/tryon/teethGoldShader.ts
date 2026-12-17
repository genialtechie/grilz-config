/**
 * The teeth-gold shader (SNAP_REF build, Dec 17 2026; ROUND 2 after
 * Haleem's phone test of 466ff77 the same morning: "this route might
 * have some potential but we're still not there yet… it still looks
 * trash"). One screen-space quad over the mouth; every fragment reads
 * the LIVE video pixel under it and decides, per pixel, per frame:
 *
 *   mask = inside the inner-lip polygon (soft edge, dilated)
 *        x the segmenter prior (blurred teeth probability, lips veto,
 *          motion-compensated; reaches up to the gumline AND down to
 *          the lower row, each with its own guards)
 *        x colour (not pink — lip / gum / tongue — and not dark
 *          cavity), against the calibration the segmenter's own
 *          labels gave; a second, pinker tier for tooth tops in dim
 *          warm light, only where the model itself is sure
 *        x the front-teeth window (the design is 6 top + 6 bottom)
 *
 * What his Dec 17 recording showed, and what round 2 changed:
 *
 * 1. GLOWING ORANGE. Mean gold on his phone measured RGB ≈
 *    (0.78, 0.57, 0.25) while his teeth's white in that room is luma
 *    0.72 — the gold's red channel was BRIGHTER than his teeth, at
 *    24k saturation, lit by an imaginary neutral studio. Real 10K in
 *    a dim warm room is desaturated, darker on average than the teeth
 *    it covers, and tinted by the room. So: palette desaturated,
 *    overall level tied to uLRef with real slope (a dim room dims
 *    the gold), room-light tint from the calibration (uTint), and
 *    the brightness budget moved into ONE highlight band — the rest
 *    of the cap reflects the dark room, which is what metal does.
 * 2. BLOBBY, NO PER-TOOTH READ. Highlights were per-tooth blotches
 *    from the luminance gradient. The normal now comes from the row
 *    profile and the arch only (luminance gradient at a whisper), so
 *    the highlight is one continuous band along the row; per-tooth
 *    legibility comes from the cuts, which now require the dark
 *    column to persist vertically (kills the mid-front-tooth notch,
 *    which is dark only near the biting edge) and darken to deep
 *    brown, not black.
 * 3. BOTTOM ROW MISSING. On his frames the colour test already said
 *    "tooth" on the lower teeth; the prior said no (the model labels
 *    the upper arch, and the lower row sits beyond the prior's
 *    spread). The prior now also reaches DOWNWARD in the lower part
 *    of the mouth — the mirror of the gumline reach — but the lower
 *    lip's highlights pass the colour test, so the downward reach
 *    carries extra guards the upward one does not need. NOTE: the
 *    lips veto in the lower mouth is RELAXED, not stricter — the
 *    model labels the lower teeth as lips, so a strict veto deletes
 *    the row (see priorSoft). What actually guards the reach: an
 *    openness gate (only really-open mouths; FIX ROUND after Opus
 *    review of c789a0a raised it so talking poses get zero reach),
 *    an along fade (reach only at along ≳ 0.85, the lower-teeth
 *    band — tongue-zone pixels cannot paint from the reach), a
 *    cavity-above structure test, a smaller polygon dilation, and
 *    a hard fade below the lower-lip centre line (landmark 14),
 *    where lip highlights live and lower teeth do not.
 * 4. PATCHY EDGES / WHITE TOOTH TOPS. In dim warm light his tooth
 *    tops are pinker than the pink cut (measured pinkness 0.09–0.10
 *    vs cut 0.085; gum 0.13–0.17 and darker), so the mask stopped
 *    halfway down the front teeth. The pinker tier above covers
 *    them; the mask floor no longer multiplies by itself, so inside
 *    the mask the gold is solid instead of a wash over white tooth.
 *
 * All positions are in VIDEO pixels. Colour arithmetic is in display
 * (sRGB) space on the raw video texture, and the output is written
 * straight to the canvas — no tone mapping, no colour-space chunk.
 * Inside the mouth opening (the "patch") the shader also draws the
 * video pixel itself, feathered out at the lips, so gold and teeth
 * come from one frame and cannot slide against each other.
 */

export const TEETH_GOLD_VERTEX = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const TEETH_GOLD_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uVideo;
uniform sampler2D uPrior;
uniform vec2 uPoly[21];
uniform vec2 uVideoSize;
uniform vec2 uStageSize;
uniform float uCoverScale;
uniform vec2 uCoverOffset;
uniform float uDpr;
// Colour calibration (teethGold.ts).
uniform float uLRef;
uniform float uPinkT;
uniform float uChromaOn;
uniform vec3 uTint;
// Prior: strength by age, and the motion since the segmented frame.
uniform float uPriorOn;
uniform vec2 uP13;
uniform vec2 uP14;
uniform vec2 uD13;
uniform vec2 uD14;
// Mouth frame: centre, unit axis along the lip corners, half inner width.
uniform vec2 uCentre;
uniform vec2 uAxis;
uniform float uHalf;
uniform float uYaw;
// Debug: 1 = show the mask as flat green (the reference's own look);
// 2 = show the mask's parts (R prior, G colour, B polygon edge);
// 3 = the raw model output (R teeth probability, G lips probability).
uniform float uDebugMask;
// Fade-in of the gold after the first prior with teeth arrives (0-1).
uniform float uFade;

vec3 vid(vec2 p) {
  return texture2D(uVideo, vec2(p.x / uVideoSize.x, 1.0 - p.y / uVideoSize.y)).rgb;
}
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float pinkOf(vec3 c) { return ((c.r - c.g) - 0.5 * (c.g - c.b)) / (c.r + c.g + c.b + 0.06); }

// Where the pixel sits between the lip centres: 0 at the upper lip's
// centre (landmark 13), 1 at the lower's (14). The mask's upper/lower
// asymmetry (gumline reach vs lower-row guards) keys off this.
float alongMouth(vec2 p) {
  vec2 lipAxis = uP14 - uP13;
  return dot(p - uP13, lipAxis) / max(dot(lipAxis, lipAxis), 1.0);
}

// Prior lookup, motion-compensated: upper teeth ride with the upper lip
// (landmark 13), lower teeth with the lower lip (14); in between, blend.
vec2 priorAt(vec2 p) {
  vec2 ax = uP14 - uP13;
  float t = clamp(dot(p - uP13, ax) / max(dot(ax, ax), 1.0), 0.0, 1.0);
  vec2 q = p - mix(uD13, uD14, t);
  return texture2D(uPrior, q / uVideoSize).rg;
}
float priorLite(vec2 p) {
  vec2 c = priorAt(p);
  return smoothstep(0.10, 0.40, c.r) * (1.0 - smoothstep(0.55, 0.90, c.g));
}
// The prior, spread wide (two rings, out to ~14% of the mouth width)
// and thresholded low. The prior only has to say "teeth are around
// here" — the colour test draws the actual edge, and the lips veto
// still removes anything the model calls lip.
float priorSoft(vec2 p) {
  float r = max(1.5, uHalf * 0.07);
  vec2 c = priorAt(p);
  float near = priorAt(p + vec2(r, 0.0)).r + priorAt(p - vec2(r, 0.0)).r
    + priorAt(p + vec2(0.0, r)).r + priorAt(p - vec2(0.0, r)).r;
  float far = priorAt(p + vec2(2.0 * r, 0.0)).r + priorAt(p - vec2(2.0 * r, 0.0)).r
    + priorAt(p + vec2(0.0, 2.0 * r)).r + priorAt(p - vec2(0.0, 2.0 * r)).r;
  float t = c.r * 0.30 + 0.10 * near + 0.075 * far;
  // Reach to the gumline (fix round) and, ROUND 2, to the lower row.
  // The model's teeth label covers the middle of the upper arch: over
  // the front teeth's tops it says neither teeth nor lips, and on
  // Haleem's Dec 17 frames it does not label the lower teeth at all
  // (the colour test does — mask=parts showed them cyan: colour yes,
  // prior no). So a pixel in the UPPER part of the mouth also counts
  // teeth the model saw further BELOW it, and a pixel in the LOWER
  // part also counts teeth it saw further ABOVE it, each out to ~16%
  // of the mouth width, each only as far as the colour test is
  // trusted. The downward reach is the dangerous one — the lower
  // lip's highlights pass the colour test. The lips veto here does
  // NOT separate "lower teeth the model missed" from "lower lip":
  // it RELAXES in the lower mouth (vetoLo 0.55 -> 0.93 below),
  // because the model labels the lower teeth as lips. The guards
  // are the openness gate + along fade below, the cavity-above
  // structure test and smaller polygon dilation in main(), and the
  // fade near the lower-lip centre line.
  float along = alongMouth(p);
  vec2 lipAxis = uP14 - uP13;
  vec2 dn = lipAxis / max(length(lipAxis), 1.0);
  // Reach distance scales with how open the mouth is: wide open, the
  // lower row sits a full mouth-gap below the labelled upper arch, far
  // beyond a fixed fraction of the mouth width (measured on Haleem's
  // wide-open frame, where a fixed reach still left the lower row bare).
  float gap = length(lipAxis);
  float reach1 = max(3.0 * r, 0.30 * gap);
  float reach2 = max(4.5 * r, 0.52 * gap);
  float upper = (1.0 - smoothstep(0.35, 0.60, along)) * uChromaOn;
  if (upper > 0.0) {
    t += 0.12 * upper * (priorAt(p + dn * reach1).r + priorAt(p + dn * reach2).r);
  }
  // Openness gate: in a smile the rows overlap and the downward
  // reach paints the lower lip's corners; in a talking pose it
  // spilled onto tongue and lip (both seen on Haleem's frames). The
  // lower row only paints when the mouth is really open — which is
  // where he reported it missing. gap/width on his frames: smile
  // 0.28, talking 0.52, wide open 0.61.
  // FIX ROUND (Opus review of c789a0a): the gate was
  // smoothstep(0.50, 0.60, ...), i.e. 10-20% OPEN at talking
  // openness 0.52 — scaling the reach, the veto relaxation and (via
  // prior) the pinker tier in exactly the pose it protects. Raised
  // to smoothstep(0.56, 0.64, ...): talking gets zero reach, wide
  // open (0.61) keeps ~72%. And the reach now also requires the
  // pixel to sit in the lower-teeth band, along ≳ 0.85 (fade in
  // 0.85-1.0; lower teeth sit at along ~0.9 talking, ~1.2 wide
  // open, tongue surface mostly < 0.85), so tongue-zone pixels
  // cannot paint from the reach regardless of gate. Fail-closed:
  // no gold on tongue/lip in talking, lower row white there.
  float openGate = smoothstep(0.56, 0.64, gap / max(2.0 * uHalf, 1.0));
  float lower = smoothstep(0.85, 1.00, along) * uChromaOn * openGate;
  if (lower > 0.0) {
    // The labelled upper arch is most of a mouth-gap above the lower
    // teeth when the mouth is wide open — farther than the gumline
    // reach ever needs to look.
    // Aim the taps AT the labelled arch (along ~0.15-0.30), wherever
    // the pixel sits: fixed fractions of the gap undershot it on the
    // wide-open frame, where the lower teeth sit at along > 1.
    vec2 side = vec2(-dn.y, dn.x) * uHalf * 0.14;
    t += 0.13 * lower * (priorAt(p - dn * max(reach1, (along - 0.30) * gap)).r
      + priorAt(p - dn * max(reach2, (along - 0.15) * gap)).r
      + priorAt(p + side - dn * max(reach1, (along - 0.22) * gap)).r
      + priorAt(p - side - dn * max(reach1, (along - 0.22) * gap)).r);
  }
  // ROUND 2 iter 4: the veto RELAXES in the lower mouth, it does not
  // tighten. Raw-prior frame of Haleem wide open: the model labels the
  // whole lower strip — lower teeth included — as lips (green ring),
  // so a strict veto deletes exactly the row we are trying to reach.
  // What separates lower teeth from the lower lip's highlight is not
  // the model; it is structure (cavity above, see main) plus colour,
  // polygon and the along guard.
  float vetoLo = mix(0.55, 0.93, lower);
  float vetoHi = mix(0.90, 1.02, lower);
  return smoothstep(0.05, 0.25, t) * (1.0 - smoothstep(vetoLo, vetoHi, c.g));
}

// Colour half of the mask: not pink, not cavity. ROUND 2: the dark
// threshold drops (corner and lower teeth sit in shadow; the pink
// test and the prior still guard the cavity and tongue).
float teethColour(vec3 c) {
  float chroma = 1.0 - smoothstep(uPinkT - 0.013, uPinkT + 0.013, pinkOf(c));
  chroma = mix(1.0, chroma, uChromaOn);
  return chroma * smoothstep(uLRef * 0.24, uLRef * 0.40, luma(c));
}

// ROUND 2 — the pinker tier for teeth in dim warm light. Measured on
// Haleem's Dec 17 frames: front-tooth tops pinkness 0.09-0.10, lower
// teeth 0.076-0.087, against pink cuts of 0.063-0.085 — the strict
// tier alone stopped the gold halfway down his front teeth and never
// reached the lower row. Gum (0.13-0.17), tongue (0.14-0.19) and the
// lower lip's highlight (0.11-0.14, and dark) sit above this tier's
// pink ceiling or below its brightness floor. The tier only counts
// where the prior already says teeth are here, so colour never
// relaxes on its own: a bright lip highlight still has to pass the
// prior's lips veto, the polygon and the lower-lip guard.
float teethColourRelaxed(vec3 c, float prior, vec2 rawPrior, float along, float strictNear) {
  float lowerBlend = smoothstep(0.40, 0.65, along);
  float pinkOk = 1.0 - smoothstep(uPinkT + 0.024, uPinkT + 0.042, pinkOf(c));
  float bright = smoothstep(uLRef * mix(0.52, 0.38, lowerBlend), uLRef * mix(0.68, 0.50, lowerBlend), luma(c));
  // Upper mouth: skin and lip highlights are pinker-tier bright too
  // (iter 2 spilled gold onto his upper lip), so there the tier needs
  // the model itself, or a strict-tier tooth right next to the pixel.
  // Lower mouth: the model never labels the lower teeth, so there the
  // prior's downward reach is the guard, with the lips veto inside it.
  // FIX ROUND: that guard was the reach vouching for itself
  // (smoothstep(0.30, 0.60, prior) alone). It now also requires the
  // lower-teeth band, along ≳ 0.85, matching priorSoft — a bright
  // tongue/lip highlight in the tongue zone cannot use the pinker
  // tier even if base prior taps put it over 0.30.
  float modelSure = smoothstep(0.25, 0.50, rawPrior.r) * (1.0 - smoothstep(0.35, 0.60, rawPrior.g));
  float guard = mix(max(modelSure, strictNear),
    smoothstep(0.30, 0.60, prior) * smoothstep(0.85, 1.00, along), lowerBlend);
  return pinkOk * bright * guard * uChromaOn;
}

// Signed distance to the inner-lip polygon, video px (+ inside).
float polySigned(vec2 p) {
  float d = 1.0e9;
  bool inside = false;
  for (int i = 0; i < 20; i++) {
    vec2 a = uPoly[i];
    vec2 b = uPoly[i + 1];
    vec2 e = b - a;
    vec2 w = p - a;
    vec2 q = w - e * clamp(dot(w, e) / max(dot(e, e), 1.0e-6), 0.0, 1.0);
    d = min(d, dot(q, q));
    if ((a.y > p.y) != (b.y > p.y)) {
      float xi = e.x * (p.y - a.y) / e.y + a.x;
      if (p.x < xi) inside = !inside;
    }
  }
  return inside ? sqrt(d) : -sqrt(d);
}

void main() {
  if (uPriorOn <= 0.0 || uLRef <= 0.0) discard;
  vec2 stagePx = vec2(gl_FragCoord.x / uDpr, uStageSize.y - gl_FragCoord.y / uDpr);
  vec2 p = (stagePx - uCoverOffset) / uCoverScale;
  float pw = uHalf * 2.0;
  // Mouth frame: along the lip corners, and across them (towards the chin).
  vec2 ax = uAxis;
  vec2 dn = vec2(-uAxis.y, uAxis.x);
  float along = alongMouth(p);

  // Lip edge: the polygon, dilated so the colour test — not the 20-point
  // contour — draws the real tooth / lip and tooth / gum line. The
  // dilation grows with colour trust in the UPPER mouth (the contour
  // cuts below the gumline on a big smile); ROUND 2 it stays small in
  // the lower mouth, where the lower lip's highlights pass the colour
  // test and the polygon is one of the guards keeping gold off them.
  float sd = polySigned(p);
  float lowerMouth = smoothstep(0.45, 0.75, along);
  float grow = mix(mix(0.07, 0.12, uChromaOn), mix(0.045, 0.11, uChromaOn), lowerMouth) * pw;
  float edge = smoothstep(-grow - 1.0, -grow + 1.0, sd);
  // ROUND 2 lower-lip guard: fade the mask out well below the
  // lower-lip centre line. Measured (mask=parts B channel): wide
  // open, Haleem's lower teeth sit at along ~1.2 — past landmark 14,
  // because the lip is pulled down off them — so the fade starts at
  // 1.22, on the lip body below the teeth. The cavity-above structure
  // guard below is the primary lip protection; this is the backstop.
  float lowerGuard = 1.0 - smoothstep(1.22, 1.38, along);
  // The PATCH: the mouth opening plus a feathered margin. Inside it this
  // shader draws the video pixel itself under the gold, so the gold and
  // the teeth it sits on are always the SAME video frame.
  float inPatch = smoothstep(-0.16 * pw, -0.08 * pw, sd);
  if (inPatch <= 0.0) discard;
  float prior = priorSoft(p);

  // Front-teeth window along the mouth axis (6 top + 6 bottom).
  // ROUND 2: widened — on Haleem's frames the corner teeth stayed
  // white while the centre went gold, which read as a blob.
  float xs = dot(p - uCentre, ax) / max(uHalf, 1.0);
  float window = 1.0 - smoothstep(0.86, 0.99, abs(xs));

  vec3 c0 = vid(p);
  // Denoised colour for the classification (ROUND 2: wider, so the
  // mask edge does not speckle on compressed dim video).
  float db = max(1.2, pw / 95.0);
  vec3 cs = c0 * 0.34 + 0.165 * (vid(p + ax * db) + vid(p - ax * db)
    + vid(p + dn * db) + vid(p - dn * db));

  float strictNear = 0.0;
  for (int i = 1; i <= 3; i++) {
    strictNear = max(strictNear, teethColour(vid(p + dn * pw * 0.032 * float(i))));
    strictNear = max(strictNear, teethColour(vid(p - dn * pw * 0.032 * float(i))));
  }
  float colourOk = max(teethColour(cs), teethColourRelaxed(cs, prior, priorAt(p), along, strictNear));
  // Lower-row structure guard: a lower tooth has mouth cavity (dark or
  // tongue-pink) above it; the lower lip's wet highlight has the lower
  // teeth themselves above it — bright and not pink. That, not the
  // model's lips label (which covers both), is what keeps gold off
  // the lip while letting the downward reach paint the row.
  float gapPx = length(uP14 - uP13);
  float cavityAbove = 0.0;
  for (int i = 1; i <= 2; i++) {
    vec3 above = vid(p - dn * max(gapPx * (0.10 + 0.09 * float(i)), pw * 0.035 * float(i)));
    float dark = 1.0 - smoothstep(uLRef * 0.35, uLRef * 0.58, luma(above));
    float tongue = smoothstep(uPinkT + 0.03, uPinkT + 0.09, pinkOf(above));
    cavityAbove = max(cavityAbove, max(dark, tongue));
  }
  float lowerStruct = mix(1.0, cavityAbove, smoothstep(0.50, 0.72, along) * uChromaOn);
  float windowLower = 1.0 - smoothstep(0.58, 0.78, abs(xs));
  float windowEff = mix(window, min(window, windowLower), smoothstep(0.50, 0.72, along));
  // Spatial smoothing of the two noisy factors: on dim compressed
  // video the raw colour edge is a mountain range, and a solid mask
  // prints it. Averaging the neighbours rounds the cap edge the way
  // a cast cap's edge actually looks.
  float mb2 = max(1.5, pw / 55.0);
  float colourSmooth = colourOk * 0.5 + 0.125 * (
    max(teethColour(vid(p + ax * mb2)), teethColourRelaxed(vid(p + ax * mb2), prior, priorAt(p), along, strictNear))
    + max(teethColour(vid(p - ax * mb2)), teethColourRelaxed(vid(p - ax * mb2), prior, priorAt(p), along, strictNear))
    + max(teethColour(vid(p + dn * mb2)), teethColourRelaxed(vid(p + dn * mb2), prior, priorAt(p), along, strictNear))
    + max(teethColour(vid(p - dn * mb2)), teethColourRelaxed(vid(p - dn * mb2), prior, priorAt(p), along, strictNear)));
  float mask = edge * prior * colourSmooth * windowEff * lowerGuard * lowerStruct * uPriorOn;
  // ROUND 2: solid inside the mask. The old floor multiplied by the
  // mask itself, so half-mask pixels washed gold over white tooth —
  // the patchiness Haleem saw at the edges. Faint values still drop.
  mask = smoothstep(0.08, 0.38, mask) * uFade;
  if (uDebugMask > 2.5) {
    // The raw model output: R = teeth probability, G = lips probability.
    vec2 raw = priorAt(p);
    gl_FragColor = vec4(mix(c0, vec3(raw.r, raw.g, 0.0), 0.85) * inPatch, inPatch);
    return;
  }
  if (uDebugMask > 1.5) {
    // Mask parts, for tuning: R = prior, G = colour, B = along/1.5
    // (where the pixel sits between the lip centres; lower teeth
    // wide open sit past 1.0, which is how round 2 found them).
    gl_FragColor = vec4(mix(c0, vec3(prior, colourOk, clamp(along / 1.5, 0.0, 1.0)), 0.8) * inPatch, inPatch);
    return;
  }
  if (mask <= 0.003) {
    gl_FragColor = vec4(c0 * inPatch, inPatch);
    return;
  }

  if (uDebugMask > 0.5) {
    vec3 green = vec3(0.10, 0.85, 0.25) * (0.35 + 0.65 * luma(c0) / uLRef);
    gl_FragColor = vec4(mix(c0, green, mask) * inPatch, inPatch);
    return;
  }

  // ── Shading (ROUND 2) ──────────────────────────────────────────────
  // Form from smooth sources only: the tooth's place in its row (gum
  // to biting edge), the arch and the yaw. The luminance gradient is
  // down to a whisper — it made per-tooth highlight blotches, and a
  // polished grillz row shows ONE highlight band running along it,
  // with dark reflections above and below. The tooth's own brightness
  // still modulates the level, over a narrow range.
  float inv = 1.0 / uLRef;
  float b = max(1.2, pw / 60.0);  // blur radius
  float g = max(2.5, pw / 30.0);  // gradient / neighbour step
  vec3 cxp = vid(p + ax * g);
  vec3 cxm = vid(p - ax * g);
  vec3 cyp = vid(p + dn * g);
  vec3 cym = vid(p - dn * g);
  float l0 = min(luma(c0) * inv, 1.3);
  float lxp = min((luma(cxp) * 0.5 + 0.25 * (luma(vid(p + ax * g + dn * b)) + luma(vid(p + ax * g - dn * b)))) * inv, 1.3);
  float lxm = min((luma(cxm) * 0.5 + 0.25 * (luma(vid(p - ax * g + dn * b)) + luma(vid(p - ax * g - dn * b)))) * inv, 1.3);
  // Blurred luminance at the pixel (9 taps over radius b).
  float lf = l0 * 0.2
    + 0.125 * (luma(vid(p + ax * b)) + luma(vid(p - ax * b)) + luma(vid(p + dn * b)) + luma(vid(p - dn * b))) * inv
    + 0.075 * (luma(vid(p + (ax + dn) * b)) + luma(vid(p - (ax + dn) * b)) + luma(vid(p + (ax - dn) * b)) + luma(vid(p - (ax - dn) * b))) * inv;
  lf = min(lf, 1.3);

  // Cuts between teeth: a gap is a dark line running ACROSS the mouth
  // axis, so compare the pixel's column with the columns either side.
  // ROUND 2: the dark column must PERSIST vertically — the test runs
  // at three heights and takes the median. A real gap is dark at all
  // three; the mid-front-tooth notch (a natural ridge, dark only near
  // the biting edge) is dark at one, so the median kills it.
  float k = max(1.6, pw / 52.0);
  float cutAt = 0.0;
  float cutLo = 1.0;
  float cutHi = 0.0;
  float cutSum = 0.0;
  for (int i = -1; i <= 1; i++) {
    vec2 q = p + dn * (k * 2.2 * float(i));
    float colC = (min(luma(vid(q)) * inv, 1.3)
      + min(luma(vid(q + dn * k)) * inv, 1.3)
      + min(luma(vid(q - dn * k)) * inv, 1.3)) / 3.0;
    float colL = (luma(vid(q - ax * k)) + luma(vid(q - ax * k + dn * k)) + luma(vid(q - ax * k - dn * k))) * inv / 3.0;
    float colR = (luma(vid(q + ax * k)) + luma(vid(q + ax * k + dn * k)) + luma(vid(q + ax * k - dn * k))) * inv / 3.0;
    float delta = min(colL, colR) - colC;
    cutLo = min(cutLo, delta);
    cutHi = max(cutHi, delta);
    cutSum += delta;
    if (i == 0) cutAt = delta;
  }
  float cutMedian = cutSum - cutLo - cutHi;
  float cut = smoothstep(0.025, 0.13, cutMedian) * (0.35 + 0.65 * smoothstep(0.02, 0.14, cutAt));

  // Row profile: how much tooth is above and below this pixel (colour
  // test, stopping at the first miss). +1 at the gum side of an upper
  // tooth's face, -1 at its biting edge; mirrored for the lower row.
  float st = pw * 0.028;
  float above = 0.0;
  float below = 0.0;
  // Averaged over three columns: a single column's row profile jumps
  // tooth to tooth and made the highlight band wavy (round 2, iter 1).
  for (int j = -1; j <= 1; j++) {
    vec2 q = p + ax * (g * 0.9 * float(j));
    float accA = 1.0;
    float accB = 1.0;
    for (int i = 1; i <= 4; i++) {
      accA *= teethColour(vid(q - dn * st * float(i)));
      accB *= teethColour(vid(q + dn * st * float(i)));
      above += accA;
      below += accB;
    }
  }
  above /= 3.0;
  below /= 3.0;
  float row = (below - above) / (above + below + 0.75);

  // Mask at the neighbours (prior x colour, no polygon): for the cap's
  // rounded edge and the contact shadow where gold meets lip and gum.
  float mxp = priorLite(p + ax * g) * teethColour(cxp);
  float mxm = priorLite(p - ax * g) * teethColour(cxm);
  float myp = priorLite(p + dn * g) * teethColour(cyp);
  float mym = priorLite(p - dn * g) * teethColour(cym);
  float mb = (min(1.0, prior * colourOk) + mxp + mxm + myp + mym) * 0.2;

  float gx = (lxp - lxm) * 0.5;
  vec3 n = normalize(vec3(xs * 0.42 + uYaw * 0.45 - gx * 0.18 + 0.10 * (mxp - mxm), -row * 0.30, 1.0));
  float rx = 2.0 * n.z * n.x;
  float up = -2.0 * n.z * n.y;

  // A small room, not a studio: a dim gradient (dark reflections are
  // most of what polished metal shows), ONE strip highlight that runs
  // along the row because it keys off the row profile, and a soft key.
  float env = 0.42 + 0.45 * smoothstep(-0.75, 0.75, up);
  float strip = exp(-pow((up - 0.20) / 0.30, 2.0));
  float key = exp(-(pow((rx + 0.30) / 0.34, 2.0) + pow((up - 0.02) / 0.42, 2.0)));

  // 10K yellow gold in a dim room: desaturated, and on average DARKER
  // than the teeth it covers (round 1's red channel beat his teeth's
  // white — that is the glow he saw). The highlight band is the only
  // part allowed near teeth brightness.
  float body = mix(0.82, 1.0, smoothstep(0.32, 0.95, lf));
  vec3 f0 = vec3(0.92, 0.70, 0.40);   // 10K reflectance, desaturated
  vec3 hot = vec3(1.00, 0.92, 0.78);  // light source seen in gold
  vec3 deep = vec3(0.40, 0.27, 0.12); // gold reflecting the dark room
  float light = env * (0.42 + 0.58 * body) + strip * 0.26 * body + key * 0.14 * body;
  vec3 col = mix(deep, f0, clamp(light, 0.0, 1.0)) * (0.42 + 0.78 * light);
  col += hot * strip * 0.16 * body;
  // Cuts read as deep brown shadow between caps, not black paint.
  col = mix(col, deep * 0.50, 0.72 * cut);
  // Contact shadow at the cap's edge.
  col *= 1.0 - 0.30 * (1.0 - smoothstep(0.35, 0.95, mb));
  // The room's own light: level tied to how bright his teeth are in
  // it, with real slope, and tinted by the room (uTint from the
  // calibration). Dim room, dim gold — never brighter than the scene.
  col *= 0.22 + 0.85 * uLRef;
  col *= mix(vec3(1.0), uTint, 0.40);
  col = clamp(col, 0.0, 1.0);

  gl_FragColor = vec4(mix(c0, col, mask) * inPatch, inPatch);
}
`;
