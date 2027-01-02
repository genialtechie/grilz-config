import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fakeDb, type FakeDb } from '../../admin/__tests__/fakeDb';
import { mount, stubPage, textOf } from '../../admin/__tests__/render';
import type { MyShop } from '../../admin/data';
import type { TenantConfig } from '../../lib/tenant/schema';
import { VVSLAB_CONFIG } from '../../lib/tenant/vvslab';
import { RequestPage } from '../requests/RequestPage';
import { RequestsProvider } from '../requests/requests';
import { NotificationsPage } from '../SettingsPages';
import { OptionsPage } from '../shop/OptionsPage';
import { PoliciesPage } from '../shop/PoliciesPage';
import { PricesPage } from '../shop/PricesPage';

// One Save on each page, and it's live. Nothing before that, and nothing a page doesn't own.

let db: FakeDb;
vi.mock('../../admin/supabase', () => ({ supabase: () => db.client, friendlyAuthError: (text: string) => text }));
vi.mock('../../lib/analytics', () => ({ trackAnalyticsEvent: () => undefined }));

const shop = { id: 't1', slug: 'shop', name: 'Gold Lab', kind: 'shop', status: 'live', role: 'owner' } as MyShop;
const start = (change: (config: TenantConfig) => void = () => undefined) => {
  const config = structuredClone(VVSLAB_CONFIG);
  config.pricing.source = 'custom';
  change(config);
  db = fakeDb({ tenants: [{ ...shop }], tenant_events: [], metal_prices: [], tenant_configs: [{ id: 'c1', tenant_id: 't1', version: 1, status: 'published', config }] });
};
const live = () => db.tables.tenant_configs.find((row) => row.status === 'published')?.config as TenantConfig;
const open = (page: ReactNode) => mount(<MemoryRouter>{page}</MemoryRouter>);
type Page = Awaited<ReturnType<typeof open>>;
const box = (page: Page, label: string) => page.find('input', (node) => node.props['aria-label'] === label)[0];
const type = (page: Page, label: string, value: string) => page.fire(box(page, label), 'onChange', { target: { value } });
const save = async (page: Page) => {
  await page.fire(page.button('Save'), 'onClick');
  await page.settle();
};

beforeEach(() => {
  stubPage();
  Object.assign(window, { matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) });
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => Response.json(!url.endsWith('/publish') ? {} : db.publish((JSON.parse(init.body) as { configId: string }).configId)));
});
afterEach(() => vi.unstubAllGlobals());

describe('Prices', () => {
  it('goes live on Save, not before', async () => {
    start();
    const page = await open(<PricesPage shop={shop} />);
    expect(page.button('Save')).toBeUndefined();
    await type(page, '10K gold, solid, per tooth', '175');
    expect(page.text()).toContain('Not saved yet');
    expect(live().pricing.metalPerTooth.yellow! * live().pricing.karatMultiplier['10k']!).toBe(150);
    await save(page);
    expect(Math.round(live().pricing.metalPerTooth.yellow! * live().pricing.karatMultiplier['10k']!)).toBe(175);
    expect(page.text()).toContain('Saved. Customers see this now.');
    expect(box(page, '10K gold, solid, per tooth').props.value).toBe('$175');
    expect(page.button('Save')).toBeUndefined();
  });

  it('saves the table and More pricing together', async () => {
    start((config) => { config.pricing.base = 40; });
    const page = await open(<PricesPage shop={shop} />);
    await type(page, 'Silver, solid, per tooth', '99');
    await type(page, 'Fee on every order', '55');
    await save(page);
    expect(live().pricing).toMatchObject({ base: 55, metalPerTooth: { silver: 99 } });
  });

  it('Undo goes back to what customers see', async () => {
    start();
    const page = await open(<PricesPage shop={shop} />);
    await type(page, 'Silver, solid, per tooth', '99');
    await page.fire(page.button('Undo'), 'onClick');
    expect(box(page, 'Silver, solid, per tooth').props.value).toBe('$85');
    expect(page.button('Save')).toBeUndefined();
  });

  it('asks for what is missing instead of saving', async () => {
    start();
    const page = await open(<PricesPage shop={shop} />);
    await type(page, '22K gold, moissanite, per tooth', '500');
    expect(page.button('Save')).toBeUndefined();
    expect(page.button('Check 1 more thing')).toBeDefined();
    await page.fire(page.button('Undo'), 'onClick');
  });

  it('says so when a save fails, and keeps what was typed', async () => {
    start();
    const page = await open(<PricesPage shop={shop} />);
    await type(page, 'Silver, solid, per tooth', '99');
    db.state.fail = 'tenant_configs';
    await save(page);
    expect(page.text()).toContain('Failed to fetch');
    expect(box(page, 'Silver, solid, per tooth').props.value).toBe('$99');
    await page.fire(page.button('Undo'), 'onClick');
  });

  it('keeps typed prices when they leave with Back', async () => {
    start();
    const page = await open(<PricesPage shop={shop} />);
    await type(page, 'Silver, solid, per tooth', '91');
    await page.render(null);
    await page.render(<MemoryRouter><PricesPage shop={shop} /></MemoryRouter>);
    expect(box(page, 'Silver, solid, per tooth').props.value).toBe('$91');
    await page.fire(page.button('Undo'), 'onClick');
  });

  it('only shows staff the prices', async () => {
    start();
    const page = await open(<PricesPage shop={{ ...shop, role: 'staff' }} />);
    expect(page.find('fieldset')[0].props.disabled).toBe(true);
    expect(page.text()).toContain('Only the shop owner can change this page.');
  });
});

