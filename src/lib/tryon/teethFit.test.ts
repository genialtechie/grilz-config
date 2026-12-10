/**
 * Tests for the teeth-segmenter pure math (teethFit.ts). These are the
 * parts the reviewer can check without a browser: the preprocessing
 * (channel order is the classic bug — RGB/BGR swap silently ruins the
 * model), the argmax, the presence state machine, and the stencil
 * ellipse. The live segmenter itself (ONNX session) is verified in the
 * headless browser run, not here.
 */
import { describe, expect, it } from 'vitest';
import {
  argmaxMasks,
  initialTeethPresence,
  maskToRgba,
  mouthEllipse,
  preprocessRgba,
  TEETH_PRESENT_MIN_PX,
  updateTeethPresence,
  type TeethPresence,
} from './teethFit';

describe('preprocessRgba', () => {
  it('reverses RGB to BGR, normalises, and lays out NCHW', () => {
    // 2x1 image: pixel 0 pure red, pixel 1 (32, 64, 128) in RGB.
    const data = new Uint8ClampedArray([255, 0, 0, 255, 128, 64, 32, 255]);
    const out = preprocessRgba(data, 2, 1);
    expect(out.length).toBe(3 * 2 * 1);
    // Channel 0 is B: pixel 0 has B=0, pixel 1 has B=32.
    expect(out[0]).toBeCloseTo(-2.382121409257118, 5);
    expect(out[1]).toBeCloseTo(-1.8511115388174364, 5);
    // Channel 1 is G: pixel 0 has G=0, pixel 1 has G=64.
    expect(out[2]).toBeCloseTo(-2.2040905739141903, 5);
    expect(out[3]).toBeCloseTo(-1.1432128121908913, 5);
    // Channel 2 is R: pixel 0 has R=255, pixel 1 has R=128.
    expect(out[4]).toBeCloseTo(2.1590120014468512, 5);
    expect(out[5]).toBeCloseTo(0.017716382763366373, 5);
  });
});

describe('argmaxMasks', () => {
  it('picks teeth=7 and lips=6 per pixel and counts teeth', () => {
    const size = 2;
    const classes = 8;
    const logits = new Float32Array(classes * size * size);
    const set = (pixel: number, cls: number, value = 10) => {
      logits[cls * size * size + pixel] = value;
    };
    set(0, 7);
    set(1, 6);
    set(2, 0);
    set(3, 7);
    const { teeth, lips, teethPx } = argmaxMasks(logits, classes, size);
    expect(teeth).toEqual(new Uint8Array([1, 0, 0, 1]));
    expect(lips).toEqual(new Uint8Array([0, 1, 0, 0]));
    expect(teethPx).toBe(2);
  });
});

describe('updateTeethPresence', () => {
  it('starts unknown and a failed run holds the state', () => {
    const held = updateTeethPresence(initialTeethPresence, null);
    expect(held.state).toBe('unknown');
    const stillUnknown = updateTeethPresence(initialTeethPresence, TEETH_PRESENT_MIN_PX - 1);
    expect(stillUnknown.state).toBe('unknown');
  });

  it('goes absent after 3 consecutive runs below the threshold', () => {
    let state = initialTeethPresence;
    state = updateTeethPresence(state, 0);
    state = updateTeethPresence(state, 0);
    expect(state.state).toBe('unknown');
    state = updateTeethPresence(state, 0);
    expect(state.state).toBe('absent');
  });

  it('goes present after 2 consecutive runs at/above the threshold', () => {
    let state = initialTeethPresence;
    state = updateTeethPresence(state, TEETH_PRESENT_MIN_PX);
    expect(state.state).toBe('unknown');
    state = updateTeethPresence(state, TEETH_PRESENT_MIN_PX + 40);
    expect(state.state).toBe('present');
  });

  it('a single miss while present does not hide; three misses do', () => {
    let state: TeethPresence = { state: 'present' as const, presentCount: 2, absentCount: 0 };
    state = updateTeethPresence(state, 0);
    expect(state.state).toBe('present');
    state = updateTeethPresence(state, 0);
    expect(state.state).toBe('present');
    state = updateTeethPresence(state, 0);
    expect(state.state).toBe('absent');
  });

  it('recovers from absent after 2 consecutive hits', () => {
    let state: TeethPresence = { state: 'absent' as const, presentCount: 0, absentCount: 3 };
    state = updateTeethPresence(state, TEETH_PRESENT_MIN_PX);
    expect(state.state).toBe('absent');
    state = updateTeethPresence(state, TEETH_PRESENT_MIN_PX);
    expect(state.state).toBe('present');
  });
});

describe('mouthEllipse', () => {
  it('contains the piece bounding box, inflated, centred on the mouth', () => {
    const ellipse = mouthEllipse(100, 200, 100, 20, 90, 30);
    expect(ellipse.cx).toBe(100);
    expect(ellipse.cy).toBe(200);
    // rx from the wider of mouth / piece: max(100, 90)/2 * 1.15 = 57.5.
    expect(ellipse.rx).toBeCloseTo(57.5, 5);
    // ry from the taller of gap / piece: max(20, 30)/2 * 1.2 = 18.
    expect(ellipse.ry).toBeCloseTo(18, 5);
  });

  it('grows with a wide-open mouth', () => {
    const ellipse = mouthEllipse(100, 200, 100, 60, 90, 20);
    expect(ellipse.ry).toBeCloseTo(36, 5);
  });
});

describe('maskToRgba', () => {
  it('paints teeth green, lips magenta, teeth win on overlap', () => {
    const teeth = new Uint8Array([1, 0, 1, 0]);
    const lips = new Uint8Array([0, 1, 1, 0]);
    const rgba = maskToRgba(teeth, lips, 2);
    expect(Array.from(rgba.slice(0, 4))).toEqual([0, 255, 0, 150]);
    expect(Array.from(rgba.slice(4, 8))).toEqual([255, 0, 255, 110]);
    expect(Array.from(rgba.slice(8, 12))).toEqual([0, 255, 0, 150]);
    expect(Array.from(rgba.slice(12, 16))).toEqual([0, 0, 0, 0]);
  });
});
