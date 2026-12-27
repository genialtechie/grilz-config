import { describe, expect, it } from 'vitest';
import type { Seen, Worn } from '../analyst';
import { LATEST_MS, Playout } from '../playout';

const worn = (x: number, fit = 1): Worn => ({ fit, lips: [x], mouth: 100, open: 1, boxes: [], light: 1, tint: [1, 1, 1], pose: { place: [x, 0, 0, 0, 0, 0, 0, 0], centre: 256, yaw: 0, gain: 1, shown: 1 } });
const seen = (id: number, w: Worn | undefined = worn(id * 10)): Seen => ({ id, worn: w });

/** A camera at 30 a second moving 10 px a frame, with every `every`th frame worked out `takes` ms after it came. */
const play = (every: number, takes: number, frames = 120) => {
  const playout = new Playout(14);
  const due: { at: number; id: number }[] = [];
  const shown: { at: number; id: number; x: number | null }[] = [];
  for (let ms = 0; ms < frames * 33; ms++) {
    if (ms % 33 === 0) {
      const id = ms / 33 + 1;
      playout.arrived(id, ms);
      if (id % every === 0) due.push({ at: ms + takes, id });
    }
    while (due[0]?.at === ms) playout.worked(seen(due.shift()!.id), ms);
    if (ms % 16 === 0) {
      const next = playout.show(ms);
      if (next) shown.push({ at: ms, id: next.id, x: next.worn?.pose.place[0] ?? null });
    }
  }
  return shown.slice(shown.length / 2);
};

describe('showing the camera with the set on it', () => {
  it('shows every camera frame though only a third are worked out, each with its own place', () => {
    const shown = play(3, 60);
    const ids = [...new Set(shown.map((s) => s.id))];
    expect(ids).toEqual(Array.from({ length: ids.length }, (_, i) => ids[0] + i));
    shown.forEach((s) => expect(s.x).toBeCloseTo(s.id * 10));
  });
  it('is no later than it needs to be', () => {
    const late = (every: number, takes: number) => Math.max(...play(every, takes).map((s) => s.at - (s.id - 1) * 33));
    expect(late(1, 25)).toBeLessThan(90);
    expect(late(9, 600)).toBeLessThan(LATEST_MS + 40);
  });
  it('shows the camera with no wait while nothing is worn', () => {
    const playout = new Playout(14);
    for (let id = 1; id < 30; id++) {
      playout.arrived(id, id * 33);
      playout.worked({ id, prompt: 'smile' }, id * 33 + 20);
      expect(playout.show(id * 33 + 1)).toEqual({ id, worn: null });
    }
  });
  it('takes a photo from a frame that was worked out, never a guessed one', () => {
    const playout = new Playout(14);
    [1, 2, 3, 4].forEach((id) => playout.arrived(id, id * 33));
    expect(playout.exact()).toBeNull();
    playout.worked(seen(2), 100);
    expect(playout.exact()).toMatchObject({ id: 2, worn: { lips: [20] } });
    for (let id = 5; id < 30; id++) playout.arrived(id, id * 33);
    // Its picture is no longer held.
    expect(playout.exact()).toBeNull();
  });
  it('switches to a new fit without blending the two', () => {
    const playout = new Playout(14);
    [1, 2, 3].forEach((id) => playout.arrived(id, 0));
    playout.worked(seen(1, worn(10, 1)), 1);
    playout.worked(seen(3, worn(90, 2)), 2);
    const x = playout.show(5000)!.worn!.pose.place[0];
    expect([10, 90]).toContain(x);
  });
});
