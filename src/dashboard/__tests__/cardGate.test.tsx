import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fakeDb, type FakeDb } from '../../admin/__tests__/fakeDb';
import { mount, stubPage } from '../../admin/__tests__/render';
import type { MyShop } from '../../admin/data';
import { TrialGate } from '../GettingStarted';

// A new sign-up finishes setting up (/signup/<shop>) before it gets a dashboard; everyone else sees theirs.

let db: FakeDb;
vi.mock('../../admin/supabase', () => ({ supabase: () => db.client, friendlyAuthError: (text: string) => text }));

const soon = new Date(Date.now() + 5 * 864e5).toISOString();
const shop = (extra: Partial<MyShop>) => ({ id: 't1', slug: 'gold', name: 'Gold', kind: 'shop', status: 'draft', role: 'owner', plan: 'trial', billing_status: 'none', trial_ends_at: null, ...extra }) as MyShop;
const open = async (extra: Partial<MyShop> = {}) => {
  const page = await mount(<MemoryRouter initialEntries={['/dashboard/gold']}>
      <Routes>
        <Route path="/signup/gold" element="the set-up" />
        <Route path="*" element={<TrialGate shop={shop(extra)} reload={() => undefined}>the dashboard</TrialGate>} />
      </Routes>
    </MemoryRouter>);
  return page.text();
};

beforeEach(() => {
  stubPage();
  db = fakeDb({});
  vi.stubGlobal('fetch', async () => Response.json({ on: false }));
});
afterEach(() => vi.unstubAllGlobals());

describe('the card step', () => {
  it('sends the owner back to setting up until the card is in', async () => {
    expect(await open()).toBe('the set-up');
  });

  it('tells staff who can finish it', async () => {
    const text = await open({ role: 'staff' });
    expect(text).toContain('Ask the shop owner');
    expect(text).not.toContain('the dashboard');
  });

  it('leaves no-card trials and shops with a card alone', async () => {
    expect(await open({ trial_ends_at: soon })).toContain('the dashboard');
    expect(await open({ plan: 'paid', billing_status: 'trialing', trial_ends_at: soon })).toContain('the dashboard');
    expect(await open({ plan: 'founding' })).toContain('the dashboard');
  });
});
