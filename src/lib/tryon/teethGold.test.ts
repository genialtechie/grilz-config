import { describe, expect, it } from 'vitest';
import { TEETH_MODEL } from './teethFit';
import {
  blendTeethColour,
  calibrateTeethColour,
  GOLD_FADE_IN_MS,
  goldFadeIn,
  luma,
  mouthBox,
  pinkness,
  PRIOR_FRESH_MS,
  PRIOR_STALE_MS,
  priorStrength,
  teethLipsProb,
} from './teethGold';

/** A size x size RGBA image filled by a per-pixel colour function. */
function image(size: number, colour: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = colour(x, y);
      out.set([r, g, b, 255], (y * size + x) * 4);
    }
  }
  return out;
}

/** Masks for a 12x12 test grid: teeth = a 4x4 block, lips = the 2-px rows above and below it. */
function grid12() {
  const size = 12;
  const teeth = new Uint8Array(size * size);
  const lips = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (x >= 4 && x < 8 && y >= 4 && y < 8) teeth[y * size + x] = 1;
      else if (y < 4 || y >= 8) lips[y * size + x] = 1;
    }
  }
  return { size, teeth, lips };
}

describe('pinkness / luma', () => {
  it('scores lips and gums above teeth, in warm and in cool light', () => {
    // Values sampled from Haleem's phone frame (indoor, warm) and a cool-lit still.
    expect(pinkness(0.42, 0.3, 0.28)).toBeGreaterThan(pinkness(0.8, 0.74, 0.6) + 0.03);
    expect(pinkness(0.55, 0.45, 0.5)).toBeGreaterThan(pinkness(0.85, 0.87, 0.9) + 0.03);
  });
  it('stays finite on black', () => {
    expect(pinkness(0, 0, 0)).toBe(0);
    expect(luma(1, 1, 1)).toBeCloseTo(1, 6);
  });
});

describe('teethLipsProb', () => {
  it('writes the softmax of the teeth and lips classes, interleaved', () => {
    const size = 2;
    const plane = size * size;
    const logits = new Float32Array(8 * plane);
    // Pixel 0: teeth wins by a wide margin. Pixel 1: lips. Pixel 2: all equal. Pixel 3: background.
    logits[TEETH_MODEL.teethClass * plane + 0] = 12;
    logits[TEETH_MODEL.lipsClass * plane + 1] = 12;
    logits[0 * plane + 3] = 12;
    const out = teethLipsProb(logits, 8, size);
    expect(out.length).toBe(plane * 2);
    expect(out[0]).toBe(255);
    expect(out[1]).toBe(0);
    expect(out[2]).toBe(0);
    expect(out[3]).toBe(255);
    expect(out[4]).toBe(Math.round(255 / 8));
    expect(out[5]).toBe(Math.round(255 / 8));
    expect(out[6]).toBe(0);
    expect(out[7]).toBe(0);
  });
});

describe('calibrateTeethColour', () => {
  it('puts the pink cut between the teeth and the lips and trusts it when they separate', () => {
    const { size, teeth, lips } = grid12();
    const rgba = image(size, (x, y) => (x >= 4 && x < 8 && y >= 4 && y < 8 ? [204, 189, 153] : [107, 77, 71]));
    const colour = calibrateTeethColour(rgba, teeth, lips, size);
    expect(colour).not.toBeNull();
    const teethPink = pinkness(204 / 255, 189 / 255, 153 / 255);
    const lipPink = pinkness(107 / 255, 77 / 255, 71 / 255);
    expect(colour!.pinkT).toBeGreaterThan(teethPink);
    expect(colour!.pinkT).toBeLessThan(lipPink);
    expect(colour!.chromaOn).toBe(1);
    expect(colour!.lRef).toBeCloseTo(luma(204 / 255, 189 / 255, 153 / 255), 3);
  });
  it('switches the colour test off when teeth and lips are the same colour (blown highlights)', () => {
    const { size, teeth, lips } = grid12();
    const rgba = image(size, () => [250, 250, 250]);
    const colour = calibrateTeethColour(rgba, teeth, lips, size);
    expect(colour).not.toBeNull();
    expect(colour!.chromaOn).toBe(0);
  });
  it('uses the median teeth pinkness, so gum inside the teeth label does not raise the cut to gum level', () => {
    const { size, teeth, lips } = grid12();
    // One interior teeth pixel of four is gum-pink; the rest are tooth.
    const rgba = image(size, (x, y) => {
      if (x === 5 && y === 5) return [200, 120, 125];
      if (x >= 4 && x < 8 && y >= 4 && y < 8) return [204, 189, 153];
      return [107, 77, 71];
    });
    const colour = calibrateTeethColour(rgba, teeth, lips, size)!;
    expect(colour.pinkT).toBeLessThan(pinkness(200 / 255, 120 / 255, 125 / 255));
  });
  it('reports the room-light tint from the median tooth colour, clamped', () => {
    const { size, teeth, lips } = grid12();
    // Warm dim teeth (Haleem's Dec 17 room) against dark lips.
    const warm = calibrateTeethColour(
      image(size, (x, y) => (x >= 4 && x < 8 && y >= 4 && y < 8 ? [217, 178, 140] : [90, 60, 55])),
      teeth,
      lips,
      size,
    )!;
    expect(warm.tint[0]).toBeGreaterThan(1.05); // warm: red above neutral
    expect(warm.tint[2]).toBeLessThan(0.9); // and blue below it
    for (const channel of warm.tint) {
      expect(channel).toBeGreaterThanOrEqual(0.7);
      expect(channel).toBeLessThanOrEqual(1.25);
    }
    // Neutral teeth give a neutral tint.
    const neutral = calibrateTeethColour(
      image(size, (x, y) => (x >= 4 && x < 8 && y >= 4 && y < 8 ? [200, 200, 200] : [90, 60, 55])),
      teeth,
      lips,
      size,
    )!;
    expect(neutral.tint[0]).toBeCloseTo(1, 2);
    expect(neutral.tint[1]).toBeCloseTo(1, 2);
    expect(neutral.tint[2]).toBeCloseTo(1, 2);
  });
  it('returns null without enough labelled teeth or lips', () => {
    const { size, lips } = grid12();
    const rgba = image(size, () => [128, 128, 128]);
    expect(calibrateTeethColour(rgba, new Uint8Array(size * size), lips, size)).toBeNull();
    const { teeth } = grid12();
    expect(calibrateTeethColour(rgba, teeth, new Uint8Array(size * size), size)).toBeNull();
  });
});

