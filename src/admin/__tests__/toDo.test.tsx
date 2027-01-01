import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ToDoPage } from '../ToDoPage';
import { firstText, orderWords, senderName, toDo, type ToDoLead, type ToDoRows } from '../toDo';
import type { TenantRow } from '../data';
import { fakeDb, type FakeDb } from './fakeDb';
import { mount, stubPage, textOf } from './render';

// The admin's first page: who needs something from us today, and only them.

let db: FakeDb;
vi.mock('../supabase', () => ({ supabase: () => db.client, friendlyAuthError: (text: string) => text }));

const HOUR = 3600_000;
const now = Date.now();
const at = (hours: number) => new Date(now + hours * HOUR).toISOString();
const shop = (id: string, extra: Partial<TenantRow> = {}): TenantRow => ({ id, slug: id, name: `Shop ${id}`, kind: 'shop', status: 'live', published_version: 1, created_at: at(-900), plan: 'trial', billing_status: 'none', trial_ends_at: at(240), ...extra });
const ours = shop('us', { slug: 'vvslab', kind: 'demo', plan: null, trial_ends_at: null });
const lead = (id: string, tenant: string, hoursAgo: number, extra: Partial<ToDoLead> = {}): ToDoLead => ({ id, tenant_id: tenant, created_at: at(-hoursAgo), name: `Name ${id}`, contact: `+1404555${id.padStart(4, '0')}`, total: 3050, phone_verified: true, spec: { summary: ['8 top + 8 bottom', 'Yellow gold 10K · Solid'] }, ...extra });
const rows = (extra: Partial<ToDoRows>): ToDoRows => ({ tenants: [ours], leads: [], invites: [], claims: [], members: [], ...extra });

describe('what needs someone', () => {
  it('shows trials with 3 days or less, soonest first, and never one on a card, over, or switched off', () => {
    const list = toDo(rows({
      tenants: [shop('b', { trial_ends_at: at(60) }), shop('a', { trial_ends_at: at(10) }), shop('later'), shop('card', { trial_ends_at: at(10), billing_status: 'trialing', plan: 'paid' }), shop('over', { trial_ends_at: at(-5) }), shop('off', { trial_ends_at: at(10), status: 'paused' })],
      members: ['a', 'b', 'later', 'card', 'over', 'off'].map((tenant_id) => ({ tenant_id })),
    }), now);
    expect(list.trials.map((item) => item.shop.id)).toEqual(['a', 'b']);
    expect(list.unopened).toEqual([]);
  });

  it('lists our customers once each, newest first, without unconfirmed numbers or other shops’ customers', () => {
    const same = { contact: '+14045550100' };
    const list = toDo(rows({ tenants: [ours, shop('s')], members: [{ tenant_id: 's' }], leads: [lead('1', 'us', 50, same), lead('2', 'us', 2), lead('3', 'us', 20, same), lead('4', 'us', 1, { phone_verified: false }), lead('5', 's', 1)] }), now);
    expect(list.customers.map((item) => item.ids)).toEqual([['2'], ['3', '1']]);
  });

  it('gives a shop 12 hours before it counts as sitting on a customer, and leaves test shops out', () => {
    const list = toDo(rows({ tenants: [ours, shop('slow'), shop('fresh'), shop('test', { kind: 'fixture' })], members: [{ tenant_id: 'slow' }, { tenant_id: 'fresh' }], leads: [lead('1', 'slow', 13), lead('2', 'fresh', 11), lead('3', 'test', 99)] }), now);
    expect(list.waiting.map((item) => item.shop.id)).toEqual(['slow']);
  });

  it('shows live shops nobody has joined, with the newest owner invite and only an open claim link', () => {
    const list = toDo(rows({
      tenants: [ours, shop('new', { plan: 'founding', trial_ends_at: null }), shop('draft', { status: 'draft' }), shop('in')],
      members: [{ tenant_id: 'in' }],
      invites: [{ tenant_id: 'new', email: 'old@x.test', role: 'owner', created_at: at(-50) }, { tenant_id: 'new', email: 'new@x.test', role: 'owner', created_at: at(-5) }],
      claims: [{ tenant_id: 'new', expires_at: at(-1) }],
    }), now);
    expect(list.unopened).toMatchObject([{ shop: { id: 'new' }, invite: { email: 'new@x.test' }, claimUntil: null }]);
  });
});

