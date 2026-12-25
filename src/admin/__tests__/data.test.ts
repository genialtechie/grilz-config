import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportShopData, getTenant, isAdmin, listLeads, listTenants, saveDraft } from '../data';
import { VVSLAB_CONFIG } from '../../lib/tenant/vvslab';
import { fakeDb, type FakeDb } from './fakeDb';

let db: FakeDb;
vi.mock('../supabase', () => ({ supabase: () => db.client }));

const at = (index: number) => new Date(Date.now() + index * 1000).toISOString();
const id = (index: number) => String(index).padStart(5, '0');
const lead = (index: number, tenant = 't1') => ({ id: id(index), tenant_id: tenant, created_at: at(index), photo_path: null, preview_path: `p${index}` });
const many = <T,>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index));

beforeEach(() => {
  db = fakeDb({});
});

describe('rows past the 1,000 the API sends at once', () => {
  it('are all in "Download your data"', async () => {
    db = fakeDb({
      leads: many(1200, (index) => lead(index)),
      lead_events: many(2500, (index) => ({ id: id(index), lead_id: id(index % 1200), tenant_id: 't1', type: 'created', created_at: at(index) })),
      tenant_configs: [{ id: 'c1', tenant_id: 't1', version: 1 }],
    });
    const data = await exportShopData({ id: 't1', slug: 'shop', name: 'Shop' });
    expect([data.configs.length, data.leads.length, data.leadEvents.length]).toEqual([1, 1200, 2500]);
  });

  it('are all there under a lower cap too', async () => {
    db = fakeDb({ leads: many(30, (index) => lead(index)), lead_events: [], tenant_configs: [] }, 7);
    expect(new Set((await exportShopData({ id: 't1', slug: 'shop', name: 'Shop' })).leads.map((row) => (row as { id: string }).id)).size).toBe(30);
  });

  it("don't cost the newest leads their delivery status and notes", async () => {
    db = fakeDb({
      leads: many(200, (index) => lead(index)),
      lead_events: many(1400, (index) => ({ id: id(index), lead_id: id(Math.floor(index / 7)), type: ['created', 'status', 'note', 'note', 'photo_ready', 'note', 'email_failed'][index % 7], created_at: at(index), data: {} })),
    });
    const [newest] = await listLeads('t1');
    expect(newest.id).toBe(id(199));
    expect(newest.delivery).toBe('email_failed');
    expect(newest.history.map((item) => item.type)).toEqual(['status', 'note', 'note', 'note']);
  });
});

describe('listLeads', () => {
  it('reads the events once, notes included', async () => {
    db = fakeDb({ leads: [lead(1)], lead_events: [{ id: 'e1', lead_id: id(1), type: 'note', created_at: at(1), data: { text: 'Call him' } }] });
    expect((await listLeads('t1'))[0].history[0].data.text).toBe('Call him');
    expect(db.requests.sort()).toEqual(['select lead_events', 'select leads', 'sign']);
  });

  it('pages: a lead past the first 200 is on the next page', async () => {
    db = fakeDb({ leads: many(230, (index) => lead(index)), lead_events: [] });
    expect((await listLeads('t1')).length).toBe(200);
    expect((await listLeads('t1', 200)).length).toBe(30);
  });
});

describe('the admin shop list', () => {
  const tables = () => ({
    tenants: many(50, (index) => ({ id: `t${index}`, created_at: at(index) })),
    leads: [lead(1), lead(2), lead(3, 't2')],
    render_usage: many(1500, (index) => ({ id: index, tenant_id: 't1', generations: 2, created_at: at(index) })),
  });

  it('counts every shop in a handful of requests, however many shops there are', async () => {
    db = fakeDb(tables());
    const shops = await listTenants();
    expect(shops.find((shop) => shop.id === 't1')).toMatchObject({ leads: 2, generations: 3000 });
    expect(shops.find((shop) => shop.id === 't3')).toMatchObject({ leads: 0, generations: 0 });
    expect(db.requests.length).toBeLessThanOrEqual(4);
  });

  it('says so when a count fails, instead of showing 0', async () => {
    db = fakeDb(tables());
    db.state.fail = 'render_usage';
    await expect(listTenants()).rejects.toThrow('Failed to fetch');
  });
});

describe('isAdmin', () => {
  it('is an error, not a no, when the check fails', async () => {
    db.state.authError = { message: 'Failed to fetch' };
    await expect(isAdmin()).rejects.toThrow('Failed to fetch');
  });

  it('is a no for someone who is not an admin', async () => {
    expect(await isAdmin()).toBe(false);
  });
});

describe('configs', () => {
  const row = (version: number, status: string) => ({ id: `c${version}`, tenant_id: 't1', version, status, config: VVSLAB_CONFIG });

  it('reads the open draft and the published config, not the whole history', async () => {
    db = fakeDb({ tenants: [{ id: 't1', slug: 'shop' }], tenant_configs: [...many(20, (index) => row(index + 1, 'archived')), row(21, 'published'), row(22, 'draft')] });
    expect((await getTenant('shop'))?.configs.map((item) => item.version)).toEqual([22, 21]);
  });

  it('numbers a new draft after the newest version, archived ones included', async () => {
    db = fakeDb({ tenant_configs: [row(1, 'published'), row(2, 'archived')] });
    const published = [row(1, 'published')] as never;
    expect((await saveDraft({ id: 't1', name: VVSLAB_CONFIG.brand.name }, published, VVSLAB_CONFIG)).version).toBe(3);
  });

  it("doesn't try to rename the shop for a member", async () => {
    db = fakeDb({ tenants: [{ id: 't1' }], tenant_configs: [row(1, 'draft')] });
    await saveDraft({ id: 't1', name: 'Old name' }, [row(1, 'draft')] as never, VVSLAB_CONFIG, false);
    expect(db.requests).toEqual(['update tenant_configs']);
  });
});
