import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyticsContextFrom, trackServerEvent } from '../analytics';

// MAG-244: server-side events go to PostHog and Mixpanel under the same names; internal traffic never goes out.

afterEach(() => vi.unstubAllGlobals());

const both = { POSTHOG_PROJECT_TOKEN: 'phc_test', POSTHOG_HOST: 'https://ph.test', MIXPANEL_PROJECT_TOKEN: 'mp_test' };
const sent = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(([url, init]) => ({ url: String(url), init: init as RequestInit }));

describe('analyticsContextFrom: what the browser sends is checked, not trusted', () => {
  it('keeps a distinct id and the UTM values, and drops anything else', () => {
    const context = analyticsContextFrom({
      distinct_id: 'visitor-1',
      internal: true,
      utm: { utm_source: 'ig', utm_medium: 'story', utm_evil: 'x', utm_term: 42 },
    });
    expect(context).toEqual({ distinctId: 'visitor-1', internal: true, utm: { utm_source: 'ig', utm_medium: 'story' } });
  });

  it('treats anything but true as not internal, and missing input as empty', () => {
    expect(analyticsContextFrom({ internal: 'yes' }).internal).toBe(false);
    expect(analyticsContextFrom(undefined)).toEqual({ internal: false, utm: {} });
    expect(analyticsContextFrom('nope')).toEqual({ internal: false, utm: {} });
  });

  it('caps the distinct id', () => {
    expect(analyticsContextFrom({ distinct_id: 'x'.repeat(500) }).distinctId).toHaveLength(200);
  });
});

describe('trackServerEvent', () => {
  it('sends nothing without tokens', async () => {
    const fetch = vi.fn(async () => new Response('1'));
    vi.stubGlobal('fetch', fetch);
    await trackServerEvent({}, 'lead_submitted', { tenant: 'icebox' }, undefined, 'lead:1');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends nothing for internal traffic, to either destination', async () => {
    const fetch = vi.fn(async () => new Response('1'));
    vi.stubGlobal('fetch', fetch);
    await trackServerEvent(both, 'lead_submitted', { tenant: 'icebox' }, { internal: true, utm: {} }, 'lead:1');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends the same event name to PostHog and Mixpanel, with the visitor’s id and UTM values', async () => {
    const fetch = vi.fn(async () => new Response('1'));
    vi.stubGlobal('fetch', fetch);
    await trackServerEvent(both, 'lead_submitted', { tenant: 'icebox', total: 1440 }, { distinctId: 'visitor-9', internal: false, utm: { utm_source: 'ig' } }, 'lead:1');
    const [posthog, mixpanel] = sent(fetch);

    expect(posthog.url).toBe('https://ph.test/i/v0/e/');
    const phBody = JSON.parse(String(posthog.init.body));
    expect(phBody).toMatchObject({ api_key: 'phc_test', event: 'lead_submitted', distinct_id: 'visitor-9', properties: { tenant: 'icebox', total: 1440, utm_source: 'ig', traffic_type: 'external' } });

    expect(mixpanel.url).toBe('https://api.mixpanel.com/track');
    const params = new URLSearchParams(String(mixpanel.init.body));
    const [mpEvent] = JSON.parse(Buffer.from(params.get('data') ?? '', 'base64').toString('utf8'));
    expect(mpEvent).toMatchObject({ event: 'lead_submitted', properties: { token: 'mp_test', distinct_id: 'visitor-9', tenant: 'icebox', utm_source: 'ig' } });
  });

  it('falls back to a stable id for the record when the browser sent none', async () => {
    const fetch = vi.fn(async () => new Response('1'));
    vi.stubGlobal('fetch', fetch);
    await trackServerEvent(both, 'deposit_paid', { tenant: 'icebox', amount: 100 }, undefined, 'lead:abc');
    expect(JSON.parse(String(sent(fetch)[0].init.body)).distinct_id).toBe('lead:abc');
  });

  it('never throws, even when both destinations fail', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    await expect(trackServerEvent(both, 'subscription_started', { tenant: 'icebox' }, undefined, 'tenant:1')).resolves.toBeUndefined();
  });
});

describe('first touch and person updates (funnel attribution)', () => {
  it('keeps only the known first-touch keys', async () => {
    const { analyticsContextFrom } = await import('../analytics');
    const ctx = analyticsContextFrom({ distinct_id: 'shopper_x', utm: {}, first_touch: { first_utm_source: 'tiktok', first_utm_content: 'ep01', phone: '+1404' } });
    expect(ctx.firstTouch).toEqual({ first_utm_source: 'tiktok', first_utm_content: 'ep01' });
    expect(analyticsContextFrom({}).firstTouch).toBeUndefined();
  });
  it('sends $set and $set_once to PostHog only for a known visitor', async () => {
    const { trackServerEvent } = await import('../analytics');
    const calls: { body: string }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
      calls.push({ body: init.body });
      return new Response('{}');
    }) as unknown as typeof fetch;
    try {
      const env = { POSTHOG_PROJECT_TOKEN: 'phc_test' };
      await trackServerEvent(env, 'lead_submitted', { total: 500 }, { distinctId: 'shopper_x', internal: false, utm: { utm_source: 'instagram' }, firstTouch: { first_utm_source: 'tiktok' } }, 'lead:1', { set: { last_lead_total: 500 }, setOnce: { first_lead_at: 'now' } });
      const sent = JSON.parse(calls[0].body);
      expect(sent.distinct_id).toBe('shopper_x');
      expect(sent.properties).toMatchObject({ utm_source: 'instagram', first_utm_source: 'tiktok', $set: { last_lead_total: 500 }, $set_once: { first_lead_at: 'now' } });
      calls.length = 0;
      await trackServerEvent(env, 'lead_submitted', {}, { internal: false, utm: {} }, 'lead:2', { set: { a: 1 } });
      expect(JSON.parse(calls[0].body).properties.$set).toBeUndefined();
    } finally {
      globalThis.fetch = original;
    }
  });
});