describe('blendTeethColour', () => {
  const a = { lRef: 0.6, pinkT: 0.05, chromaOn: 1, samples: 100, tint: [1.2, 1, 0.8] as [number, number, number] };
  const b = { lRef: 0.8, pinkT: 0.07, chromaOn: 0, samples: 40, tint: [1, 1, 1] as [number, number, number] };
  it('takes the first calibration as-is and keeps the old one through a null run', () => {
    expect(blendTeethColour(null, a)).toEqual(a);
    expect(blendTeethColour(a, null)).toEqual(a);
    expect(blendTeethColour(null, null)).toBeNull();
  });
  it('moves 40% of the way per run', () => {
    const mixed = blendTeethColour(a, b)!;
    expect(mixed.lRef).toBeCloseTo(0.68, 6);
    expect(mixed.pinkT).toBeCloseTo(0.058, 6);
    expect(mixed.chromaOn).toBeCloseTo(0.6, 6);
    expect(mixed.samples).toBe(40);
    expect(mixed.tint[0]).toBeCloseTo(1.12, 6);
    expect(mixed.tint[2]).toBeCloseTo(0.88, 6);
  });
});

describe('priorStrength', () => {
  it('is full while fresh, gone when stale, and monotonic between', () => {
    expect(priorStrength(0)).toBe(1);
    expect(priorStrength(PRIOR_FRESH_MS)).toBe(1);
    expect(priorStrength(PRIOR_STALE_MS)).toBe(0);
    expect(priorStrength(PRIOR_STALE_MS + 5000)).toBe(0);
    const mid = priorStrength((PRIOR_FRESH_MS + PRIOR_STALE_MS) / 2);
    expect(mid).toBeCloseTo(0.5, 6);
    expect(priorStrength(PRIOR_FRESH_MS + 100)).toBeGreaterThan(mid);
  });
  it('is zero for a nonsense age', () => {
    expect(priorStrength(Number.NaN)).toBe(0);
    expect(priorStrength(-1)).toBe(0);
  });
});

describe('mouthBox', () => {
  it('bounds the polygon with padding from its width', () => {
    const box = mouthBox(
      [
        { x: 100, y: 50 },
        { x: 200, y: 40 },
        { x: 150, y: 90 },
      ],
      0.1,
    )!;
    expect(box).toEqual({ minX: 90, minY: 30, maxX: 210, maxY: 100 });
  });
  it('pads at least 4 px and returns null for no points', () => {
    expect(mouthBox([{ x: 10, y: 10 }])).toEqual({ minX: 6, minY: 6, maxX: 14, maxY: 14 });
    expect(mouthBox([])).toBeNull();
  });
});

describe('goldFadeIn', () => {
  it('is 0 while gold is not drawable', () => {
    expect(goldFadeIn(null, 1000)).toBe(0);
  });
  it('ramps linearly to 1 over the fade time and stays there', () => {
    expect(goldFadeIn(1000, 1000)).toBe(0);
    expect(goldFadeIn(1000, 1000 + GOLD_FADE_IN_MS / 2)).toBeCloseTo(0.5, 5);
    expect(goldFadeIn(1000, 1000 + GOLD_FADE_IN_MS)).toBe(1);
    expect(goldFadeIn(1000, 9000)).toBe(1);
  });
  it('fails hidden on a bad clock or NaN', () => {
    expect(goldFadeIn(2000, 1000)).toBe(0);
    expect(goldFadeIn(Number.NaN, 1000)).toBe(0);
    expect(goldFadeIn(1000, Number.NaN)).toBe(0);
  });
});
