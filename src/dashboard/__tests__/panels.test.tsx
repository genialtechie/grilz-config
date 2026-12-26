import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdminApp from '../../admin/AdminApp';
import { LeadsPanel } from '../../admin/LeadsPanel';
import { ShopEditor } from '../../admin/ShopEditor';
import { fakeDb, type FakeDb } from '../../admin/__tests__/fakeDb';
import { mount, stubPage } from '../../admin/__tests__/render';
import type { MyShop } from '../../admin/data';
import { VVSLAB_CONFIG } from '../../lib/tenant/vvslab';
import { GettingStarted } from '../GettingStarted';
import { StatsPanel } from '../StatsPanel';
import { WebsitePanel } from '../WebsitePanel';

let db: FakeDb;
vi.mock('../../admin/supabase', () => ({ supabase: () => db.client, friendlyAuthError: (text: string) => text }));

const shop = { id: 't1', slug: 'shop', name: 'Shop', kind: 'shop', status: 'live', role: 'owner' } as MyShop;
/** The dashboard API: every call is noted, and answered by `answer`. */
let calls: string[];
let answer: (action: string, body: Record<string, unknown>) => unknown;

beforeEach(() => {
  stubPage();
  db = fakeDb({});
  calls = [];
  answer = () => ({});
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const action = url.split('/').at(-1)!;
    calls.push(action);
    const reply = await answer(action, JSON.parse(init.body) as Record<string, unknown>);
    return reply instanceof Response ? reply : Response.json(reply);
  });
});
afterEach(() => vi.unstubAllGlobals());

it('Stats ignores a late reply for the period before', async () => {
  const stats = { leads: 9, contacted: 0, deposits: 0, won: 0, value: 0, wonValue: 0, popular: [] };
  db.client.rpc = () => Promise.resolve({ data: stats as never, error: null });
  let late: (reply: unknown) => void = () => undefined;
  answer = (_action, { days }) => (days === 7 ? new Promise((done) => { late = done; }) : { available: true, views: 90, halfway: 0, finished: 0 });
  const page = await mount(<MemoryRouter><StatsPanel shop={shop} /></MemoryRouter>);
  await page.fire(page.find('select')[0], 'onChange', { target: { value: '90' } });
  expect(page.text()).toContain('Viewed your shop90');
  await page.settle(() => late({ available: true, views: 3, halfway: 0, finished: 0 }));
  expect(page.text()).toContain('Viewed your shop90');
});

it('the domain card says a check failed, and offers the form only once the server says there is no domain', async () => {
  answer = () => Response.json({ message: 'Try again in a minute.' }, { status: 503 });
  const page = await mount(<MemoryRouter><WebsitePanel shop={shop} /></MemoryRouter>);
  const form = () => page.find('input', (node) => node.props['aria-label'] === 'Domain');
  expect(form()).toHaveLength(0);
  expect(page.text()).toContain('Try again in a minute.');
  answer = () => ({ domain: null });
  await page.fire(page.button('Check now'), 'onClick');
  expect(form()).toHaveLength(1);
});

it('the checklist only reads the config for a shop that is still off', async () => {
  const page = await mount(<MemoryRouter><GettingStarted shop={shop} onLive={() => undefined} /></MemoryRouter>);
  await page.render(<MemoryRouter><GettingStarted shop={{ ...shop, status: 'draft' }} onLive={() => undefined} compact /></MemoryRouter>);
  expect(db.requests).toEqual([]);
  await page.render(<MemoryRouter><GettingStarted shop={{ ...shop, status: 'draft' }} onLive={() => undefined} /></MemoryRouter>);
  expect(db.requests).toEqual(['select tenants']);
});

it('Leads lists every request, not the newest 200', async () => {
  const leads = Array.from({ length: 230 }, (_, index) => ({ id: `l${index}`, tenant_id: 't1', name: `Lead ${index}`, contact: '@x', status: 'new', total: 1, deposit: null, render_status: 'none', spec: {}, source: {}, created_at: new Date(index * 1000).toISOString() }));
  db = fakeDb({ leads, lead_events: [] });
  const page = await mount(<LeadsPanel tenantId="t1" />);
  await page.settle();
  expect(page.text()).toContain('All (230)');
  expect(page.find('article')).toHaveLength(230);
});

describe('/admin', () => {
  let refocus: () => void;
  const admin = async () => {
    const session = () => ({ user: { id: 'user-1', email: 'a@vvslab.test' } });
    Object.assign(db.client.auth, {
      getSession: async () => ({ data: { session: session() } }),
      onAuthStateChange: (listen: (event: string, next: unknown) => void) => {
        refocus = () => listen('SIGNED_IN', session());
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
    });
    return mount(<MemoryRouter initialEntries={['/']}><AdminApp /></MemoryRouter>);
  };

  it('stays open when the tab comes back without a connection', async () => {
    db = fakeDb({ platform_admins: [{ user_id: 'user-1' }], tenants: [], leads: [], render_usage: [] });
    const page = await admin();
    expect(page.text()).toContain('Shops');
    db.state.authError = { message: 'Failed to fetch' };
    await page.settle(() => refocus());
    expect(page.text()).toContain('Shops');
    expect(page.text()).not.toContain('No access');
  });

  it('offers another try when the first check fails', async () => {
    db = fakeDb({ platform_admins: [{ user_id: 'user-1' }], tenants: [], leads: [], render_usage: [] });
    db.state.authError = { message: 'Failed to fetch' };
    const page = await admin();
    expect(page.text()).not.toContain('No access');
    db.state.authError = null;
    await page.fire(page.button('Try again'), 'onClick');
    expect(page.text()).toContain('Shops');
  });

  it('publishes and pauses through the server, which clears the cached shop page', async () => {
    const config = structuredClone(VVSLAB_CONFIG);
    db = fakeDb({ tenants: [{ ...shop }], tenant_events: [], metal_prices: [], tenant_configs: [{ id: 'c1', tenant_id: 't1', version: 1, status: 'draft', config }] });
    answer = (action, { configId }) => (action === 'publish' ? db.publish(configId as string) : { status: 'paused' });
    const page = await mount(<MemoryRouter initialEntries={['/shop']}><Routes><Route path=":slug" element={<ShopEditor />} /></Routes></MemoryRouter>);
    await page.fire(page.button('Publish'), 'onClick');
    await page.settle();
    expect(page.text()).toContain('v1 is live.');
    await page.fire(page.button('Pause'), 'onClick');
    expect(calls).toEqual(expect.arrayContaining(['publish', 'pause']));
    expect(db.requests.filter((item) => item.startsWith('rpc'))).toEqual([]);
  });
});
