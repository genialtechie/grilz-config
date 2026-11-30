import { describe, expect, it } from 'vitest';
import { snapSheet } from '../useGrab';

// The sheet's snap decision (mobile, Nov 30): a fling snaps in its direction
// whatever the distance; a slow drag snaps past a share of the panel's height;
// anything shorter stays where it was.
describe('snapSheet', () => {
  it('flings up and down whatever the distance', () => {
    expect(snapSheet({ dy: -10, velocity: -0.6, height: 400, big: false })).toBe(true);
    expect(snapSheet({ dy: 10, velocity: 0.6, height: 400, big: true })).toBe(false);
  });

  it('snaps a slow drag that covers a fifth of the panel', () => {
    expect(snapSheet({ dy: -100, velocity: 0, height: 400, big: false })).toBe(true);
    expect(snapSheet({ dy: 100, velocity: 0, height: 400, big: true })).toBe(false);
  });

  it('stays put on a short slow drag', () => {
    expect(snapSheet({ dy: -40, velocity: 0, height: 400, big: false })).toBe(false);
    expect(snapSheet({ dy: 40, velocity: 0, height: 400, big: true })).toBe(true);
  });

  it('never asks for less than 48px of travel on a short panel', () => {
    expect(snapSheet({ dy: -40, velocity: 0, height: 150, big: false })).toBe(false);
    expect(snapSheet({ dy: -60, velocity: 0, height: 150, big: false })).toBe(true);
  });
});
