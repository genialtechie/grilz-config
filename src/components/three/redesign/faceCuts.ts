import * as THREE from 'three';
import type { FaceCutId } from '../../../lib/renderSpec';
import { memo, MM, shape, type ToothDef } from './sculpt';

// Princess, pineapple and nugget: patterns a jeweler cuts into the metal over the whole face (MAG-201), modelled
// on photos of real pieces. Each breaks the face into polished flats that lean different ways, so next to each
// other they catch different lights:
// - princess: small squares in straight rows, each a flat facet;
// - pineapple: the same idea in bigger, chunkier raised blocks with deep grooves between them;
// - nugget: random chunks, like a raw nugget, parted by deep grooves.
// They are cut in the shader (which way the metal faces, and shadow in the grooves), not in the geometry.

type Shader = THREE.WebGLProgramParametersWithUniforms;
export type FaceCut = { id: FaceCutId; key: string; apply: (sh: Shader) => void };

const HASH = `
vec2 vvsHash(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
`;

/** `lean`: how the metal leans at this point (across, along); `dip`: 0 on the flats, 1 at the bottom of a groove. */
const BLOCKS = (w: number, h: number, drift: number, lean: number, groove: number, slope: number, round: number) => `
void vvsCut(vec2 p, out vec2 lean, out float dip) {
  float row = floor(p.y / ${h.toFixed(3)});
  // Cut by hand: rows never line up perfectly, and no two squares are quite the same width.
  p.x += (vvsHash(vec2(row, 7.0)).x - 0.5) * ${(w * drift).toFixed(3)};
  float col = floor(p.x / ${w.toFixed(3)});
  vec2 at = vec2(p.x / ${w.toFixed(3)} - col, p.y / ${h.toFixed(3)} - row);
  float a = (vvsHash(vec2(col, row)).x - 0.5) * 0.22;
  float b = 1.0 + (vvsHash(vec2(col + 1.0, row)).x - 0.5) * 0.22;
  if (at.x < a) { col -= 1.0; b = a; a = -1.0 + (vvsHash(vec2(col, row)).x - 0.5) * 0.22; }
  else if (at.x > b) { col += 1.0; a = b; b = 2.0 + (vvsHash(vec2(col + 1.0, row)).x - 0.5) * 0.22; }
  vec2 r = vvsHash(vec2(col, row) + 31.0) - 0.5;
  vec2 mid = vec2((at.x - (a + b) * 0.5) / (b - a), at.y - 0.5) * 2.0;
  vec2 edge = vec2((1.0 - abs(mid.x)) * 0.5 * (b - a) * ${w.toFixed(3)}, (1.0 - abs(mid.y)) * 0.5 * ${h.toFixed(3)});
  vec2 g = 1.0 - smoothstep(vec2(0.0), vec2(${groove.toFixed(3)}), edge);
  lean = r * ${lean.toFixed(3)} + mid * ${round.toFixed(3)} + sign(mid) * g * ${slope.toFixed(3)};
  dip = max(g.x, g.y);
}
`;

const CHUNKS = `
void vvsCut(vec2 p, out vec2 lean, out float dip) {
  p = p / 2.15;
  // Bend the lines a little: a nugget's cracks are never ruler straight.
  p += 0.06 * vec2(sin(p.y * 5.1 + p.x * 2.0), sin(p.x * 4.7 - p.y * 1.6));
  vec2 n = floor(p);
  vec2 f = fract(p);
  vec2 to = vec2(0.0);
  vec2 id = vec2(0.0);
  float best = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 r = g + 0.08 + 0.84 * vvsHash(n + g) - f;
    float d = dot(r, r);
    if (d < best) { best = d; to = r; id = n + g; }
  }
  float edge = 8.0;
  vec2 dir = vec2(0.0);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 c = n + g;
    if (c == id) continue;
    vec2 r = g + 0.08 + 0.84 * vvsHash(c) - f;
    vec2 q = normalize(r - to);
    float d = dot(0.5 * (to + r), q);
    if (d < edge) { edge = d; dir = q; }
  }
  edge *= 2.15;
  vec2 tilt = vvsHash(id + 31.0) - 0.5;
  float g = 1.0 - smoothstep(0.05, 0.26, edge);
  lean = tilt * 0.75 - to * 0.14 + dir * g * 1.1;
  dip = 1.0 - smoothstep(0.0, 0.13, edge);
}
`;

const CUT: Record<FaceCutId, { glsl: string; shade: number }> = {
  princess: { glsl: BLOCKS(1.05, 1.0, 0.16, 1.15, 0.07, 0.3, 0.06), shade: 0.35 },
  pineapple: { glsl: BLOCKS(1.75, 1.65, 0.2, 0.85, 0.27, 0.75, 0.1), shade: 0.65 },
  nugget: { glsl: CHUNKS, shade: 0.55 },
};

/** The pattern for one tooth: its own cells (no two teeth cut alike), wrapped round its sides. */
export function faceCut(def: ToothDef, id: FaceCutId): FaceCut {
  const seed = (def[4].charAt(0) === 'U' ? 0 : 8) + Number(def[4].slice(1)) + (def[5] ? 16 : 0);
  return memo(`fc${id}${seed}${def[6]}`, () => {
    const at = new THREE.Vector4(1 / MM, shape(def).z1, seed * 13, seed * 29);
    return {
      id,
      key: `${id}${seed}${def[6]}`,
      apply: (sh) => {
        sh.uniforms.uCut = { value: at };
        sh.vertexShader = sh.vertexShader
          .replace('varying vec3 vObj;', 'varying vec3 vObj; varying vec3 vObjN; varying vec3 vUpY;')
          .replace('vObj = position;', 'vObj = position; vObjN = normal; vUpY = normalMatrix * vec3(0.0, 1.0, 0.0);');
        sh.fragmentShader = sh.fragmentShader
          .replace('varying vec3 vObj;', `varying vec3 vObj; varying vec3 vObjN; varying vec3 vUpY; uniform vec4 uCut;${HASH}${CUT[id].glsl}`)
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            vec3 cutAt = vObj * uCut.x;
            // Walk round the side of the tooth instead of stretching over it.
            vec2 cutUv = vec2(cutAt.x * (1.0 + 0.1 * max(0.0, uCut.y - cutAt.z)), cutAt.y) + uCut.zw;
            vec2 cutLean; float cutDip; vvsCut(cutUv, cutLean, cutDip);
            // The tongue side stays smooth: it is cut on the face only.
            float cutOn = smoothstep(-0.05, 0.2, normalize(vObjN).z);
            diffuseColor.rgb *= 1.0 - cutDip * cutOn * ${CUT[id].shade.toFixed(2)};`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
            vec3 cutY = normalize(vUpY - normal * dot(vUpY, normal)); vec3 cutX = cross(cutY, normal);
            normal = normalize(normal + (cutX * cutLean.x + cutY * cutLean.y) * cutOn);`,
          );
      },
    };
  });
}
