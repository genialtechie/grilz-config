import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendEmail } from '../email';

// Resend, stubbed at the network edge: a retry must never become a second email.
const env = { RESEND_API_KEY: 'test', RESEND_BASE_URL: 'https://resend.test' };
const email = { fromName: 'VVS Lab', to: ['a@test.com'], subject: 's', html: 'h', text: 't' };

function stub(answer: (call: number) => Response) {
  const calls: { key: string | null; signal: AbortSignal | null | undefined }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    calls.push({ key: new Headers(init?.headers).get('idempotency-key'), signal: init?.signal });
    return answer(calls.length);
  }));
  return calls;
}

describe('sending email', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const send = async (patch = {}) => {
    const sent = sendEmail({ ...email, ...patch }, env);
    await vi.advanceTimersByTimeAsync(2000);
    return sent;
  };

  it('retries with the same key and a time limit, so a lost answer sends one email', async () => {
    const calls = stub((call) => {
      if (call === 1) throw new TypeError('fetch failed');
      return Response.json({ id: 'e1' });
    });
    expect(await send()).toEqual({ ok: true, id: 'e1' });
    expect(calls).toHaveLength(2);
    expect(calls[0].key).toBeTruthy();
    expect(calls[1].key).toBe(calls[0].key);
    expect(calls.every((call) => call.signal instanceof AbortSignal)).toBe(true);
    await send();
    expect(calls[2].key).not.toBe(calls[0].key);
  });

  it('does not call it failed when the first try is still going through', async () => {
    stub((call) => {
      if (call === 1) throw new TypeError('fetch failed');
      return Response.json({ message: 'in progress' }, { status: 409 });
    });
    expect(await send()).toMatchObject({ ok: true });
  });

  it('uses the caller’s key when it has one, and does not retry a refusal', async () => {
    const calls = stub(() => Response.json({ message: 'bad address' }, { status: 422 }));
    expect(await send({ idempotencyKey: 'lead-1' })).toMatchObject({ ok: false, reason: 'rejected' });
    expect(calls.map((call) => call.key)).toEqual(['lead-1']);
  });
});
