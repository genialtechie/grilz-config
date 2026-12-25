import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestRender } from '../hooks/useAiRender';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const signal = new AbortController().signal;
const lead = { leadId: 'lead-1', token: 'token-1' };

afterEach(() => vi.unstubAllGlobals());

describe('requestRender', () => {
  const stub = (...replies: Response[]) => {
    const fetchMock = vi.fn<typeof fetch>(async () => replies.shift()!);
    vi.stubGlobal('fetch', fetchMock);
    return { sent: () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init!.body))) };
  };

  it('attaches the photo to the lead', async () => {
    const { sent } = stub(reply(200, { image: 'photo' }));
    expect((await requestRender({ tenant: 'shop' }, lead, signal)).status).toBe(200);
    expect(sent()).toEqual([{ tenant: 'shop', leadId: 'lead-1', leadToken: 'token-1' }]);
  });

  it.each([[409, 'done'], [403, undefined]])('still makes the photo for the shopper when the lead no longer takes one (%i)', async (status, code) => {
    const { sent } = stub(reply(status, { error: 'no', code }), reply(200, { image: 'photo' }));
    expect((await requestRender({ tenant: 'shop' }, lead, signal)).status).toBe(200);
    expect(sent()[1]).toEqual({ tenant: 'shop' });
  });

  it('does not repeat any other refusal, or one without a lead', async () => {
    const paused = stub(reply(503, { code: 'paused' }));
    expect((await requestRender({ tenant: 'shop' }, lead, signal)).status).toBe(503);
    expect(paused.sent()).toHaveLength(1);
    const refused = stub(reply(403, {}));
    expect((await requestRender({ tenant: 'shop' }, null, signal)).status).toBe(403);
    expect(refused.sent()).toHaveLength(1);
  });
});
