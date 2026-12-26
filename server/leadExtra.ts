import { withMarketQuote } from '../src/lib/metalMarket.js';
import { depositFor, priceBreakdown, type PriceBreakdown } from '../src/lib/pricing.js';
import { MOLDS, parseRenderSpec, summarizeDesign, type MoldId, type RenderSpec } from '../src/lib/renderSpec.js';
import type { Promo } from '../src/lib/promo.js';
import { createDb, hasDb } from './db.js';
import { checkLeadToken } from './leadTokens.js';
import type { Defer, LeadEnv, LeadResult } from './leads.js';
import { latestSpot } from './metalPrices.js';
import { confirmToCustomer, notifyLeadChange, tenantFor, type LeadRow } from './notify.js';
import { findPromo } from './promos.js';
import { isEmail, LIMITS } from './spam.js';
import { configForSession } from './tenants.js';

// POST /api/lead-extra (rewritten to /api/leads?route=extra): what the shopper adds on the Sent screen, after
// their design went: how the shop gets the shape of their teeth, their Instagram, or an email for a copy.
// The lead's 30-minute token is the only way in, so nobody can touch someone else's lead.

/** Enough for a shopper changing their mind; past it the token is being abused. */
export const MAX_EXTRAS = 12;
/** Taps within this long become one follow-up email to the shop. */
export const SETTLE_MS = 20_000;

const fail = (status: number, error: string, code = 'invalid'): LeadResult => ({ status, body: { error, code } });
const ok: LeadResult = { status: 200, body: { ok: true } };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The shop reads the handle in the lead's note, which its email and dashboard both show. */
export const withInstagram = (note: string | null, handle: string) => {
  const kept = (note ?? '').split('\n').filter((line) => line && !line.startsWith('Instagram: '));
  return [...kept, `Instagram: ${handle}`].join('\n');
};

type StoredLead = LeadRow & { spec: RenderSpec & { summary?: string[] }; price: PriceBreakdown };

export async function handleLeadExtra(payload: unknown, env: LeadEnv, defer: Defer, settleMs = SETTLE_MS): Promise<LeadResult> {
  if (!payload || typeof payload !== 'object') return fail(400, 'Invalid request.');
  const body = payload as Record<string, unknown>;
  const { leadId, token } = body;
  if (typeof leadId !== 'string' || !/^[0-9a-f-]{36}$/.test(leadId)) return fail(400, 'Invalid request.');
  if (!hasDb(env)) return fail(503, "Couldn't add that. Try again.", 'unavailable');
  const db = createDb(env);
  try {
    const [row] = await db.select<StoredLead>('leads', { id: `eq.${leadId}` });
    if (!row || !checkLeadToken('lead', leadId, row.tenant_id, token, env)) return fail(401, 'This page has expired. Text the shop instead.', 'expired');
    if ((await db.count('lead_events', { lead_id: `eq.${leadId}`, type: 'eq.note', 'data->>from': 'eq.customer' })) >= MAX_EXTRAS) return fail(429, 'Too many changes. Text the shop instead.', 'throttled');
    const tenant = await tenantFor(db, row.tenant_id, env);
    if (!tenant) return fail(503, "Couldn't add that. Try again.", 'unavailable');

    const patch: Record<string, unknown> = {};
    const added: { mold?: string; instagram?: string; email?: true } = {};
    const said: string[] = [];

    if (body.mold !== undefined) {
      const mold = MOLDS.find((item) => item.id === body.mold)?.id as MoldId | undefined;
      const session = await configForSession(tenant, row.config_version, env);
      const { catalog, deposit } = session.config;
      if (!mold || !catalog.molds.includes(mold)) return fail(400, 'That fitting isn’t offered here.');
      // The deposit was worked out from the price: once it's paid, the price stays put.
      if (row.deposit_paid_at) return fail(409, 'Your order has started. Text the shop to change your fitting.', 'paid');
      if (mold !== row.spec.mold) {
        const spec = parseRenderSpec({ ...row.spec, mold }, catalog);
        if (!spec) return fail(400, 'Your design has an option this shop no longer offers. Text the shop instead.', 'design');
        const pricing = session.config.pricing.market ? withMarketQuote(session.config.pricing, await latestSpot(env)) : session.config.pricing;
        // Their code was already used on this lead, so it keeps counting even if it has since run out.
        const code = row.price.promo?.code;
        let promo: Promo | null = null;
        if (code) {
          const used = (await findPromo(db, row.tenant_id, code)).row;
          if (used) promo = { code: used.code, kind: used.kind, value: Number(used.value), minOrder: Number(used.min_order) };
        }
        const price = priceBreakdown(pricing, spec.teeth, spec, catalog.addOns, promo);
        patch.spec = { ...spec, summary: summarizeDesign(spec, catalog.addOns, catalog.cuts) };
        patch.price = price;
        patch.total = price.total;
        patch.deposit = depositFor(deposit, price.total, session.config.pricing.display);
        added.mold = mold;
        said.push(`Picked their fitting: ${MOLDS.find((item) => item.id === mold)?.label}`);
      }
    }

    if (typeof body.instagram === 'string' && body.instagram.trim()) {
      const handle = body.instagram.replace(/\s+/g, ' ').trim().slice(0, 40);
      patch.note = withInstagram(row.note, handle);
      added.instagram = handle;
      said.push(`Added their Instagram: ${handle}`);
    }

    let emailAdded = false;
    if (typeof body.email === 'string' && body.email.trim()) {
      const email = body.email.trim().toLowerCase().slice(0, 120);
      if (!isEmail(email)) return fail(400, 'Check your email address.');
      // One copy per lead, and the same daily cap as an email typed before sending.
      if (row.email && row.email !== email) return fail(409, `A copy already went to ${row.email}.`, 'sent');
      if (!row.email) {
        const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        if ((await db.count('leads', { email: `eq.${email}`, created_at: `gte.${since}` })) >= LIMITS.perEmailDay) return fail(429, 'That email has had a few copies today already. Try again tomorrow.', 'throttled');
        patch.email = email;
        added.email = true;
        said.push('Asked for a copy by email');
        emailAdded = true;
      }
    }

    if (!Object.keys(patch).length) return ok;
    // A deposit paid between the read and this write keeps its price.
    const filter: Record<string, string> = { id: `eq.${leadId}`, ...(patch.price ? { deposit_paid_at: 'is.null' } : {}), ...(emailAdded ? { email: 'is.null' } : {}) };
    const [saved] = await db.update<LeadRow>('leads', filter, patch);
    if (!saved) return fail(409, "Couldn't add that. Text the shop instead.", 'changed');
    await db.insert('lead_events', { lead_id: leadId, tenant_id: row.tenant_id, type: 'note', data: { from: 'customer', text: said.join('. '), ...added } }).catch(() => {});

    // Not emailed yet: the shop's first email will already carry all of it.
    if (saved.notified_at) {
      const tasks: Promise<unknown>[] = [];
      if (emailAdded) tasks.push(confirmToCustomer(db, saved, tenant, env));
      if (added.mold || added.instagram) tasks.push(sleep(settleMs).then(() => notifyLeadChange(leadId, saved, env)));
      defer(Promise.all(tasks).catch((error) => console.error('lead extra notify failed', leadId, error instanceof Error ? error.message : error)));
    }
    return ok;
  } catch (error) {
    console.error('lead extra failed', leadId, error instanceof Error ? error.message : error);
    return fail(503, "Couldn't add that. Try again.", 'unavailable');
  }
}
