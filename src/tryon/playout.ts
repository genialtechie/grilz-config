import type { Seen, Worn } from './analyst';

// The camera is shown a moment late, so that every frame already has the teeth's place worked out: the set sits
// still on them however fast they move. The frames between two worked-out ones get a place in between.

/** Never later than this: past it, the place is guessed ahead instead. Only a very slow phone gets near it. */
export const LATEST_MS = 420;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixAll = (a: number[], b: number[], t: number) => a.map((x, i) => mix(x, b[i], t));

export function between(a: Worn, b: Worn, t: number): Worn {
  // A new fit in between: its numbers belong to another smile, so there is no middle.
  if (a.pose.centre !== b.pose.centre) return t < 1 ? a : b;
  return {
    ...b,
    lips: mixAll(a.lips, b.lips, t),
    mouth: mix(a.mouth, b.mouth, t),
    open: Math.min(1, Math.max(0, mix(a.open, b.open, t))),
    pose: { ...b.pose, place: mixAll(a.pose.place, b.pose.place, t), yaw: mix(a.pose.yaw, b.pose.yaw, t), gain: b.pose.gain, shown: Math.min(1, Math.max(0, mix(a.pose.shown, b.pose.shown, t))) },
  };
}

export class Playout {
  private frames: { id: number; at: number }[] = [];
  private seen: Seen[] = [];
  private delay = 0;
  private need = 0;

  /** `keep`: how many frames can be held. */
  constructor(private keep: number) {}

  clear() {
    this.frames = [];
    this.seen = [];
    this.delay = 0;
    this.need = 0;
  }
  arrived(id: number, at: number) {
    this.frames.push({ id, at });
    if (this.frames.length > this.keep) this.frames.shift();
  }
  worked(seen: Seen, now: number) {
    const last = this.seen.at(-1);
    this.seen.push(seen);
    if (this.seen.length > 8) this.seen.shift();
    // The first frame after the last worked-out one waited longest for this.
    const first = this.frames.find((frame) => frame.id > (last?.id ?? -1)) ?? this.frames[0];
    if (first && seen.worn) this.need = Math.max(now - first.at, this.need * 0.93);
  }
  /** The frame to show now, and where the set goes in it. */
  show(now: number): { id: number; worn: Worn | null } | null {
    if (!this.frames.length) return null;
    const worn = Boolean(this.seen.at(-1)?.worn);
    // Eased in and out, so the picture never jumps.
    this.delay += ((worn ? Math.min(LATEST_MS, this.need + 6) : 0) - this.delay) * 0.12;
    let frame = this.frames[0];
    for (const next of this.frames) if (next.at <= now - this.delay) frame = next;
    return { id: frame.id, worn: worn ? this.place(frame.id) : null };
  }
  /** The newest frame whose place was worked out from the frame itself, with nothing guessed: what a photo is taken from. */
  exact(): { id: number; worn: Worn } | null {
    const seen = this.seen.filter((s) => s.worn && this.frames.some((frame) => frame.id === s.id)).at(-1);
    return seen ? { id: seen.id, worn: seen.worn! } : null;
  }
  private place(id: number): Worn | null {
    const list = this.seen.filter((seen) => seen.worn);
    const after = list.find((seen) => seen.id >= id);
    const before = list.filter((seen) => seen.id <= id).at(-1);
    if (after && before) return after === before ? after.worn! : between(before.worn!, after.worn!, (id - before.id) / (after.id - before.id));
    if (after) return after.worn!;
    // Ahead of what is worked out: carry on the way they were going, a little.
    const [a, b] = list.slice(-2);
    if (!b) return a?.worn ?? null;
    return between(a.worn!, b.worn!, 1 + Math.min(1, (id - b.id) / (b.id - a.id)));
  }
}
