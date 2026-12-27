import { fitRow, readMouth, smileQuality, snapRow, toothLight, type Box, type Level } from './mouth';

// Fitting six teeth to one smile takes a few tenths of a second on a phone, so it has its own thread
// (fitting.worker.ts): the camera and the tracking carry on meanwhile.

export type FitJob = { mouth: Level; /** Worth a careful fit only from this quality up. */ least: number };
export type Fitted = { quality: number; /** Absent when the smile wasn't good enough. */ worn?: { boxes: Box[]; centre: number; light: number; tint: number[] } };

export function fitSmile({ mouth, least }: FitJob): Fitted {
  const maps = readMouth(mouth);
  const quick = fitRow(maps, true);
  const promise = quick ? smileQuality(quick, maps) : 0;
  if (promise < least) return { quality: promise };
  const fit = fitRow(maps)!;
  const quality = smileQuality(fit, maps);
  if (quality < least) return { quality };
  const boxes = snapRow(fit.row, maps);
  return { quality, worn: { boxes, centre: fit.row[0], ...toothLight(boxes, maps, mouth) } };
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
