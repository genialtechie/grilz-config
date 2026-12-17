/**
 * The teeth-gold shader (SNAP_REF build, Dec 17 2026). One screen-space
 * quad over the mouth; every fragment reads the LIVE video pixel under
 * it and decides, per pixel, per frame:
 *
 *   mask = inside the inner-lip polygon (soft edge, dilated 7%)
 *        x the segmenter prior (blurred teeth probability, lips veto,
 *          motion-compensated to where the lips are now)
 *        x colour (not pink — lip / gum / tongue — and not dark cavity),
 *          against the calibration the segmenter's own labels gave
 *        x the front-teeth window (the design is 6 top + 6 bottom)
 *
 * and shades the masked pixels as gold FROM THE TOOTH'S OWN LUMINANCE:
 * the real tooth is the height field. Bright = the crown's bulge, dark =
 * the gap between teeth, so the gold inherits his actual tooth shapes
 * and the cuts between them. A pseudo-normal from the luminance gradient
 * (plus the arch's curve across the mouth) looks up a small procedural
 * studio — sky-to-floor gradient, a strip light, a key — which is what
 * makes it read as polished metal and not as yellow paint.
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
// Debug: 1 = show the mask as flat green (the reference's own look).
uniform float uDebugMask;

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

  // Lip edge: the polygon, dilated 7% of the mouth width so the colour
  // test — not the 20-point contour — draws the real tooth / lip and
  // tooth / gum line (the contour cuts below the gumline on a big smile).
  float sd = polySigned(p);
  float edge = smoothstep(-0.07 * pw - 1.0, -0.07 * pw + 1.0, sd);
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
  float xs = dot(p - uCentre, uAxis) / max(uHalf, 1.0);
  float window = 1.0 - smoothstep(0.80, 0.94, abs(xs));

  // Near taps: the pixel and its cross neighbours.
  float s1 = max(0.8, pw / 110.0);
  float d1 = 2.0 * s1;
  vec3 c0 = vid(p);
  vec3 cxp = vid(p + vec2(d1, 0.0));
  vec3 cxm = vid(p - vec2(d1, 0.0));
  vec3 cyp = vid(p + vec2(0.0, d1));
  vec3 cym = vid(p - vec2(0.0, d1));
  // Lightly denoised colour for the classification.
  vec3 cs = c0 * 0.5 + 0.125 * (vid(p + vec2(0.75, 0.0)) + vid(p - vec2(0.75, 0.0))
    + vid(p + vec2(0.0, 0.75)) + vid(p - vec2(0.0, 0.75)));

  float mask = edge * prior * teethColour(cs) * window * uPriorOn;
  if (mask <= 0.003) {
    gl_FragColor = vec4(c0 * inPatch, inPatch);
    return;
  }

  if (uDebugMask > 0.5) {
    vec3 green = vec3(0.10, 0.85, 0.25) * (0.35 + 0.65 * luma(c0) / uLRef);
    gl_FragColor = vec4(mix(c0, green, mask) * inPatch, inPatch);
    return;
  }

  // The tooth's own luminance, normalised by this light's "white".
  float inv = 1.0 / uLRef;
  float l0 = min(luma(c0) * inv, 1.3);
  float lxp = min(luma(cxp) * inv, 1.3);
  float lxm = min(luma(cxm) * inv, 1.3);
  float lyp = min(luma(cyp) * inv, 1.3);
  float lym = min(luma(cym) * inv, 1.3);
  float lf = l0 * 0.4 + 0.15 * (lxp + lxm + lyp + lym);
  // Wide ring: the neighbourhood the pixel is darker or brighter than.
  float s2 = max(2.0, pw / 22.0);
  float lw = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = 0.7853982 * float(i);
    lw += min(luma(vid(p + vec2(cos(a), sin(a)) * s2 * 1.3)) * inv, 1.3);
  }
  lw = lw * 0.125 * 0.7 + lf * 0.3;
  // Cuts: darker than the neighbourhood = the gap between two teeth.
  float cut = clamp((lw - lf) * 4.8, 0.0, 1.0);

  // Mask at the neighbours (prior x colour, no polygon): for the cap's
  // rounded edge and the contact shadow where gold meets lip and gum.
  float mxp = priorLite(p + vec2(d1, 0.0)) * teethColour(cxp);
  float mxm = priorLite(p - vec2(d1, 0.0)) * teethColour(cxm);
  float myp = priorLite(p + vec2(0.0, d1)) * teethColour(cyp);
  float mym = priorLite(p - vec2(0.0, d1)) * teethColour(cym);
  float mb = (mask / max(window * uPriorOn, 0.001) + mxp + mxm + myp + mym) * 0.2;

  // Pseudo-normal: the luminance (+ mask) gradient is the tooth's slope;
  // the arch turns the side teeth outward; a head turn slides the lights.
  float gx = ((lxp - lxm) + 0.3 * (mxp - mxm)) * 0.25;
  float gy = ((lyp - lym) + 0.3 * (myp - mym)) * 0.25;
  vec3 n = normalize(vec3(-gx * 2.6 + xs * 0.45 + uYaw * 0.5, -gy * 2.6, 1.0));
  float rx = 2.0 * n.z * n.x;
  float up = -2.0 * n.z * n.y;

  // A small studio: sky over floor, one strip light, a key and a kicker.
  float env = 0.55 + 0.45 * smoothstep(-0.6, 0.6, up);
  float strip = exp(-pow((up - 0.30) / 0.14, 2.0));
  float key = exp(-(pow((rx + 0.28) / 0.16, 2.0) + pow((up - 0.05) / 0.30, 2.0)))
    + 0.6 * exp(-(pow((rx - 0.42) / 0.10, 2.0) + pow((up + 0.05) / 0.35, 2.0)));

  float body = smoothstep(0.22, 0.95, l0);
  vec3 f0 = vec3(1.00, 0.73, 0.28);   // gold reflectance
  vec3 hot = vec3(1.00, 0.94, 0.74);  // light source seen in gold
  vec3 deep = vec3(0.42, 0.23, 0.05); // gold in shadow
  vec3 base = mix(deep, f0, body) * (0.30 + 0.70 * body) * env * (1.0 - 0.75 * cut);
  float spec = (strip * 0.38 + key * 0.30) * body * (1.0 - cut);
  vec3 col = base * 1.08 + hot * spec;
  // Contact shadow at the cap's edge, and the room's own light level:
  // gold in a dim room is dim.
  col *= 1.0 - 0.32 * (1.0 - smoothstep(0.35, 0.95, mb));
  col *= min(1.0, 0.22 + uLRef);
  col = clamp(col, 0.0, 1.0);

  gl_FragColor = vec4(mix(c0, col, mask) * inPatch, inPatch);
}
`;
