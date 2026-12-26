import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type FakeDb } from '../../admin/__tests__/fakeDb';
import { quickPricing } from '../../lib/quickPricing';
import type { TenantConfig } from '../../lib/tenant/schema';
import { VVSLAB_CONFIG } from '../../lib/tenant/vvslab';
import { loadTenantOnce, publishChange, withQuickPrices } from '../shopConfig';

let db: FakeDb;
let publishFails = false;
vi.mock('../../admin/supabase', () => ({ supabase: () => db.client }));

const cfg = (change: (config: TenantConfig) => void = () => undefined) => {
  const config = structuredClone(VVSLAB_CONFIG);
  config.brand.logo = undefined;
  change(config);
  return config;
};
const shop = (...configs: [string, TenantConfig][]) =>
  fakeDb({ tenants: [{ id: 't1', slug: 'shop', name: 'Shop' }], tenant_configs: configs.map(([status, config], index) => ({ id: `c${index + 1}`, tenant_id: 't1', version: index + 1, status, config })) });
const configs = (status: string) => db.tables.tenant_configs.filter((row) => row.status === status).map((row) => row.config as TenantConfig);
const addLogo = (config: TenantConfig) => ({ ...config, brand: { ...config.brand, logo: 'https://files.test/logo.png' } });

beforeEach(() => {
  publishFails = false;
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    if (publishFails) return new Response('{"message":"Down"}', { status: 503 });
    return Response.json(db.publish((JSON.parse(init.body) as { configId: string }).configId));
  });
});
afterEach(() => vi.unstubAllGlobals());

// The logo card and the quick prices publish without a list of changes, so
// they may only publish their own change.
describe('publishChange', () => {
  const halfDone = cfg((config) => { config.pricing.metalPerTooth.yellow = 1; });

  it('leaves the edits of an open draft unpublished, with the change on both', async () => {
    db = shop(['published', cfg()], ['draft', halfDone]);
    await publishChange('shop', addLogo);
    const [live] = configs('published');
    const [draft] = configs('draft');
    expect(live.pricing.metalPerTooth.yellow).toBe(VVSLAB_CONFIG.pricing.metalPerTooth.yellow);
    expect(live.brand.logo).toBe('https://files.test/logo.png');
    expect(draft.pricing.metalPerTooth.yellow).toBe(1);
    expect(draft.brand.logo).toBe('https://files.test/logo.png');
  });

  it('keeps those edits as the draft the editor opens when publishing fails', async () => {
    db = shop(['published', cfg()], ['draft', halfDone]);
    publishFails = true;
    await expect(publishChange('shop', addLogo)).rejects.toThrow('Down');
    expect(configs('published')[0].brand.logo).toBeUndefined();
    expect(configs('draft').map((config) => config.pricing.metalPerTooth.yellow)).toEqual([1, 1]);
    // Trying again uses up the second draft, so no old copy of the edits stays behind.
    publishFails = false;
    await publishChange('shop', addLogo);
    expect(configs('draft').map((config) => config.pricing.metalPerTooth.yellow)).toEqual([1]);
    expect(configs('published')[0].pricing.metalPerTooth.yellow).toBe(VVSLAB_CONFIG.pricing.metalPerTooth.yellow);
    expect(configs('published')[0].brand.logo).toBe('https://files.test/logo.png');
  });

  it('works as before with no draft, a draft that changes nothing, or nothing published yet', async () => {
    for (const start of [[['published', cfg()]], [['published', cfg()], ['draft', cfg()]], [['draft', cfg()]]] as [string, TenantConfig][][]) {
      db = shop(...start);
      await publishChange('shop', addLogo);
      expect(configs('draft')).toEqual([]);
      expect(configs('published')[0].brand.logo).toBe('https://files.test/logo.png');
    }
  });
});

it('quick prices keep the prices they do not ask about', () => {
  const answered = quickPricing(cfg().pricing, { gold: 200, iced: 300, fee: { kind: 'none', amount: 0 } });
  const since = cfg((config) => { config.pricing.extras.photo = 999; config.pricing.display = 'hidden'; });
  const { pricing } = withQuickPrices(since, answered);
  expect(pricing).toMatchObject({ source: 'quick', display: 'hidden', base: 0, metalPerTooth: { yellow: 200 }, extras: { photo: 999, fangs: 200 } });
});

it('cards that ask at the same moment share one read, and a later one reads again', async () => {
  db = shop(['published', cfg()]);
  await Promise.all([loadTenantOnce('shop'), loadTenantOnce('shop'), loadTenantOnce('shop')]);
  expect(db.requests).toEqual(['select tenants', 'select tenant_configs']);
  await loadTenantOnce('shop');
  expect(db.requests).toHaveLength(4);
});
