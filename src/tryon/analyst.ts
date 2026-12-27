import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { findFace } from './faces';
import type { Fitted, Fitter } from './fitting';
import { clamp, gapBetween, INNER_LIPS, level, type Box } from './mouth';
import { hintOf, patchOf, pitchOf, placeOf, toLevel, Tracker, yawOf, type Face, type Pose } from './track';

// Looks at frames: finds the face, waits for a smile to fit to, then follows the teeth. It runs in its own
// thread where it can (analyst.worker.ts), so nothing here ever holds up the camera on screen.

/** What to tell them while the teeth aren't found yet. */
export type Prompt = 'wait' | 'face' | 'closer' | 'straight' | 'smile' | 'bigger' | 'hold';
/** Where the set goes in one frame. */
/** `fit`: goes up with every new fit: places from two different fits have no middle. */
export type Worn = { fit: number; lips: number[]; mouth: number; open: number; pose: Pose; boxes: Box[]; light: number; tint: number[] };
export type Seen = { id: number; prompt?: Prompt; worn?: Worn; /** The set has just gone on. */ fitted?: boolean };
export type Ask =
  | { type: 'frame'; id: number; now: number; frame: ImageBitmap; filming: boolean }
  | { type: 'still'; id: number; frame: ImageBitmap }
  | { type: 'nudge'; dx: number; dy: number }
  | { type: 'pinch'; by: number }
  | { type: 'refit' };

/** The lips this far apart, as a share of the mouth's width: a smile, not talk. */
const SMILE = 0.14;
/** A fit scoring this much is on their teeth for certain. */
const SURE = 7;
/** The set is checked against a fresh fit in the same frame: often at first, then now and again. */
const CHECK_MS = { early: 300, later: 900, earlyFor: 4000 };

export class Analyst {
  private worn: { tracker: Tracker; score: number; light: number; tint: number[] } | null = null;
  private fitting = false;
  private verdict: Prompt = 'hold';
  private triedAt = 0;
  private wornAt = 0;
  private nudged = false;
  /** Goes up when they start over, so an older fit still on its way is dropped. */
  private round = 0;
  private justFitted = false;
  private fits = 0;
  /** Where this person's teeth lie against what their face says, in tooth widths, from the surest fit so far. */
  private known: { x: number; y: number; width: number; score: number } | null = null;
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
      seen.worn = this.follow(frame, face, now);
      if (!filming) this.check(frame, face, seen.worn, now);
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
    const { worn } = await this.fitter.fit({ mouth, hint: hintOf(face, mouth), photo: true });
    if (!worn) return { id };
    this.settle(new Tracker(patch, face, mouth, worn.boxes, worn.centre), worn);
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
    this.known = null;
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
    if (gapBetween(L, 13, 14) / mouth < SMILE) {
      this.verdict = 'hold';
      return 'smile';
    }
    if (!this.fitting) this.fit(frame, face, now);
    return this.verdict;
  }

  /** Is the set still where the teeth are? A fresh fit to this frame takes over when it is plainly better in it. */
  private check(frame: ImageBitmap, face: Face, worn: Worn, now: number) {
    const wait = now - this.wornAt < CHECK_MS.earlyFor ? CHECK_MS.early : CHECK_MS.later;
    if (this.nudged || this.fitting || now - this.triedAt < wait) return;
    const { L, R } = face;
    if (gapBetween(L, 13, 14) / gapBetween(L, 78, 308) < SMILE || Math.abs(yawOf(R)) > 0.24) return;
    this.fit(frame, face, now, worn);
  }

  private fit(frame: ImageBitmap, face: Face, now: number, on?: Worn) {
    this.fitting = true;
    this.triedAt = now;
    const { round } = this;
    const patch = patchOf(frame, face.L);
    const mouth = level(frame, face.L);
    const at = (x: number, y: number) => toLevel(mouth, placeOf(on!.pose, x, y));
    const boxes = on?.boxes.map((b): Box => {
      const [x, y] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
      return [at(b[0], y)[0], at(x, b[1])[1], at(b[2], y)[0], at(x, b[3])[1]];
    });
    const face0 = hintOf(face, mouth);
    const { known } = this;
    const hint = known ? { x: face0.x + known.x * face0.width, y: face0.y + known.y * face0.width, width: face0.width * known.width } : face0;
    void this.fitter.fit({ mouth, hint, on: boxes && { boxes, score: this.worn!.score } }).then(({ worn }: Fitted) => {
      if (round !== this.round) return;
      this.fitting = false;
      if (worn && !this.nudged) {
        this.settle(new Tracker(patch, face, mouth, worn.boxes, worn.centre), worn, now);
        if (worn.score > Math.max(SURE, known?.score ?? 0)) this.known = { x: (worn.centre - face0.x) / face0.width, y: (worn.edge - face0.y) / face0.width, width: worn.width / face0.width, score: worn.score };
      }
      else if (!this.worn) this.verdict = 'bigger';
    });
  }

  private settle(tracker: Tracker, { score, light, tint }: { score: number; light: number; tint: number[] }, now = 0) {
    this.justFitted = !this.worn;
    if (!this.worn) this.wornAt = now;
    this.worn = { tracker, score, light, tint };
    this.fits++;
  }

  private follow(frame: ImageBitmap, face: Face, now: number): Worn {
    const { tracker, light, tint } = this.worn!;
    const { L } = face;
    const mouth = gapBetween(L, 78, 308);
    return {
      fit: this.fits,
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
