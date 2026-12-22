import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESIGNS } from '../../src/lib/__tests__/designs';
import { priceBreakdown } from '../../src/lib/pricing';
import { summarizeDesign } from '../../src/lib/renderSpec';
import { VVSLAB_CONFIG } from '../../src/lib/tenant/vvslab';
import { handleLeadExtra, MAX_EXTRAS, withInstagram } from '../leadExtra';
import { signLeadToken } from '../leadTokens';

// What the shopper adds after sending. The database and Resend are stubbed at the network edge.
const LEAD = '0b9d7a44-1111-4222-8333-444455556666';
const TENANT = 'eae3e55c-610b-47d4-b5cc-665289f37eb9';
const env = { SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', LEAD_TOKEN_SECRET: 's', RESEND_API_KEY: 'r', RESEND_BASE_URL: 'http://mail.test', PLATFORM_LEADS_EMAIL: 'leads@test.dev' };
const token = signLeadToken('lead', LEAD, TENANT, env);

// A shop whose kit costs money and whose own-mold fitting is free.
const CONFIG = { ...VVSLAB_CONFIG, leads: { email: ['shop@test.dev'], sms: [] }, brand: { ...VVSLAB_CONFIG.brand, name: 'Gold Lab' }, pricing: { ...VVSLAB_CONFIG.pricing, molds: { kit: 60, own: 0 } } };
const SHOP = { id: TENANT, slug: 'gold-lab', name: 'Gold Lab', status: 'live', kind: 'shop', published_version: 3, plan: null, trial_ends_at: null, billing_status: 'active', tenant_configs: [{ version: 3, config: CONFIG }] };

const spec = { ...DESIGNS.plain6x6, mold: 'kit' as const };
const price = priceBreakdown(CONFIG.pricing, spec.teeth, spec);
const base = { id: LEAD, tenant_id: TENANT, created_at: '2026-12-22T18:00:00Z', name: 'Ava', contact: '+14045550199', email: null, note: null, spec: { ...spec, summary: summarizeDesign(spec) }, price, total: price.total, deposit: null, config_version: 3, preview_path: null, photo_path: null, render_status: 'none', notified_at: null, photo_notified_at: null, deposit_paid_at: null };

const setup = (over: Record<string, unknown> = {}, counts: { events?: number; emails?: number } = {}) => {
  const state = { row: { ...base, ...over } as Record<string, unknown>, patches: [] as Record<string, unknown>[], events: [] as Record<string, unknown>[], mail: [] as { to: string[]; subject: string; text: string }[], work: [] as Promise<unknown>[] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.startsWith('http://mail.test')) {
        state.mail.push(JSON.parse(String(init?.body)));
        return Response.json({ id: 'm1' });
      }
      if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${(url.includes('/lead_events') ? counts.events : counts.emails) ?? 0}` } });
      if (url.includes('/rest/v1/leads')) {
        if (method === 'PATCH') {
          const patch = JSON.parse(String(init?.body)) as Record<string, unknown>;
          state.patches.push(patch);
          state.row = { ...state.row, ...patch };
        }
        return Response.json([state.row]);
      }
      if (url.includes('/rest/v1/lead_events')) {
        state.events.push(JSON.parse(String(init?.body)));
        return Response.json([{}]);
      }
      if (url.includes('/rest/v1/tenants')) return Response.json([SHOP]);
      return Response.json([]);
    }),
  );
  const send = async (body: Record<string, unknown>) => {
    const result = await handleLeadExtra({ leadId: LEAD, token, ...body }, env, (work) => void state.work.push(work), 0);
    await Promise.all(state.work);
    return result;
  };
  return { state, send };
};

describe('POST /api/lead-extra', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('changes the fitting and reprices it from the shop’s list', async () => {
    const { state, send } = setup();
    expect((await send({ mold: 'own' })).status).toBe(200);
    const next = { ...spec, mold: 'own' as const };
    expect(state.patches[0].total).toBe(price.total - 60);
    expect(state.patches[0]).toMatchObject({ total: priceBreakdown(CONFIG.pricing, next.teeth, next).total, spec: { mold: 'own' } });
    expect((state.patches[0].spec as { summary: string[] }).summary).toContain('Fit: I have a mold or scan');
    expect(state.events[0]).toMatchObject({ type: 'note', data: { from: 'customer', text: 'Picked their fitting: I have a mold or scan' } });
    expect(state.mail).toEqual([]);
  });

  it('writes nothing when the fitting is already the one picked', async () => {
    const { state, send } = setup();
    expect((await send({ mold: 'kit' })).status).toBe(200);
    expect(state.patches).toEqual([]);
  });

  it('refuses a fitting the shop doesn’t offer, and any change once the deposit is paid', async () => {
    expect((await setup().send({ mold: 'store' })).status).toBe(400);
    expect((await setup().send({ mold: 'nonsense' })).status).toBe(400);
    const paid = setup({ deposit_paid_at: '2026-12-22T18:05:00Z' });
    expect((await paid.send({ mold: 'own' })).status).toBe(409);
    expect(paid.state.patches).toEqual([]);
  });

  it('needs the lead’s own token', async () => {
    const { state, send } = setup();
    expect((await send({ mold: 'own', token: 'nope' })).status).toBe(401);
    expect((await send({ mold: 'own', token: signLeadToken('lead', '0b9d7a44-0000-4222-8333-444455556666', TENANT, env) })).status).toBe(401);
    expect(state.patches).toEqual([]);
  });

  it('puts the Instagram in the note the shop reads, replacing an earlier one', async () => {
    expect(withInstagram('Gift for my brother', '@ava')).toBe('Gift for my brother\nInstagram: @ava');
    expect(withInstagram('Gift\nInstagram: @old', '@ava')).toBe('Gift\nInstagram: @ava');
    const { state, send } = setup();
    await send({ instagram: ' @ava ' });
    expect(state.patches[0]).toEqual({ note: 'Instagram: @ava' });
  });

  it('emails the copy now if the shop’s first email already went', async () => {
    const { state, send } = setup({ notified_at: '2026-12-22T18:01:00Z' });
    expect((await send({ email: 'Ava@Test.dev' })).status).toBe(200);
    expect(state.patches[0]).toEqual({ email: 'ava@test.dev' });
    expect(state.mail.map((mail) => mail.to)).toEqual([['ava@test.dev']]);
  });

  it('leaves the copy to the first email when that is still coming', async () => {
    const { state, send } = setup();
    await send({ email: 'ava@test.dev' });
    expect(state.mail).toEqual([]);
  });

  it('sends one copy per lead and holds the daily cap', async () => {
    expect((await setup({ email: 'first@test.dev' }).send({ email: 'other@test.dev' })).status).toBe(409);
    expect((await setup({}, { emails: 3 }).send({ email: 'ava@test.dev' })).status).toBe(429);
    expect((await setup().send({ email: 'nope' })).status).toBe(400);
  });

  it('tells the shop about a change after its first email, in the same thread', async () => {
    const { state, send } = setup({ notified_at: '2026-12-22T18:01:00Z' });
    await send({ mold: 'own' });
    expect(state.mail).toHaveLength(1);
    expect(state.mail[0].to).toEqual(['shop@test.dev']);
    expect(state.mail[0].subject).toMatch(/^Re: New design from Ava/);
    expect(state.mail[0].text).toContain('Fitting: I have a mold or scan');
  });

  it('stops after too many changes', async () => {
    expect((await setup({}, { events: MAX_EXTRAS }).send({ mold: 'own' })).status).toBe(429);
  });
});
