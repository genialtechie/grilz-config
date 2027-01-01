import { Writable } from 'node:stream';
import { renderToPipeableStream } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// A tab left open across a deploy asks for a page file the new version no longer has.
let missing = true;
vi.mock('../../components/landing/LandingPage', () => ({ default: () => null }));
vi.mock('../../components/HumanCheck', () => ({ default: () => null }));
vi.mock('../tenant/ownSite', () => ({ OwnSiteTenant: () => null }));

const reload = vi.fn();
let stored: Map<string, string>;
beforeEach(() => {
  reload.mockClear();
  missing = true;
  stored = new Map();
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

/** Opens /jewelers in a freshly loaded app; what it showed and any error it ended with. */
async function openJewelers() {
  vi.resetModules();
  vi.doMock('../../components/landing/JewelersPage', () => {
    if (missing) throw new TypeError('Failed to fetch dynamically imported module');
    return { default: () => <h1>For jewelers</h1> };
  });
  const { default: App } = await import('../../App');
  const errors: string[] = [];
  let html = '';
  const out = new Writable({ write: (chunk, _, done) => ((html += chunk), done()) });
  const stream = renderToPipeableStream(
    <MemoryRouter initialEntries={['/jewelers']}><App /></MemoryRouter>,
    { onError: (error) => void errors.push(String((error as { cause?: unknown }).cause ?? error)) },
  );
  stream.pipe(out);
  await new Promise((resolve) => setTimeout(resolve, 100));
  stream.abort();
  return { html, errors: errors.filter((message) => message.includes('dynamically imported')) };
}

it('loads the new version when the page file is gone, instead of going blank', async () => {
  const { errors } = await openJewelers();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(errors).toEqual([]);
});

it('reloads once only: a file that is still missing fails as before', async () => {
  await openJewelers();
  const { errors } = await openJewelers();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(errors).toHaveLength(1);
});

it('shows the page after the reload, and can recover again at the next deploy', async () => {
  await openJewelers();
  missing = false;
  expect((await openJewelers()).html).toContain('For jewelers');
  missing = true;
  await openJewelers();
  expect(reload).toHaveBeenCalledTimes(2);
});

it('does not reload when the browser blocks storage, so it can never loop', async () => {
  vi.stubGlobal('window', { location: { reload }, get sessionStorage() { throw new Error('blocked'); } });
  const { errors } = await openJewelers();
  expect(reload).not.toHaveBeenCalled();
  expect(errors).toHaveLength(1);
});
