import { fitSmile, type FitJob } from './fitting';

self.onmessage = (event: MessageEvent<FitJob>) => self.postMessage(fitSmile(event.data));
