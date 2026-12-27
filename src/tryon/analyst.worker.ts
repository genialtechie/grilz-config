import { Analyst, answer, type Ask, type Seen } from './analyst';
import { faceFinder } from './faces';
import { startFitter } from './fitting';

/** What this thread says: it is ready, it can't run here, or what it saw. */
export type Word = { type: 'ready' } | { type: 'failed' } | { type: 'seen'; seen: Seen };
const say = (word: Word) => self.postMessage(word);

// A module worker (the dev server's) has no importScripts, which the face finder loads its engine with.
const scope = self as unknown as { importScripts: (...urls: string[]) => void };
const native = scope.importScripts?.bind(self);
scope.importScripts = (...urls) => {
  try {
    native(...urls);
  } catch {
    for (const url of urls) {
      const request = new XMLHttpRequest();
      request.open('GET', url, false);
      request.send();
      (0, eval)(`${request.responseText};globalThis.ModuleFactory=ModuleFactory`);
    }
  }
};

const analyst = faceFinder().then((finder) => new Analyst(finder, startFitter()));
analyst.then(
  () => say({ type: 'ready' }),
  () => say({ type: 'failed' }),
);
self.onmessage = async (event: MessageEvent<Ask>) => {
  const seen = await answer(await analyst, event.data);
  if (seen) say({ type: 'seen', seen });
};
