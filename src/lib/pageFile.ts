// A deploy replaces the page files, so a tab opened before it can ask for one that is gone. Left alone
// that is a blank page; loading the address again gets the new version.
const RELOADED_KEY = 'vvs-page-reloaded';

/** For lazy(): loads a page's code, or reloads the tab (once) when its file can't be fetched. */
export const pageFile = <T>(load: () => Promise<T>) => (): Promise<T> =>
  load().then(
    (page) => {
      try {
        window.sessionStorage.removeItem(RELOADED_KEY);
      } catch {
        // Storage blocked: there was no mark to clear.
      }
      return page;
    },
    (error) => {
      try {
        if (window.sessionStorage.getItem(RELOADED_KEY)) throw error;
        window.sessionStorage.setItem(RELOADED_KEY, '1');
      } catch {
        // Already tried, or storage is blocked and a reload could loop.
        throw error;
      }
      window.location.reload();
      return new Promise<T>(() => undefined); // Nothing to show: the tab is on its way out.
    },
  );