describe('the first text', () => {
  it('says the order the way a person would', () => {
    expect(orderWords(['10 top + 10 bottom', 'Yellow gold 10K · Solid'])).toBe('10 on 10 in 10k yellow gold');
    expect(orderWords(['6 top + 0 bottom', 'White gold 10K · Iced open face · Honeycomb'])).toBe('6 top iced in 10k white gold');
    expect(orderWords(['16 top + 16 bottom', '31× Yellow gold 14K · Solid'])).toBe('16 on 16 in 14k yellow gold');
    expect(orderWords(['6 top + 6 bottom', 'Sterling silver · Solid'])).toBe('6 on 6 in sterling silver');
    expect(orderWords(undefined)).toBe('grill');
  });
  it('is signed by whoever is signed in', () => {
    expect(senderName('haleem@x.test')).toBe('Haleem from VVS Lab');
    expect(senderName('co@x.test')).toBe('VVS Lab');
    expect(firstText(lead('1', 'us', 1), 'VVS Lab')).toContain("yo it's VVS Lab. you designed an 8 on 8 in 10k yellow gold");
  });
});

describe('the page', () => {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const open = async (tables: Record<string, Record<string, unknown>[]>) => {
    db = fakeDb({ tenants: [ours], leads: [], member_invites: [], claim_links: [], members: [], ...tables });
    return mount(<MemoryRouter><ToDoPage email="haleem@x.test" /></MemoryRouter>);
  };
  beforeEach(() => {
    stubPage();
    calls.length = 0;
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => undefined } });
    vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
      if (url === '/api/sale') return Response.json({ on: false });
      calls.push({ url, body: JSON.parse(init?.body ?? '{}') });
      return Response.json({ ok: true, url: 'https://vvslab.test/claim/new', expiresAt: at(168) });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('says so when there is nothing to do', async () => {
    expect((await open({})).text()).toContain('Nothing needs you right now.');
  });

  it('marking someone texted takes them off the list, all their designs at once', async () => {
    const same = { contact: '+14045550100' };
    const page = await open({ leads: [lead('1', 'us', 5, same), lead('2', 'us', 9, same), lead('3', 'us', 7)].map((row) => ({ ...row, status: 'new' })) });
    expect(page.text()).toContain('2 things need someone.');
    await page.fire(page.find('button', (node) => textOf(node).trim() === 'Mark texted')[0], 'onClick');
    expect(db.tables.leads.map((row) => row.status)).toEqual(['contacted', 'contacted', 'new']);
    expect(page.text()).toContain('1 thing needs someone.');
  });

  it('asks before a new claim link kills the one already sent', async () => {
    const page = await open({ tenants: [ours, shop('s', { plan: 'founding', trial_ends_at: null })], claim_links: [{ id: 'c', tenant_id: 's', expires_at: at(99), created_at: at(-9) }] });
    await page.fire(page.button('New claim link'), 'onClick');
    expect(calls).toEqual([]);
    expect(page.text()).toContain('stops the one you already sent');
    await page.fire(page.button('Yes, make a new link'), 'onClick');
    expect(calls.map((call) => call.url)).toEqual(['/api/dashboard/claim_create']);
    expect(page.text()).toContain('https://vvslab.test/claim/new');
  });

  it('says a pay link charges the same day when two days or less are left', async () => {
    const page = await open({ tenants: [ours, shop('s', { trial_ends_at: at(20) })], members: [{ tenant_id: 's', user_id: 'u' }] });
    await page.fire(page.button('Copy pay link'), 'onClick');
    expect(page.text()).toContain('https://vvslab.test/pay/s');
    expect(page.text()).toContain('charged the day they pay');
  });
});
