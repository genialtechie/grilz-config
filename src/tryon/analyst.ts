import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { findFace } from './faces';
import type { Fitter } from './fitting';
import { clamp, gapBetween, INNER_LIPS, level, type Box } from './mouth';
import { patchOf, pitchOf, Tracker, yawOf, type Face, type Pose } from './track';

// Looks at frames: finds the face, waits for a smile to fit to, then follows the teeth. It runs in its own
// thread where it can (analyst.worker.ts), so nothing here ever holds up the camera on screen.

/** What to tell them while the teeth aren't found yet. */
export type Prompt = 'wait' | 'face' | 'closer' | 'straight' | 'smile' | 'bigger' | 'hold';
/** Where the set goes in one frame. */
export type Worn = { lips: number[]; mouth: number; open: number; pose: Pose; boxes: Box[]; light: number; tint: number[] };
export type Seen = { id: number; prompt?: Prompt; worn?: Worn; /** The set has just gone on. */ fitted?: boolean };
export type Ask =
  | { type: 'frame'; id: number; now: number; frame: ImageBitmap; filming: boolean }
  | { type: 'still'; id: number; frame: ImageBitmap }
  | { type: 'nudge'; dx: number; dy: number }
  | { type: 'pinch'; by: number }
  | { type: 'refit' };

const GOOD_SMILE = 0.72;
const GOOD_SMILE_IN_A_PHOTO = 0.45;
/** A fit this good isn't worth trying to better. */
const GREAT_SMILE = 0.98;
const TRIES = 6;

export class Analyst {
  private worn: { tracker: Tracker; light: number; tint: number[] } | null = null;
  private best = 0;
  private fitting = false;
  private verdict: Prompt = 'hold';
  private triedAt = 0;
  private tries = 0;
  private nudged = false;
  /** Goes up when they start over, so an older fit still on its way is dropped. */
  private round = 0;
  private justFitted = false;
  private still: ImageBitmap | null = null;

  constructor(
    private finder: FaceLandmarker,
    private fitter: Fitter,
  ) {}

  frame(frame: ImageBitmap, id: number, now: number, filming: boolean): Seen {
    const face = findFace(this.finder, frame, now);
    const seen: Seen = { id };
    if (!this.worn) seen.prompt = this.look(frame, face, now);
    else if (face) {
      if (!filming) this.improve(frame, face, now);
      seen.worn = this.follow(frame, face, now);
    }
    if (this.justFitted) {
      this.justFitted = false;
      seen.fitted = true;
    }
    return seen;
  }

  /** A photo: found, fitted and drawn in one go. No `worn` when the teeth aren't seen. */
  async photo(frame: ImageBitmap, id: number): Promise<Seen> {
    this.refit();
    this.still?.close();
    this.still = frame;
    let face: Face | null = null;
    // The finder settles onto a new picture over a few looks.
    for (let i = 0; i < 5; i++) face = findFace(this.finder, frame, 0);
    if (!face || gapBetween(face.L, 78, 308) < 40) return { id };
    const patch = patchOf(frame, face.L);
    const mouth = level(frame, face.L);
    const { worn, quality } = await this.fitter.fit({ mouth, least: GOOD_SMILE_IN_A_PHOTO });
    if (!worn) return { id };
    this.settle(new Tracker(patch, face, mouth, worn.boxes, worn.centre), worn, quality);
    this.justFitted = false;
    return { ...this.again(id), fitted: true };
  }
  /** The same photo after a nudge. */
  again(id: number): Seen {
    const face = this.still && findFace(this.finder, this.still, 0);
    if (!face || !this.still || !this.worn) return { id };
    this.follow(this.still, face, 0);
    return { id, worn: this.follow(this.still, face, 0) };
  }
  get onPhoto() {
    return Boolean(this.still);
  }

  refit() {
    this.round++;
    this.worn = null;
    this.fitting = false;
    this.verdict = 'hold';
    this.nudged = false;
    this.still?.close();
    this.still = null;
  }
  /** In the frame's own pixels. */
  nudge(dx: number, dy: number) {
    if (!this.worn) return;
    this.nudged = true;
    this.worn.tracker.move(dx / this.worn.tracker.scale, dy / this.worn.tracker.scale);
  }
  pinch(by: number) {
    this.nudged = true;
    this.worn?.tracker.resize(by);
  }

  /** Waits for a smile worth fitting to. */
  private look(frame: ImageBitmap, face: Face | null, now: number): Prompt {
    if (!face) return 'face';
    const { L, R } = face;
    const mouth = gapBetween(L, 78, 308);
    if (mouth < 60) return 'closer';
    if (Math.abs(yawOf(R)) > 0.24 || Math.abs(pitchOf(R)) > 0.45) return 'straight';
    if (gapBetween(L, 13, 14) / mouth < 0.09) {
      this.verdict = 'hold';
      return 'smile';
    }
    this.try(frame, face, now, GOOD_SMILE);
    return this.verdict;
  }

  /** A clearer smile later on replaces the fit, unless they moved it by hand. */
  private improve(frame: ImageBitmap, face: Face, now: number) {
    if (this.nudged || this.fitting || this.tries >= TRIES || this.best >= GREAT_SMILE || now - this.triedAt < 1200) return;
    const { L, R } = face;
    if (gapBetween(L, 13, 14) / gapBetween(L, 78, 308) < 0.12 || Math.abs(yawOf(R)) > 0.2) return;
    this.tries++;
    this.try(frame, face, now, this.best * 1.06);
  }

  private try(frame: ImageBitmap, face: Face, now: number, least: number) {
    if (this.fitting) return;
    this.fitting = true;
    const { round } = this;
    const patch = patchOf(frame, face.L);
    const mouth = level(frame, face.L);
    void this.fitter.fit({ mouth, least }).then(({ worn, quality }) => {
      if (round !== this.round) return;
      this.fitting = false;
      this.triedAt = now;
      if (!worn) this.verdict = 'bigger';
      else if (!this.nudged) this.settle(new Tracker(patch, face, mouth, worn.boxes, worn.centre), worn, quality);
    });
  }

  private settle(tracker: Tracker, { light, tint }: { light: number; tint: number[] }, quality: number) {
    this.justFitted = !this.worn;
    if (!this.worn) this.tries = 0;
    this.worn = { tracker, light, tint };
    this.best = quality;
  }

  private follow(frame: ImageBitmap, face: Face, now: number): Worn {
    const { tracker, light, tint } = this.worn!;
    const { L } = face;
    const mouth = gapBetween(L, 78, 308);
    return {
      lips: INNER_LIPS.flatMap((i) => [L[i][0], L[i][1]]),
      mouth,
      open: clamp((gapBetween(L, 13, 14) / mouth - 0.055) / 0.05, 0, 1),
      pose: tracker.follow(frame, face, now),
      boxes: tracker.boxes,
      light,
      tint,
    };
  }
}

export async function answer(analyst: Analyst, ask: Ask): Promise<Seen | null> {
  switch (ask.type) {
    case 'frame': {
      const seen = analyst.frame(ask.frame, ask.id, ask.now, ask.filming);
      ask.frame.close();
      return seen;
    }
    case 'still':
      return analyst.photo(ask.frame, ask.id);
    case 'nudge':
      analyst.nudge(ask.dx, ask.dy);
      return analyst.onPhoto ? analyst.again(-1) : null;
    case 'pinch':
      analyst.pinch(ask.by);
      return analyst.onPhoto ? analyst.again(-1) : null;
    case 'refit':
      analyst.refit();
      return null;
  }
}
