import { Writable } from 'node:stream';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Like stalePage, for the builder: a tab opened before a deploy asks for a builder file that is gone.
let missing = true;
vi.mock('../../components/landing/LandingPage', () => ({ default: () => null }));
vi.mock('../../components/HumanCheck', () => ({ default: () => null }));
vi.mock('../../components/creator/CreatorShell', () => ({ CreatorShell: () => null }));
vi.mock('../tenant/ownSite', () => ({ OwnSiteTenant: ({ children }: { children: ReactNode }) => children }));
// loadable starts in an effect, which a server render never runs: load the same file the lazy way.
vi.mock('../loadable', () => ({
  loadable: (load: () => Promise<{ default: ComponentType }>) => {
    const Page = lazy(load);
    return () => <Suspense fallback={null}><Page /></Suspense>;
  },
}));

const reload = vi.fn();
beforeEach(() => {
  reload.mockClear();
  missing = true;
  const stored = new Map<string, string>();
  vi.stubGlobal('window', {
    location: { reload },
    sessionStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

/** Opens a builder address in a freshly loaded app; what it showed and any missing-file error. */
async function open(path: string) {
  vi.resetModules();
  const file = () => {
    if (missing) throw new TypeError('Failed to fetch dynamically imported module');
    return { default: () => <h1>Builder</h1> };
  };
  vi.doMock('../../components/creator/CreatorApp', file);
  vi.doMock('../../components/ShopPage', file);
  const { default: App } = await import('../../App');
  const errors: string[] = [];
  let html = '';
  const out = new Writable({ write: (chunk, _, done) => ((html += chunk), done()) });
  const stream = renderToPipeableStream(
    <MemoryRouter initialEntries={[path]}><App /></MemoryRouter>,
    { onError: (error) => void errors.push(String((error as { cause?: unknown }).cause ?? error)) },
  );
  stream.pipe(out);
  await new Promise((resolve) => setTimeout(resolve, 100));
  stream.abort();
  return { html, errors: errors.filter((message) => message.includes('dynamically imported')) };
}

it.each(['/configurator', '/b/some-shop'])('%s reloads once when its file is gone, then opens', async (path) => {
  expect((await open(path)).errors).toEqual([]);
  expect(reload).toHaveBeenCalledTimes(1);
  missing = false;
  expect((await open(path)).html).toContain('Builder');
  expect(reload).toHaveBeenCalledTimes(1);
});

it.each(['/configurator', '/b/some-shop'])('%s fails as before when the file is still missing after the reload', async (path) => {
  await open(path);
  expect((await open(path)).errors).toHaveLength(1);
  expect(reload).toHaveBeenCalledTimes(1);
});
