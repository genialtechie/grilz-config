import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sparklePixels } from '../look';

// The sparkle room as it was first written: every pixel tests every light. The
// row-bounded version must give the very same half-float pixels.
function naive(w: number, h: number) {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const lights: [number, number, number, number, number[]][] = [];
  for (let k = 0; k < 230; k++) {
    const tint = rnd();
    lights.push([(rnd() - 0.5) * Math.PI * 0.96, (rnd() - 0.5) * Math.PI * 2, 0.03 + rnd() * 0.05, 7 + rnd() * 34, tint < 0.1 ? [0.55, 0.8, 1.6] : tint < 0.2 ? [1.6, 0.95, 0.5] : [1, 1, 1]]);
  }
  const data = new Uint16Array(w * h * 4);
  const hf = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const el = ((y + 0.5) / h - 0.5) * Math.PI;
      const phi = ((x + 0.5) / w - 0.5) * Math.PI * 2;
      const up = Math.max(0, el) / 1.57;
      let r = 0.2 + 0.75 * up;
      let g = 0.21 + 0.76 * up;
      let b = 0.23 + 0.8 * up;
      for (let q = 0; q < lights.length; q++) {
        const L = lights[q];
        const de = el - L[0];
        let dp = Math.abs(phi - L[1]);
        if (dp > Math.PI) dp = 2 * Math.PI - dp;
        dp *= Math.cos(el);
        const d2 = (de * de + dp * dp) / (L[2] * L[2]);
        if (d2 < 6) {
          const wt = Math.exp(-d2) * L[3];
          r += wt * L[4][0];
          g += wt * L[4][1];
          b += wt * L[4][2];
        }
      }
      const k = (y * w + x) * 4;
      data[k] = hf(r);
      data[k + 1] = hf(g);
      data[k + 2] = hf(b);
      data[k + 3] = hf(1);
    }
  }
  return data;
}

describe('sparkle room', () => {
  it.each([
    [128, 64],
    [512, 256],
  ])('matches the plain every-pixel-every-light loop exactly at %ix%i', (w, h) => {
    const a = sparklePixels(w, h);
    const b = naive(w, h);
    let differ = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differ++;
    expect(differ).toBe(0);
  });
});
