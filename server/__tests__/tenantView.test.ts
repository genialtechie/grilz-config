import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseTenantConfig, type TenantConfig } from '../../src/lib/tenant/schema';
import { latestSpot } from '../metalPrices';
import { handlePreview } from '../preview';
import { getPublishedTenant, publicTenant, TENANT_ZERO } from '../tenants';

vi.mock('../metalPrices', () => ({ latestSpot: vi.fn() }));

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const spot = { asOf: '2026-12-24', gold: 4000, silver: 60, platinum: 1500 };
const market = { enabled: true, gramsPerTooth: { yellow: 1.5 }, labourPerTooth: { yellow: 40 }, markupPercent: 35 };
const config = { ...TENANT_ZERO.config, pricing: { ...TENANT_ZERO.config.pricing, market } } as TenantConfig;

afterEach(() => vi.unstubAllGlobals());

describe('publicTenant: a shop’s costs stay with the shop', () => {
  const quote = { ...spot, perTooth: { '14k-yellow': 200 } };
  const view = (enabled: boolean) => publicTenant({ ...TENANT_ZERO, config: { ...config, pricing: { ...config.pricing, market: { ...market, enabled, quote } } } as TenantConfig });

  it('sends the quote, not the grams, labour and markup, and the builder still accepts it', () => {
    const sent = view(true).config;
    expect(sent.pricing.market).toEqual({ enabled: true, quote, gramsPerTooth: {}, labourPerTooth: {}, markupPercent: 0 });
    const parsed = parseTenantConfig(JSON.parse(JSON.stringify(sent)));
    expect(parsed.ok && parsed.config.pricing.market?.quote).toEqual(quote);
  });

  it('sends nothing about the market when it is switched off or was never set', () => {
    expect(view(false).config.pricing).not.toHaveProperty('market');
    expect(publicTenant(TENANT_ZERO).config.pricing).toEqual(TENANT_ZERO.config.pricing);
  });
});

describe('handlePreview: a draft shows what customers will see', () => {
  it('prices metal from the market and shows the promo field', async () => {
    vi.mocked(latestSpot).mockResolvedValue(spot as never);
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'u1' });
      if (url.includes('/platform_admins')) return new Response(null, { status: 200, headers: { 'content-range': '*/0' } });
      if (url.includes('/members')) return Response.json([{ user_id: 'u1' }]);
      if (url.includes('/tenant_configs')) return Response.json([{ version: 4, config }]);
      if (url.includes('/tenants')) return Response.json([{ id: 't1', slug: 'gold-draft', kind: 'shop', status: 'live' }]);
      if (url.includes('/promo_codes')) return Response.json([{ id: 'p1' }]);
      return new Response('unexpected', { status: 500 });
    }));
    const { status, body } = await handlePreview('gold-draft', 4, 'token', env);
    expect(status).toBe(200);
    const view = body as ReturnType<typeof publicTenant>;
    expect(Object.keys(view.config.pricing.market?.quote?.perTooth ?? {})).not.toHaveLength(0);
    expect(view.promos).toBe(true);
  });
});

describe('getPublishedTenant on a cache miss', () => {
  it('asks for the metal prices and the promo codes at the same time', async () => {
    const order: string[] = [];
    vi.mocked(latestSpot).mockImplementation(async () => {
      order.push('spot asked');
      await new Promise((done) => setTimeout(done, 5));
      order.push('spot answered');
      return spot as never;
    });
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes('/promo_codes')) {
        order.push('promos asked');
        return Response.json([]);
      }
      return Response.json([{ id: 't1', slug: 'gold-both', name: 'Gold', status: 'live', kind: 'shop', published_version: 1, plan: 'internal', trial_ends_at: null, billing_status: null, tenant_configs: [{ version: 1, config }] }]);
    }));
    expect((await getPublishedTenant('gold-both', env)).ok).toBe(true);
    expect(order).toEqual(['spot asked', 'promos asked', 'spot answered']);
  });
});
