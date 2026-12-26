import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const user = { phoneNumber: '+15550123456', getIdToken: vi.fn() };
vi.mock('firebase/app', () => ({ getApps: () => [{}], initializeApp: () => ({}) }));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ useDeviceLanguage: () => undefined, authStateReady: async () => undefined, currentUser: user }) }));
vi.mock('../analytics', () => ({ identifyShopper: () => undefined }));

const KEY = 'vvs-verified-phone';
const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp }))}.s`;
const old = jwt(1);
const store = new Map<string, string>();
let storageFull = false;
const ask = { tenant: 'test', words: 'iced', phoneToken: old };

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_FIREBASE_API_KEY', 'key');
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'project');
  storageFull = false;
  store.clear();
  store.set(KEY, JSON.stringify({ phone: '5550123456', token: old }));
  user.getIdToken.mockReset();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (storageFull) throw new Error('QuotaExceededError');
      store.set(key, value);
    },
    removeItem: (key: string) => void store.delete(key),
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('a verified phone whose hour-old proof needs refreshing', () => {
  it('is kept when the connection drops', async () => {
    user.getIdToken.mockRejectedValue(Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }));
    const { describeBuild } = await import('../describe');
    expect(await describeBuild(ask)).toEqual({ ok: false, error: 'No connection. Try again.', code: 'failed' });
    expect(store.has(KEY)).toBe(true);
    // The send flow still falls back to the stored token.
    const { freshPhoneToken } = await import('../phoneAuth');
    expect(await freshPhoneToken()).toBeNull();
  });

  it('is asked for a new code when Firebase ended the sign-in', async () => {
    user.getIdToken.mockRejectedValue(Object.assign(new Error('expired'), { code: 'auth/user-token-expired' }));
    const { describeBuild } = await import('../describe');
    expect(await describeBuild(ask)).toMatchObject({ ok: false, code: 'unverified' });
    expect(store.has(KEY)).toBe(false);
  });

  it('uses the new token even when it can’t be stored', async () => {
    storageFull = true;
    user.getIdToken.mockResolvedValue('new-token');
    const { describeBuild } = await import('../describe');
    expect(await describeBuild(ask)).toEqual({ ok: true });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string).phoneToken).toBe('new-token');
  });
});
