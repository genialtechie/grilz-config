import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type FakeDb } from '../../admin/__tests__/fakeDb';
import type { TenantConfig } from '../../lib/tenant/schema';
import { VVSLAB_CONFIG } from '../../lib/tenant/vvslab';
import { loadShopConfig, loadTenantOnce, publishChange, settleWaiting, waitingEdits } from '../shopConfig';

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

// A page saves without a list of changes, so it may only publish its own.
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

describe('edits saved before Save went live right away', () => {
  const older = cfg((config) => { config.pricing.base = 7; });

  it('are noticed, and go live or away', async () => {
    db = shop(['published', cfg()], ['draft', older]);
    expect(waitingEdits((await loadShopConfig('shop'))!)).toBe(true);
    await settleWaiting('shop', false);
    expect(waitingEdits((await loadShopConfig('shop'))!)).toBe(false);
    expect(configs('published')[0].pricing.base).toBe(VVSLAB_CONFIG.pricing.base);

    db = shop(['published', cfg()], ['draft', older]);
    await settleWaiting('shop', true);
    expect(configs('published')[0].pricing.base).toBe(7);
  });

  it('are not a shop that has nothing live yet, or a draft that changes nothing', async () => {
    db = shop(['draft', older]);
    expect(waitingEdits((await loadShopConfig('shop'))!)).toBe(false);
    db = shop(['published', cfg()], ['draft', cfg()]);
    expect(waitingEdits((await loadShopConfig('shop'))!)).toBe(false);
  });
});

it('cards that ask at the same moment share one read, and a later one reads again', async () => {
  db = shop(['published', cfg()]);
  await Promise.all([loadTenantOnce('shop'), loadTenantOnce('shop'), loadTenantOnce('shop')]);
  expect(db.requests).toEqual(['select tenants', 'select tenant_configs']);
  await loadTenantOnce('shop');
  expect(db.requests).toHaveLength(4);
});
