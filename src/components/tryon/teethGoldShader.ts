/**
 * The teeth-gold shader (SNAP_REF build, Dec 17 2026). One screen-space
 * quad over the mouth; every fragment reads the LIVE video pixel under
 * it and decides, per pixel, per frame:
 *
 *   mask = inside the inner-lip polygon (soft edge, dilated 7%)
 *        x the segmenter prior (blurred teeth probability, lips veto,
 *          motion-compensated to where the lips are now; in the upper
 *          part of the mouth it also reaches up to the gumline)
 *        x colour (not pink — lip / gum / tongue — and not dark cavity),
 *          against the calibration the segmenter's own labels gave
 *        x the front-teeth window (the design is 6 top + 6 bottom)
 *
 * and shades the masked pixels as gold FROM THE TOOTH'S OWN LUMINANCE:
 * the real tooth is the height field. Bright = the crown's bulge, dark =
 * the gap between teeth, so the gold inherits his actual tooth shapes
 * and the cuts between them. A pseudo-normal looks up a small procedural
 * studio — sky-to-floor gradient, a strip light, a key — which is what
 * makes it read as polished metal and not as yellow paint. Since the
 * fix round the normal comes from smooth sources only (each tooth's
 * place in its row, a wide-blurred luminance gradient at low gain, the
 * arch and the yaw), and the cuts between teeth from a test that only
 * answers to dark lines running across the mouth: the first build's
 * raw two-pixel gradient printed video noise into the gold as bumps.
 *
 * All positions are in VIDEO pixels. Colour arithmetic is in display
 * (sRGB) space on the raw video texture, and the output is written
 * straight to the canvas — no tone mapping, no colour-space chunk.
 * Inside the mouth opening (the "patch") the shader also draws the
 * video pixel itself, feathered out at the lips, so gold and teeth come
 * from one frame and cannot slide against each other.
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
// and thresholded low. Measured on Haleem's phone frame: the model's
// teeth label stops a third of the way down his front teeth, so a tight
// prior left the tops of those teeth white. The prior only has to say
// "teeth are around here" — the colour test draws the actual edge, and
// the lips veto still removes anything the model calls lip.
float priorSoft(vec2 p) {
  float r = max(1.5, uHalf * 0.07);
  vec2 c = priorAt(p);
  float near = priorAt(p + vec2(r, 0.0)).r + priorAt(p - vec2(r, 0.0)).r
    + priorAt(p + vec2(0.0, r)).r + priorAt(p - vec2(0.0, r)).r;
  float far = priorAt(p + vec2(2.0 * r, 0.0)).r + priorAt(p - vec2(2.0 * r, 0.0)).r
    + priorAt(p + vec2(0.0, 2.0 * r)).r + priorAt(p - vec2(0.0, 2.0 * r)).r;
  float t = c.r * 0.30 + 0.10 * near + 0.075 * far;
  // FIX ROUND — reach to the gumline. Measured on the held-smile frame
  // (\`?mask=parts\`, \`?mask=prior\`): the model's teeth label covers only
  // the lower part of the front teeth, and over their tops it says
  // neither teeth nor lips. The colour test and the polygon both said
  // "tooth" there; this prior alone said no, and that was the white
  // strip above the gold. So a pixel in the UPPER part of the mouth
  // (nearer the upper lip's centre than the lower's) also counts teeth
  // the model saw further BELOW it, towards the bite, out to ~16% of the
  // mouth width. Upward only, and only as far as the colour test is
  // trusted: below the teeth the same reach would hand the lower lip's
  // highlights to the colour test alone (they pass it — seen in the same
  // debug frame), and with no colour trust the prior stays tight. The
  // lips veto is NOT relaxed: anything the model calls lip stays out.
  vec2 lipAxis = uP14 - uP13;
  float along = clamp(dot(p - uP13, lipAxis) / max(dot(lipAxis, lipAxis), 1.0), 0.0, 1.0);
  vec2 dn = lipAxis / max(length(lipAxis), 1.0);
  float upper = (1.0 - smoothstep(0.35, 0.60, along)) * uChromaOn;
  if (upper > 0.0) {
    t += 0.12 * upper * (priorAt(p + dn * 3.0 * r).r + priorAt(p + dn * 4.5 * r).r);
  }
  return smoothstep(0.05, 0.25, t) * (1.0 - smoothstep(0.55, 0.90, c.g));
}

// Colour half of the mask: not pink, not cavity.
float teethColour(vec3 c) {
  float chroma = 1.0 - smoothstep(uPinkT - 0.013, uPinkT + 0.013, pinkOf(c));
  chroma = mix(1.0, chroma, uChromaOn);
  return chroma * smoothstep(uLRef * 0.30, uLRef * 0.46, luma(c));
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

  // Lip edge: the polygon, dilated so the colour test — not the 20-point
  // contour — draws the real tooth / lip and tooth / gum line. FIX ROUND:
  // the dilation grows from 7% to 12% of the mouth width as the colour
  // test earns trust (the contour cuts well below the gumline on a big
  // smile, which left a white strip of tooth above the gold); with no
  // colour trust it stays at the old 7%.
  float sd = polySigned(p);
  float grow = mix(0.07, 0.12, uChromaOn) * pw;
  float edge = smoothstep(-grow - 1.0, -grow + 1.0, sd);
  // The PATCH: the mouth opening plus a feathered margin. Inside it this
  // shader draws the video pixel itself under the gold, so the gold and
  // the teeth it sits on are always the SAME video frame. Without it the
  // gold (this frame's texture) is composited over whatever frame the
  // <video> element happens to be showing — one frame apart on a phone,
  // a visible offset when the page renders slowly.
  float inPatch = smoothstep(-0.16 * pw, -0.08 * pw, sd);
  if (inPatch <= 0.0) discard;
  float prior = priorSoft(p);

  // Front-teeth window along the mouth axis (6 top + 6 bottom).
  float xs = dot(p - uCentre, ax) / max(uHalf, 1.0);
  float window = 1.0 - smoothstep(0.80, 0.94, abs(xs));

  vec3 c0 = vid(p);
  // Lightly denoised colour for the classification.
  vec3 cs = c0 * 0.5 + 0.125 * (vid(p + vec2(0.75, 0.0)) + vid(p - vec2(0.75, 0.0))
    + vid(p + vec2(0.0, 0.75)) + vid(p - vec2(0.0, 0.75)));

  float colourOk = teethColour(cs);
  float mask = edge * prior * colourOk * window * uPriorOn;
  // FIX ROUND: a floor. Faint mask values are stray pixels (the spill
  // below the canine), not teeth — drop them instead of tinting. The
  // fade-in multiplies after the floor, so it stays a plain ramp.
  mask = smoothstep(0.10, 0.45, mask) * mask * uFade;
  if (uDebugMask > 2.5) {
    // The raw model output: R = teeth probability, G = lips probability.
    vec2 raw = priorAt(p);
    gl_FragColor = vec4(mix(c0, vec3(raw.r, raw.g, 0.0), 0.85) * inPatch, inPatch);
    return;
  }
  if (uDebugMask > 1.5) {
    // Mask parts, for tuning: R = prior, G = colour, B = polygon edge.
    gl_FragColor = vec4(mix(c0, vec3(prior, colourOk, edge), 0.8) * inPatch, inPatch);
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

  // ── Shading (FIX ROUND) ────────────────────────────────────────────
  // The first build took its normals from the raw luminance gradient two
  // pixels apart. On compressed phone video that turns noise into bumps:
  // the gold read melted. Now the form comes from three smooth sources:
  //   1. the tooth's place in its row, gum to biting edge (measured from
  //      the colour test above and below the pixel) — one clean bulge
  //      per row, which is what carries the highlight band;
  //   2. a wide-blurred luminance gradient, at low gain — the tooth's
  //      own broad roundness, without the pixel noise;
  //   3. the arch and the head's yaw, as before.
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
  float lyp = min((luma(cyp) * 0.5 + 0.25 * (luma(vid(p + dn * g + ax * b)) + luma(vid(p + dn * g - ax * b)))) * inv, 1.3);
  float lym = min((luma(cym) * 0.5 + 0.25 * (luma(vid(p - dn * g + ax * b)) + luma(vid(p - dn * g - ax * b)))) * inv, 1.3);
  // Blurred luminance at the pixel (9 taps over radius b).
  float lf = l0 * 0.2
    + 0.125 * (luma(vid(p + ax * b)) + luma(vid(p - ax * b)) + luma(vid(p + dn * b)) + luma(vid(p - dn * b))) * inv
    + 0.075 * (luma(vid(p + (ax + dn) * b)) + luma(vid(p - (ax + dn) * b)) + luma(vid(p + (ax - dn) * b)) + luma(vid(p - (ax - dn) * b))) * inv;
  lf = min(lf, 1.3);

  // Cuts between teeth: a gap is a dark line running ACROSS the mouth
  // axis, so compare the pixel's column (3 taps along dn) with the
  // columns either side of it along the axis. Direction-selective, so
  // horizontal noise and the tooth's own shading do not register.
  float k = max(1.6, pw / 48.0);
  float colC = (l0 + min(luma(vid(p + dn * k)) * inv, 1.3) + min(luma(vid(p - dn * k)) * inv, 1.3)) / 3.0;
  float colL = (luma(vid(p - ax * k)) + luma(vid(p - ax * k + dn * k)) + luma(vid(p - ax * k - dn * k))) * inv / 3.0;
  float colR = (luma(vid(p + ax * k)) + luma(vid(p + ax * k + dn * k)) + luma(vid(p + ax * k - dn * k))) * inv / 3.0;
  float cut = clamp((min(colL, colR) - colC) * 7.0 - 0.10, 0.0, 1.0);

  // Row profile: how much tooth is above and below this pixel (colour
  // test, stopping at the first miss). +1 at the gum side of an upper
  // tooth's face, -1 at its biting edge.
  float st = pw * 0.028;
  float above = 0.0;
  float below = 0.0;
  float accA = 1.0;
  float accB = 1.0;
  for (int i = 1; i <= 4; i++) {
    accA *= teethColour(vid(p - dn * st * float(i)));
    accB *= teethColour(vid(p + dn * st * float(i)));
    above += accA;
    below += accB;
  }
  float row = (below - above) / (above + below + 0.75);

  // Mask at the neighbours (prior x colour, no polygon): for the cap's
  // rounded edge and the contact shadow where gold meets lip and gum.
  float mxp = priorLite(p + ax * g) * teethColour(cxp);
  float mxm = priorLite(p - ax * g) * teethColour(cxm);
  float myp = priorLite(p + dn * g) * teethColour(cyp);
  float mym = priorLite(p - dn * g) * teethColour(cym);
  float mb = (min(1.0, prior * colourOk) + mxp + mxm + myp + mym) * 0.2;

  float gx = (lxp - lxm) * 0.5 + 0.12 * (mxp - mxm);
  float gy = (lyp - lym) * 0.5;
  vec3 n = normalize(vec3(-gx * 0.55 + xs * 0.45 + uYaw * 0.5, -gy * 0.3 - row * 0.36, 1.0));
  float rx = 2.0 * n.z * n.x;
  float up = -2.0 * n.z * n.y;

  // A small studio: sky over floor, one strip light, a key and a kicker.
  float env = 0.55 + 0.45 * smoothstep(-0.6, 0.6, up);
  float strip = exp(-pow((up - 0.30) / 0.16, 2.0));
  float key = exp(-(pow((rx + 0.28) / 0.18, 2.0) + pow((up - 0.05) / 0.30, 2.0)))
    + 0.6 * exp(-(pow((rx - 0.42) / 0.12, 2.0) + pow((up + 0.05) / 0.35, 2.0)));

  // The tooth's own (blurred) brightness still sets the level, but over
  // a narrower range: stains and compression blocks no longer print
  // through as dents.
  float body = mix(0.58, 1.0, smoothstep(0.30, 0.95, lf));
  vec3 f0 = vec3(1.00, 0.73, 0.28);   // gold reflectance
  vec3 hot = vec3(1.00, 0.94, 0.74);  // light source seen in gold
  vec3 deep = vec3(0.42, 0.23, 0.05); // gold in shadow
  vec3 base = mix(deep, f0, body) * (0.30 + 0.70 * body) * env * (1.0 - 0.80 * cut);
  float spec = (strip * 0.40 + key * 0.30) * body * (1.0 - cut);
  vec3 col = base * 1.08 + hot * spec;
  // Contact shadow at the cap's edge, and the room's own light level:
  // gold in a dim room is dim.
  col *= 1.0 - 0.32 * (1.0 - smoothstep(0.35, 0.95, mb));
  col *= min(1.0, 0.22 + uLRef);
  col = clamp(col, 0.0, 1.0);

  gl_FragColor = vec4(mix(c0, col, mask) * inPatch, inPatch);
}
`;
