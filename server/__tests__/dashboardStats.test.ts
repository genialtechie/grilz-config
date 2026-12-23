import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleDashboard, SHOP_VIEWS_QUERY } from '../dashboard';

// The Stats tab showed zero for every shop on the new builder, because it only counted the old builder's events.

vi.mock('@vercel/functions', () => ({ dangerouslyDeleteByTag: vi.fn(async () => undefined) }));
afterEach(() => vi.unstubAllGlobals());

const tenantId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const env = {
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_SECRET_KEY: 'service', SUPABASE_ANON_KEY: 'anon',
  VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'anon',
  POSTHOG_PERSONAL_API_KEY: 'phx_test', POSTHOG_PROJECT_ID: '1',
} as unknown as Parameters<typeof handleDashboard>[3];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function stub({ member = true, posthog = () => json({ results: [[68, 31, 12]] }) } = {}) {
  const sent: { query: { query: string; values: Record<string, unknown> } }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('posthog')) {
      sent.push(JSON.parse(String(init?.body)));
      return posthog();
    }
    if (url.includes('/auth/v1/user')) return json({ id: userId, email: 'owner@shop.test' });
    if (url.includes('platform_admins')) return json([], 200, { 'Content-Range': '*/0' });
    if (url.includes('/members')) return json(member ? [{ role: 'owner' }] : []);
    if (url.includes('/tenants')) return json([{ id: tenantId, slug: 'gold-mouth', name: 'Gold Mouth', kind: 'shop', status: 'live', stripe_account_id: null }]);
    throw new Error(`unexpected ${url}`);
  }));
  return sent;
}

describe('stats', () => {
  it('returns people who viewed, stopped halfway and finished', async () => {
    const sent = stub();
    const result = await handleDashboard('stats', { tenantId, days: 30 }, 'token', env);
    expect(result).toMatchObject({ status: 200, body: { available: true, views: 68, halfway: 19, finished: 12, days: 30 } });
    expect(sent[0].query.values).toEqual({ slug: 'gold-mouth', days: 30 });
  });

  it('says unavailable, not zero, when PostHog fails', async () => {
    stub({ posthog: () => json({ detail: 'no' }, 500) });
    expect((await handleDashboard('stats', { tenantId, days: 7 }, 'token', env)).body).toEqual({ available: false });
  });

  it('never shows a shop to someone outside its team', async () => {
    const sent = stub({ member: false });
    expect((await handleDashboard('stats', { tenantId, days: 7 }, 'token', env)).status).toBe(404);
    expect(sent).toHaveLength(0);
  });

  // The bug: a builder was replaced and its event names changed, and nothing noticed.
  it('counts only event names the builders really send', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.name === '__tests__' ? [] : entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
    const source = files('src/components').map((file) => readFileSync(file, 'utf8')).join('\n');
    const names = [...new Set(SHOP_VIEWS_QUERY.match(/(?:creator|sample)_[a-z_]+/g))];
    expect(names).toEqual(expect.arrayContaining(['creator_opened', 'creator_build_started', 'creator_done']));
    for (const name of names) expect(source, name).toContain(`trackAnalyticsEvent('${name}'`);
  });
});
