import { describe, expect, it } from 'vitest';
import type { RenderSpec } from '../../lib/renderSpec';
import { boxesOf, fitRow, KH, KW, scoreBoxes, toothInView, type Maps } from '../mouth';
import { canTryOn, showsPart, signature, wayOut } from '../tryable';

const teeth = (...indices: number[]) => ({ teeth: indices.map((index) => ({ index })) }) as unknown as RenderSpec;

describe('what the try-on can show', () => {
  it('needs a top front tooth', () => {
    expect(canTryOn(teeth(5))).toBe(true);
    expect(canTryOn(teeth(21, 22, 23))).toBe(false);
    expect(canTryOn(teeth(4, 11))).toBe(false);
  });
  it('says so when the set is bigger than what it shows', () => {
    expect(showsPart(teeth(5, 6, 7, 8, 9, 10))).toBe(false);
    expect(showsPart(teeth(7, 8, 24))).toBe(true);
    expect(showsPart(teeth(24))).toBe(false);
  });
});

describe('taking it away', () => {
  it('opens the phone’s share sheet where there is one, else saves', () => {
    expect(wayOut(true, true)).toBe('sheet');
    expect(wayOut(true, false)).toBe('both');
    expect(wayOut(false, true)).toBe('save');
  });
  it('signs it with the shop’s handle, or its name', () => {
    expect(signature(true, 'VVS Lab', undefined)).toBe('Designed on vvslab.io');
    expect(signature(false, 'Gold Lab', '@goldlab')).toBe('Designed at @goldlab');
    expect(signature(false, 'Gold Lab', undefined)).toBe('Designed at Gold Lab');
  });
});

describe('finding the teeth', () => {
  const drawn = (row: number[]): Maps => {
    const blank = () => new Float32Array(KW * KH);
    const maps: Maps = { tooth: blank(), gum: blank(), upright: blank(), edge: blank() };
    for (const [x0, y0, x1, y1] of boxesOf(row))
      for (let y = Math.round(y0); y < y1; y++)
        for (let x = Math.round(x0); x < x1; x++) {
          const i = y * KW + x;
          maps.tooth[i] = 1;
          if (x - x0 < 3 || x1 - x < 3) maps.upright[i] = 1;
          if (y1 - y < 3) maps.edge[i] = 1;
        }
    return maps;
  };
  it('lands on a row it can see, the same way every time', () => {
    const row = [262, 58, 200, 0.02, 0.2, 1.15, 0, 3];
    const hint = { x: 256, y: 190, width: 62 };
    const fit = fitRow(drawn(row), hint)!;
    expect(Math.abs(fit.row[0] - 262)).toBeLessThan(6);
    expect(Math.abs(fit.row[1] - 58)).toBeLessThan(5);
    expect(Math.abs(fit.row[2] - 200)).toBeLessThan(6);
    expect(fitRow(drawn(row), hint)).toEqual(fit);
  });
  it('finds nothing in a shut mouth', () => {
    const blank = new Float32Array(KW * KH);
    expect(fitRow({ tooth: blank, gum: blank, upright: blank, edge: blank }, { x: 256, y: 190, width: 62 })).toBeNull();
  });
  // What went wrong on a real phone: a set too small and up on the gum, kept through a full smile.
  it('never fits a set far smaller, or far to the side, than the face says', () => {
    const maps = drawn([262, 58, 200, 0, 0.2, 1.15, 0, 3]);
    const { row } = fitRow(maps, { x: 256, y: 190, width: 62 })!;
    expect(row[1]).toBeGreaterThan(62 * 0.79);
    expect(Math.abs(row[0] - 256)).toBeLessThanOrEqual(24);
  });
  it('scores a set on the gum far below one on the teeth, in the same picture', () => {
    const maps = drawn([256, 60, 200, 0, 0.2, 1.15, 0, 3]);
    const right = boxesOf([256, 60, 200, 0, 0.2, 1.15, 0, 3]);
    const wrong = boxesOf([272, 40, 150, 0, 0.2, 1, 0, 3]);
    expect(scoreBoxes(right, maps)).toBeGreaterThan(scoreBoxes(wrong, maps) + 3);
    expect(toothInView(right, maps)).toBeGreaterThan(0.9);
    expect(toothInView(wrong, maps)).toBeLessThan(0.6);
  });
});
