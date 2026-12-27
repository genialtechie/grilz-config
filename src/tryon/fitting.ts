import { fitRow, readMouth, scoreBoxes, snapRow, toothInView, toothLight, type Box, type Hint, type Level } from './mouth';

// Fitting six teeth to one smile takes a few tenths of a second on a phone, so it has its own thread
// (fitting.worker.ts): the camera and the tracking carry on meanwhile.

export type FitJob = {
  mouth: Level;
  hint: Hint;
  /** Where the set that is on now lies in this same picture. A new fit has to beat it here. */
  on?: { boxes: Box[]; /** How well it scored in the picture it was fitted to. */ score: number };
  /** A photo is taken as it is: a smaller smile will do. */
  photo?: boolean;
};
export type Fitted = {
  why?: 'hidden' | 'kept';
  worn?: { boxes: Box[]; centre: number; edge: number; width: number; score: number; light: number; tint: number[] };
};

/** How much of the front four must show before anything is fitted to them. */
const IN_VIEW = 0.6;
const IN_VIEW_IN_A_PHOTO = 0.4;
/** By how much a new fit has to be better than the one that is on, seen in the same picture. */
const BETTER = 0.7;
/** Below this the six boxes aren't really on teeth. */
const LEAST = 3;

export function fitSmile({ mouth, hint, on, photo }: FitJob): Fitted {
  const maps = readMouth(mouth);
  const fit = fitRow(maps, hint);
  if (!fit) return { why: 'hidden' };
  const boxes = snapRow(fit.row, maps);
  const score = scoreBoxes(boxes, maps);
  if (toothInView(boxes, maps) < (photo ? IN_VIEW_IN_A_PHOTO : IN_VIEW) || (!photo && score < LEAST)) return { why: 'hidden' };
  if (on) {
    const now = scoreBoxes(on.boxes, maps);
    // A picture with a less certain fit (teeth shut, a blur) may only put right a set that is plainly off.
    const certain = score > on.score * 0.8 || now < score * 0.5;
    if (score < now + BETTER || !certain) return { why: 'kept' };
  }
  return { worn: { boxes, centre: fit.row[0], edge: fit.row[2], width: fit.row[1], score, ...toothLight(boxes, maps, mouth) } };
}

export type Fitter = { fit: (job: FitJob) => Promise<Fitted>; close: () => void };

export function startFitter(): Fitter {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./fitting.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    // No threads here: it runs in place, with a pause.
  }
  let waiting: { job: FitJob; done: (fitted: Fitted) => void } | null = null;
  const answer = (fitted: Fitted) => {
    waiting?.done(fitted);
    waiting = null;
  };
  if (worker) {
    worker.onmessage = (event: MessageEvent<Fitted>) => answer(event.data);
    worker.onerror = () => {
      worker = null;
      if (waiting) answer(fitSmile(waiting.job));
    };
  }
  return {
    fit: (job) =>
      new Promise((done) => {
        waiting = { job, done };
        if (worker) worker.postMessage(job);
        else setTimeout(() => answer(fitSmile(job)), 0);
      }),
    close: () => worker?.terminate(),
  };
}
