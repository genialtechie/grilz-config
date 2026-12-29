import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeDb } from '../../admin/__tests__/fakeDb';
import { mount, stubPage } from '../../admin/__tests__/render';
import type { MyShop, PlanStatus } from '../../admin/data';
import { PlanCard } from '../PlanCard';

const db = fakeDb({});
vi.mock('../../admin/supabase', () => ({ supabase: () => db.client, friendlyAuthError: (text: string) => text }));

const shop = { id: 't1', slug: 'shop', name: 'Shop', role: 'owner', plan: 'paid', billing_status: 'active', current_period_end: '2027-01-28T17:00:00Z' } as MyShop;
const base: PlanStatus = { regular: 149, trialing: false, cancelsAt: null, next: { date: '2027-01-28T17:00:00Z', amount: 149 }, coveredUntil: null, prepaid: false, endsIfCancelled: '2027-01-28T17:00:00Z', offers: ['49', '75'], offerUntil: '2027-04-28T17:00:00Z' };
let status: PlanStatus;
let calls: string[];

beforeEach(() => {
  stubPage();
  status = base;
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const action = url.split('/').at(-1)!;
    calls.push(action + ((JSON.parse(init.body) as { offer?: string }).offer ?? ''));
    if (action === 'plan_cancel') status = { ...status, cancelsAt: status.endsIfCancelled, offers: [] };
    if (action === 'plan_keep') status = { ...status, cancelsAt: null };
    if (action === 'plan_stay') status = { ...status, offers: [], next: { ...status.next, amount: 75 }, coveredUntil: status.offerUntil };
    return Response.json(status);
  });
});
afterEach(() => vi.unstubAllGlobals());

const dialog = (page: Awaited<ReturnType<typeof mount>>) => page.find('div', (node) => node.props.role === 'dialog');

it('offers $49, then $75, then cancels, and can be undone', async () => {
  const page = await mount(<PlanCard shop={shop} />);
  await page.fire(page.button('Cancel plan'), 'onClick');
  expect(page.text()).toContain('Stay for $49 a month');
  // The offers say when they end, not the price after; that's in the Terms they link to.
  expect(page.text()).toContain('This offer ends Apr 28, then regular pricing.');
  expect(page.find('a', (node) => node.props.href === '/terms')).toHaveLength(1);
  await page.fire(page.button('No thanks, keep cancelling'), 'onClick');
  expect(page.text()).toContain('Last offer: 3 months for $75');
  expect(calls).not.toContain('plan_cancel');
  await page.fire(page.button('No thanks, cancel my plan'), 'onClick');
  expect(calls).toContain('plan_cancel');
  expect(page.text()).toContain('Your builder stays on until Jan 28');
  await page.fire(page.button('Changed your mind? Keep my plan'), 'onClick');
  expect(dialog(page)).toHaveLength(0);
  expect(page.button('Cancel plan')).toBeTruthy();
});

it('takes the $75 offer straight away for a shop already on a discount', async () => {
  status = { ...base, offers: ['75'], next: { ...base.next, amount: 49 } };
  const page = await mount(<PlanCard shop={shop} />);
  await page.fire(page.button('Cancel plan'), 'onClick');
  await page.fire(page.button('Get 3 months for $75'), 'onClick');
  expect(calls).toContain('plan_stay75');
  expect(dialog(page)).toHaveLength(0);
  expect(page.text()).toContain('Done. Your next payment is $75 on Jan 28.');
});

it('with no offer left it asks once, then cancels', async () => {
  status = { ...base, offers: [] };
  const page = await mount(<PlanCard shop={shop} />);
  await page.fire(page.button('Cancel plan'), 'onClick');
  expect(page.text()).toContain('Cancel your plan?');
  await page.fire(page.button('Cancel my plan'), 'onClick');
  expect(calls).toContain('plan_cancel');
});
