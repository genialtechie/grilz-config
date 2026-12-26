import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mixpanel's SDK downloads after the page has loaded. Nothing that happens before then may be lost, reordered or
// stamped with the wrong time, and internal traffic must never download it.
const calls: [string, ...unknown[]][] = [];
const record = (name: string) => (...args: unknown[]) => void calls.push([name, ...args]);
let blocked = false;

vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), get_distinct_id: () => 'anon' } }));
vi.mock('mixpanel-browser', () => ({
  get default() {
    if (blocked) throw new Error('blocked');
    return { init: record('init'), track: record('track'), set_group: record('set_group'), people: { set: record('people.set'), set_once: record('people.set_once') } };
  },
}));

const storage = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
};
let onLoad: (() => void) | undefined;

const open = async (href = 'https://vvslab.io/') => {
  vi.stubGlobal('window', {
    location: new URL(href),
    history: { state: null, replaceState: vi.fn() },
    localStorage: storage(),
    sessionStorage: storage(),
    addEventListener: (_: string, fn: () => void) => void (onLoad = fn),
  });
  vi.stubGlobal('document', { referrer: '', readyState: 'loading' });
  vi.stubGlobal('navigator', { webdriver: false });
  return import('../analytics');
};
const settle = () => vi.waitFor(() => expect(calls.some(([name]) => name === 'track')).toBe(true));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_MIXPANEL_PROJECT_TOKEN', 'token');
  calls.length = 0;
  onLoad = undefined;
  blocked = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('Mixpanel loads after the page', () => {
  it('holds events until the SDK is in, then sends them in order with the time they happened', async () => {
    const analytics = await open();
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    analytics.initMixpanel();
    analytics.withMixpanel((mp) => mp.set_group('tenant', 'shop'));
    analytics.trackAnalyticsEvent('first');
    vi.mocked(Date.now).mockReturnValue(5_000_000);
    expect(calls).toEqual([]);
    onLoad?.();
    await settle();
    expect(calls.map(([name]) => name)).toEqual(['init', 'people.set_once', 'people.set', 'set_group', 'track']);
    expect(calls[4][1]).toBe('first');
    expect(calls[4][2]).toMatchObject({ time: 1_000 });
    analytics.trackAnalyticsEvent('second');
    expect(calls.at(-1)?.[1]).toBe('second');
    vi.mocked(Date.now).mockRestore();
  });

  it('never loads for internal traffic', async () => {
    const analytics = await open('https://vvslab.io/?mp_internal=1');
    analytics.initMixpanel();
    analytics.trackAnalyticsEvent('qa');
    expect(onLoad).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('a blocked SDK never breaks the page', async () => {
    blocked = true;
    const analytics = await open();
    analytics.initMixpanel();
    analytics.trackAnalyticsEvent('first');
    onLoad?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(() => analytics.trackAnalyticsEvent('second')).not.toThrow();
    expect(calls).toEqual([]);
  });
});
