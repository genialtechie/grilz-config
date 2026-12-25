import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { fakeDb, type FakeDb } from '../../admin/__tests__/fakeDb';
import { mount, stubPage, textOf } from '../../admin/__tests__/render';
import type { MyShop } from '../../admin/data';
import type { TenantConfig } from '../../lib/tenant/schema';
import { VVSLAB_CONFIG } from '../../lib/tenant/vvslab';
import { ShopTab } from '../DashboardApp';

let db: FakeDb;
vi.mock('../../admin/supabase', () => ({ supabase: () => db.client, friendlyAuthError: (text: string) => text }));

const shop = { id: 't1', slug: 'shop', name: 'Shop', kind: 'shop', status: 'live', role: 'owner' } as MyShop;
const start = (change: (config: TenantConfig) => void = () => undefined) => {
  const config = structuredClone(VVSLAB_CONFIG);
  config.brand.logo = undefined;
  config.pricing.source = 'custom';
  change(config);
  db = fakeDb({ tenants: [{ ...shop }], tenant_events: [], metal_prices: [], tenant_configs: [{ id: 'c1', tenant_id: 't1', version: 1, status: 'published', config }] });
};
const draft = () => db.tables.tenant_configs.find((row) => row.status === 'draft')?.config as TenantConfig | undefined;
const live = () => db.tables.tenant_configs.find((row) => row.status === 'published')?.config as TenantConfig;
const open = () => mount(<MemoryRouter><ShopTab shop={shop} reload={() => undefined} /></MemoryRouter>);
type Page = Awaited<ReturnType<typeof open>>;

const setFee = (page: Page, value: string) => page.fire(page.find('input', (node) => node.props.type === 'number' && node.props.value === String(VVSLAB_CONFIG.pricing.base))[0], 'onChange', { target: { value } });
const uploadLogo = async (page: Page) => {
  const input = page.find('input', (node) => node.props.type === 'file' && node.props.accept === 'image/*')[0];
  await page.fire(input, 'onChange', { target: { files: [new File([new Uint8Array(10)], 'logo.png', { type: 'image/png' })] } });
  await page.settle();
};

beforeEach(() => {
  stubPage();
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => Response.json(!url.endsWith('/publish') ? {} : db.publish((JSON.parse(init.body) as { configId: string }).configId)));
});
afterEach(() => vi.unstubAllGlobals());

describe('the Shop tab', () => {
  it('saves an edit made just before leaving the tab', async () => {
    start();
    const page = await open();
    await setFee(page, '77');
    expect(draft()).toBeUndefined();
    await page.render(null);
    expect(draft()?.pricing.base).toBe(77);
  });

  it('keeps a logo from the card through the next edit in the editor', async () => {
    start();
    const page = await open();
    await uploadLogo(page);
    expect(live().brand.logo).toMatch(/^https:/);
    await setFee(page, '77');
    await page.render(null);
    expect(draft()?.pricing.base).toBe(77);
    expect(draft()?.brand.logo).toBe(live().brand.logo);
  });

  it('does not publish an edit still being typed when a logo is uploaded', async () => {
    start();
    const page = await open();
    await setFee(page, '77');
    await uploadLogo(page);
    expect(live().brand.logo).toMatch(/^https:/);
    expect(live().pricing.base).toBe(VVSLAB_CONFIG.pricing.base);
    expect(draft()?.pricing.base).toBe(77);
    expect(draft()?.brand.logo).toBe(live().brand.logo);
  });

  it('keeps edits that cannot be saved when a logo is uploaded', async () => {
    start();
    const page = await open();
    await setFee(page, '77');
    // Only the editor's save fails: the connection is back for everything after it.
    let down = true;
    Object.defineProperty(db.state, 'fail', { get: () => (down ? ((down = false), 'tenant_configs') : null) });
    await uploadLogo(page);
    expect(page.text()).toContain("Couldn't save: Failed to fetch");
    expect(live().brand.logo).toBeUndefined();
    await uploadLogo(page);
    expect(draft()?.pricing.base).toBe(77);
    expect(live().brand.logo).toMatch(/^https:/);
  });

  it('does not reload the editor over a field that still needs fixing', async () => {
    start();
    const page = await open();
    const name = () => page.find('input', (node) => node.props.value === VVSLAB_CONFIG.brand.name || node.props.value === '')[0];
    await page.fire(name(), 'onChange', { target: { value: '' } });
    await setFee(page, '77');
    await uploadLogo(page);
    expect(live().brand.logo).toBeUndefined();
    expect(page.find('input', (node) => node.props.value === '77')).toHaveLength(1);
  });

  it('shows the load error when the request fails, not an empty tab', async () => {
    start();
    db.state.fail = 'tenant_configs';
    const page = await open();
    expect(page.text()).toContain('Failed to fetch');
  });

  it('autosaves in three requests, and shows what was saved', async () => {
    start();
    const page = await open();
    await setFee(page, '77');
    db.requests.length = 0;
    await page.settle(undefined, 1300);
    expect(db.requests.filter((item) => item !== 'select tenant_events')).toEqual(['select tenant_configs', 'select tenant_configs', 'insert tenant_configs']);
    expect(page.text()).toContain('1 unpublished change');
    db.requests.length = 0;
    await page.fire(page.find('input', (node) => node.props.value === '77')[0], 'onChange', { target: { value: '78' } });
    await page.settle(undefined, 1300);
    expect(db.requests).toEqual(['select tenant_configs', 'update tenant_configs']);
  }, 10_000);

  it('leaves the draft alone when an untouched policy box loses focus', async () => {
    start((config) => { config.policies = undefined; });
    const page = await open();
    await page.fire(page.find('textarea')[0], 'onBlur');
    await page.settle(undefined, 1300);
    expect(draft()).toBeUndefined();
  });

  it('takes a set size typed one digit at a time', async () => {
    start((config) => { config.pricing.setPrices = [{ size: 12, prices: { '10k': 1000 } }, { size: 6, prices: { '10k': 700 } }]; });
    const page = await open();
    const box = () => page.find('input', (node) => node.props['aria-label'] === 'Set size in teeth')[0];
    const type = async (value: string) => page.fire(box(), 'onChange', { target: { value } });
    await type('1');
    expect(box().props.value).toBe('1');
    await type('16');
    await page.fire(box(), 'onBlur');
    expect(box().props.value).toBe('16');
    await type('6');
    await page.fire(box(), 'onBlur');
    expect(box().props.value).toBe('16');
    await page.render(null);
    expect(draft()?.pricing.setPrices).toEqual([{ size: 16, prices: { '10k': 1000 } }, { size: 6, prices: { '10k': 700 } }]);
  });

  it('keeps prices set by hand in the editor over the quick prices still open above it', async () => {
    start((config) => { config.pricing.source = 'quick'; });
    const page = await open();
    await page.fire(page.button('Change prices'), 'onClick');
    await page.fire(page.find('form')[0], 'onSubmit');
    await page.fire(page.find('button', (node) => textOf(node).includes('Advanced'))[0], 'onClick');
    await setFee(page, '77');
    await page.fire(page.button('Save prices'), 'onClick');
    await page.settle();
    expect(draft()?.pricing.base).toBe(77);
    expect(live().pricing.base).toBe(VVSLAB_CONFIG.pricing.base);
  });
});
