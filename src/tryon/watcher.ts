import { Analyst, answer, type Ask, type Seen } from './analyst';
import type { Word } from './analyst.worker';
import { faceFinder } from './faces';
import { startFitter } from './fitting';

// The page's line to the analyst: in its own thread where the browser can, on the page where it can't
// (Safari before 17 has no WebGL off the page).

export type Watcher = { ask: (ask: Ask, move?: Transferable[]) => void; onSeen: (seen: Seen) => void; close: () => void; ownThread: boolean };

const threadsDraw = () => {
  try {
    return typeof Worker !== 'undefined' && Boolean(new OffscreenCanvas(1, 1).getContext('webgl2'));
  } catch {
    return false;
  }
};

function inThread(): Promise<Watcher> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./analyst.worker.ts', import.meta.url), { type: 'module' });
    const watcher: Watcher = { ask: (ask, move = []) => worker.postMessage(ask, move), onSeen: () => undefined, close: () => worker.terminate(), ownThread: true };
    const fail = () => {
      worker.terminate();
      reject(new Error('No thread'));
    };
    worker.onerror = fail;
    worker.onmessage = (event: MessageEvent<Word>) => {
      if (event.data.type === 'ready') resolve(watcher);
      else if (event.data.type === 'failed') fail();
      else watcher.onSeen(event.data.seen);
    };
  });
}

async function onPage(): Promise<Watcher> {
  const finder = await faceFinder();
  const fitter = startFitter();
  const analyst = new Analyst(finder, fitter);
  const watcher: Watcher = {
    ask: (ask) => void answer(analyst, ask).then((seen) => seen && watcher.onSeen(seen)),
    onSeen: () => undefined,
    close: () => fitter.close(),
    ownThread: false,
  };
  return watcher;
}

let waiting: Promise<Watcher> | null = null;
/** Starts the downloads early, so the camera opens onto a set that is ready. */
export function warmWatcher(): Promise<Watcher> {
  if (!waiting) {
    waiting = threadsDraw() ? inThread().catch(onPage) : onPage();
    waiting.catch(() => (waiting = null));
  }
  return waiting;
}
/** Hands the warm one over: each try-on has its own. */
export function takeWatcher(): Promise<Watcher> {
  const mine = warmWatcher();
  waiting = null;
  return mine;
}
