import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { fakeDb, type FakeDb } from '../../admin/__tests__/fakeDb';
import { mount, stubPage } from '../../admin/__tests__/render';
import type { MyShop } from '../../admin/data';
import { TrialGate } from '../GettingStarted';

// A new sign-up sees only the card step until its card is in; everyone else sees their dashboard.

let db: FakeDb;
vi.mock('../../admin/supabase', () => ({ supabase: () => db.client, friendlyAuthError: (text: string) => text }));

const soon = new Date(Date.now() + 5 * 864e5).toISOString();
const shop = (extra: Partial<MyShop>) => ({ id: 't1', slug: 'gold', name: 'Gold', kind: 'shop', status: 'draft', role: 'owner', plan: 'trial', billing_status: 'none', trial_ends_at: null, ...extra }) as MyShop;
const open = async (extra: Partial<MyShop> = {}) => {
  const page = await mount(<MemoryRouter><TrialGate shop={shop(extra)} reload={() => undefined}>the dashboard</TrialGate></MemoryRouter>);
  return page.text();
};

beforeEach(() => {
  stubPage();
  db = fakeDb({});
  vi.stubGlobal('fetch', async () => Response.json({ on: false }));
});
afterEach(() => vi.unstubAllGlobals());

describe('the card step', () => {
  it('stands in for the dashboard until the card is in', async () => {
    const text = await open();
    expect(text).toContain('Add your card to go live');
    expect(text).not.toContain('the dashboard');
  });

  it('leaves no-card trials and shops with a card alone', async () => {
    expect(await open({ trial_ends_at: soon })).toContain('the dashboard');
    expect(await open({ plan: 'paid', billing_status: 'trialing', trial_ends_at: soon })).toContain('the dashboard');
    expect(await open({ plan: 'founding' })).toContain('the dashboard');
  });
});