describe('the other pages', () => {
  it('saves only what the page owns, over what a teammate saved meanwhile', async () => {
    start();
    const page = await open(<NotificationsPage shop={shop} />);
    await type(page, 'Email 1', 'orders@goldlab.test');
    live().brand.name = 'Renamed';
    await save(page);
    expect(live().brand.name).toBe('Renamed');
    expect(live().leads.email[0]).toBe('orders@goldlab.test');
  });

  it('says what is wrong in plain words', async () => {
    start();
    const page = await open(<NotificationsPage shop={shop} />);
    await type(page, 'Email 1', 'orders@');
    await save(page);
    expect(page.text()).toContain('One of those emails isn’t right.');
  });

  it('turns an option off', async () => {
    start((config) => { config.catalog.cuts = ['deep', 'permanent']; });
    const page = await open(<OptionsPage shop={shop} />);
    await page.fire(page.find('button', (node) => node.props['aria-label'] === 'Deep cut')[0], 'onClick');
    await save(page);
    expect(live().catalog.cuts).toEqual(['permanent']);
  });

  it('empties a policy back to our words', async () => {
    start((config) => { config.policies = { delivery: 'Two weeks from your fitting.' }; });
    const page = await open(<PoliciesPage shop={shop} />);
    await page.fire(page.find('textarea')[0], 'onChange', { target: { value: '' } });
    await save(page);
    expect(live().policies).toBeUndefined();
  });
});

describe('an open request', () => {
  const lead = { id: 'l1', tenant_id: 't1', name: 'Dre Whitfield', contact: '+14045550101', email: null, note: null, total: 1990, deposit: null, render_status: 'ready', notified_at: null, preview_path: null, photo_path: null, spec: { summary: ['6 top, 10K'] }, source: {}, promo: null, phone_verified: true, price: { lines: [{ label: 'Metal', amount: 900 }] }, created_at: new Date().toISOString() };
  const openRequest = async (status: string) => {
    db = fakeDb({ leads: [{ ...lead, status }], lead_events: [] });
    const page = await mount(<MemoryRouter initialEntries={['/l1']}><RequestsProvider shopId="t1"><Routes><Route path=":id" element={<RequestPage shop={shop} />} /></Routes></RequestsProvider></MemoryRouter>);
    await page.settle();
    return page;
  };
  const text = (page: Page) => page.find('a', (node) => textOf(node).includes('Text Dre'))[0];

  it('starts the text for them and marks it Contacted, which they can put back', async () => {
    const page = await openRequest('new');
    expect(decodeURIComponent(text(page).props.href as string)).toBe('sms:+14045550101?&body=Hi Dre, it’s Gold Lab. I got your grillz design (6 top, 10K).');
    await page.fire(text(page), 'onClick');
    expect(db.tables.leads[0].status).toBe('contacted');
    await page.fire(page.button('Put back to New'), 'onClick');
    expect(db.tables.leads[0].status).toBe('new');
  });

  it('leaves a request that is further along where it is', async () => {
    const page = await openRequest('deposit_paid');
    await page.fire(text(page), 'onClick');
    expect(db.tables.leads[0].status).toBe('deposit_paid');
  });
});
