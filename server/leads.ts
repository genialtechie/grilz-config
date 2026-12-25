import { analyticsContextFrom, trackServerEvent, type AnalyticsEnv } from './analytics.js';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { withMarketQuote } from '../src/lib/metalMarket.js';
import { depositFor, offered, priceBreakdown } from '../src/lib/pricing.js';
import { parseRenderSpec, summarizeDesign } from '../src/lib/renderSpec.js';
import { createDb, DbError, hasDb } from './db.js';
import { latestSpot } from './metalPrices.js';
import { checkLeadToken, signLeadToken } from './leadTokens.js';
import { notifyLead, type NotifyEnv } from './notify.js';
import { photosConfigured, type PhotoEnv } from './openaiImage.js';
import { verifyPhoneToken, type PhoneEnv, type TokenVerifier } from './phoneAuth.js';
import { findPromo, type PromoRow } from './promos.js';
import { PROMO_REASONS, type Promo } from '../src/lib/promo.js';
import { hashIp, isEmail, LIMITS, looksAutomated, normaliseContact, verifyTurnstile, type SpamEnv } from './spam.js';
import { configForSession, getPublishedTenant, tenantIdFor } from './tenants.js';

// POST /api/leads: a customer sends their design to the shop.
// The server re-validates the design against the shop's catalog, recomputes the
// price from the shop's config (never the browser's number), stores the lead and
// its 3D capture, and makes sure the shop is emailed: right after the studio
// photo finishes, or after FALLBACK_MS without it, whichever comes first.

export type LeadEnv = NotifyEnv & SpamEnv & PhoneEnv & AnalyticsEnv & PhotoEnv & { LEAD_TOKEN_SECRET?: string };
export type LeadResult = { status: number; body: Record<string, unknown> };
/** Keeps background work (the fallback email) alive after the response is sent. */
export type Defer = (work: Promise<unknown>) => void;

/** How long the shop's email waits for the studio photo before going without it. */
export const FALLBACK_MS = 40_000;
/** The most that email waits for the 3D capture to be stored. */
const PREVIEW_WAIT_MS = 10_000;
const MAX_PREVIEW_BYTES = 3 * 1024 * 1024;

const fail = (status: number, error: string, code = 'invalid'): LeadResult => ({ status, body: { error, code } });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const secretFor = (env: LeadEnv) => env.LEAD_TOKEN_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || '';

/** Proves a render request may attach its photo to this lead, at this shop, for the next 30 minutes. */
export const leadToken = (leadId: string, tenantId: string, env: LeadEnv, now = Date.now()) => signLeadToken('lead', leadId, tenantId, env, now);

export const verifyLeadToken = (leadId: unknown, tenantId: string | null, token: unknown, env: LeadEnv, now = Date.now()): leadId is string =>
  checkLeadToken('lead', leadId, tenantId, token, env, now);

/** The browser's 3D capture, decoded and re-encoded so only a real, bounded JPEG is stored. */
async function readPreview(value: unknown): Promise<Uint8Array | null> {
  if (typeof value !== 'string') return null;
  const match = value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match || (match[2].length * 3) / 4 > MAX_PREVIEW_BYTES) return null;
  try {
    const jpeg = await sharp(Buffer.from(match[2], 'base64'), { limitInputPixels: 4096 * 4096 })
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 85 })
      .toBuffer();
    return new Uint8Array(jpeg);
  } catch {
    return null;
  }
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** UTM tags and the landing path only; anything else the browser sends is dropped. */
export const readSource = (value: unknown) => {
  if (!value || typeof value !== 'object') return {};
  const raw = value as Record<string, unknown>;
  const source: Record<string, string> = {};
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'first_utm_source', 'first_utm_medium', 'first_utm_campaign', 'first_utm_content', 'ref', 'path']) {
    const item = text(raw[key], 120);
    if (item) source[key] = item;
  }
  // Where the builder ran: embedded on the shop's site, or on its custom domain (hostnames only).
  for (const key of ['embed', 'domain']) {
    const item = text(raw[key], 253).toLowerCase();
    if (/^[a-z0-9.-]{1,253}(:\d{1,5})?$/.test(item)) source[key] = item;
  }
  return source;
};

/**
 * Who to reach: the phone a code proved (redesign flow: first name + verified
 * phone), or, from older clients, the typed Instagram handle or phone.
 * `instagram` is a handle sent alongside a verified phone, kept on the lead's event.
 */
export async function leadContact(
  body: Record<string, unknown>,
  env: LeadEnv,
  verifier?: TokenVerifier,
): Promise<{ ok: true; kind: 'instagram' | 'phone'; value: string; verified: boolean; instagram?: string } | { ok: false; result: LeadResult }> {
  const typed = normaliseContact(text(body.contact, 80));
  if (body.phoneToken !== undefined && body.phoneToken !== null && body.phoneToken !== '') {
    const check = await verifyPhoneToken(body.phoneToken, env, verifier);
    if (!check.ok) return { ok: false, result: fail(401, 'Your phone code expired. Get a new code and send again.', 'unverified') };
    return { ok: true, kind: 'phone', value: check.phone, verified: true, ...(typed?.kind === 'instagram' ? { instagram: typed.value } : {}) };
  }
  if (!typed) return { ok: false, result: fail(400, 'Add your Instagram handle or a US phone number.') };
  return { ok: true, ...typed, verified: false };
}

export async function handleLead(payload: unknown, ip: string, env: LeadEnv, defer: Defer, verifier?: TokenVerifier): Promise<LeadResult> {
  if (!payload || typeof payload !== 'object') return fail(400, 'Invalid request.');
  const body = payload as Record<string, unknown>;
  const analytics = analyticsContextFrom(body.analytics);

  const lookup = await getPublishedTenant(typeof body.tenant === 'string' ? body.tenant.toLowerCase() : '', env);
  if (!lookup.ok) return lookup.reason === 'unavailable' ? fail(503, 'Something went wrong. Please try again.', 'unavailable') : fail(404, 'Shop not found.', 'not_found');
  const tenant = lookup.tenant;
  if (tenant.status !== 'live') return fail(503, `${tenant.config.brand.name} isn't taking designs right now.`, 'paused');
  if (!hasDb(env)) return fail(503, 'Something went wrong. Please try again.', 'unavailable');

  // Bots get a success that goes nowhere, so they learn nothing about the checks.
  if (looksAutomated({ honeypot: body.website, elapsedMs: body.elapsedMs })) {
    return { status: 200, body: { ok: true, leadId: randomUUID(), token: '' } };
  }

  const name = text(body.name, 80);
  if (name.length < 2) return fail(400, 'Add your name.');
  const reach = await leadContact(body, env, verifier);
  if (!reach.ok) return reach.result;
  const contact = reach;
  const email = text(body.email, 120).toLowerCase();
  if (email && !isEmail(email)) return fail(400, 'Check your email address.');
  const note = text(body.note, 300);

  const session = await configForSession(tenant, body.configVersion, env);
  // Market-linked metal is priced at today's stored price, whatever the browser had.
  if (session.config.pricing.market) session.config = { ...session.config, pricing: withMarketQuote(session.config.pricing, await latestSpot(env)) };
  const spec = parseRenderSpec(body.spec, session.config.catalog);
  // An iced combination outside the shop's all-in price table isn't offered (MAG-97).
  if (!spec || spec.teeth.length === 0 || !spec.teeth.every((tooth) => offered(session.config.pricing, tooth))) return fail(400, 'Your design has an option this shop no longer offers. Refresh and try again.', 'design');
  // The human check works once, so it is only spent on a request that is otherwise ready to send.
  if (!(await verifyTurnstile(body.turnstile, ip, env))) return fail(400, 'Please confirm you are human and try again.', 'verify');
  const tenantId = await tenantIdFor(tenant, env);
  if (!tenantId) return fail(503, 'Something went wrong. Please try again.', 'unavailable');
  const db = createDb(env);
  const ipHash = hashIp(ip, secretFor(env));

  // A promo code is checked again here (the builder's check is only a preview) and priced in.
  let promo: Promo | null = null;
  let promoRow: PromoRow | undefined;
  if (typeof body.promo === 'string' && body.promo.trim()) {
    try {
      const found = await findPromo(db, tenantId, body.promo);
      if (!found.status.ok) return fail(400, `${PROMO_REASONS[found.status.reason]} Remove it and send your design again.`, 'promo');
      promo = found.status.promo;
      promoRow = found.row;
    } catch (error) {
      console.error('lead promo lookup failed', tenant.slug, error instanceof Error ? error.message : error);
      return fail(503, 'Something went wrong. Please try again.', 'unavailable');
    }
  }
  const price = priceBreakdown(session.config.pricing, spec.teeth, spec, session.config.catalog.addOns, promo);
  const deposit = depositFor(session.config.deposit, price.total, session.config.pricing.display);

  // The use is counted just before the lead is stored, and given back if it isn't.
  let redeemed = false;
  const release = async () => {
    if (!redeemed || !promoRow) return;
    redeemed = false;
    await db.rpc('release_promo', { promo: promoRow.id }).catch((error) => console.error('promo release failed', error instanceof Error ? error.message : error));
  };

  try {
    if (promoRow && price.promo?.amount) {
      redeemed = await db.rpc<boolean>('redeem_promo', { promo: promoRow.id });
      if (!redeemed) return fail(409, `${PROMO_REASONS.used_up} Remove it and send your design again.`, 'promo');
    }
    const leadId = randomUUID();
    const preview = await readPreview(body.preview);
    const previewPath = preview ? `${tenantId}/${leadId}/preview.jpg` : null;

    // A photo will follow when the shop has AI photos and the browser asked for one.
    const wantsPhoto = body.photo === true && photosConfigured(env) && tenant.config.ai.monthlyGenerations > 0;
    // Limits are checked and the lead inserted under one database lock, so a burst can't slip past them.
    const created = await db.rpc<string>('create_lead', {
      per_ip_hour: LIMITS.perIpHour,
      per_shop_day: LIMITS.perShopDay,
      per_email_day: LIMITS.perEmailDay,
      lead: {
        id: leadId,
        tenant_id: tenantId,
        name,
        contact: contact.value,
        email: email || null,
        note: note || null,
        spec: { ...spec, summary: summarizeDesign(spec, session.config.catalog.addOns, session.config.catalog.cuts) },
        price,
        total: price.total,
        deposit,
        config_version: session.version,
        preview_path: previewPath,
        source: readSource(body.source),
        ip_hash: ipHash,
        render_status: wantsPhoto ? 'rendering' : 'none',
        phone_verified: contact.verified,
        event: { contact_kind: contact.kind, ...(contact.verified ? { phone_verified: true } : {}), ...(contact.instagram ? { instagram: contact.instagram } : {}), ...(analytics.distinctId ? { distinct_id: analytics.distinctId } : {}) },
      },
    });
    if (created !== 'ok') {
      await release();
      if (created === 'shop') console.error('lead daily cap reached', tenant.slug);
      const message =
        created === 'shop'
          ? 'The shop is getting a lot of designs right now. Please try again later.'
          : created === 'email'
            ? 'That email has sent a few designs today already. Leave it blank, or try again tomorrow.'
            : 'You have sent a few designs already. Message the shop directly, or try again later.';
      return fail(429, message, 'throttled');
    }

    // Stored only once the lead is accepted, so throttled requests never reach storage. The customer doesn't wait for it.
    const stored =
      preview && previewPath
        ? db.upload('lead-media', previewPath, preview, 'image/jpeg').catch(async (error) => {
            console.error('lead preview upload failed', error instanceof Error ? error.message : error);
            await db.update('leads', { id: `eq.${leadId}` }, { preview_path: null }).catch(() => {});
          })
        : Promise.resolve();
    defer(stored);

    // Safety net: the shop hears about every lead even if the photo never arrives.
    defer(
      (async () => {
        await Promise.all([wantsPhoto && sleep(FALLBACK_MS), Promise.race([stored, sleep(PREVIEW_WAIT_MS)])]);
        await notifyLead(leadId, wantsPhoto ? 'timeout' : 'final', env);
      })().catch((error) => console.error('lead notify failed', leadId, error instanceof Error ? error.message : error)),
    );

    // The lead event, server side (MAG-244). Off the request path: a slow analytics call never delays the customer.
    defer(
      trackServerEvent(
        env,
        'lead_submitted',
        { tenant: tenant.slug, total: price.total, lead_id: leadId, verified_phone: contact.verified, path: (readSource(body.source) as { path?: string }).path ?? null },
        analytics,
        `lead:${leadId}`,
        { set: { last_lead_at: new Date().toISOString(), last_lead_total: price.total, last_lead_tenant: tenant.slug }, setOnce: { first_lead_at: new Date().toISOString() } },
      ),
    );
    return { status: 200, body: { ok: true, leadId, token: leadToken(leadId, tenantId, env), total: price.total, deposit } };
  } catch (error) {
    await release();
    console.error('lead failed', tenant.slug, error instanceof DbError ? error.message : error);
    return fail(503, 'Something went wrong. Please try again.', 'unavailable');
  }
}
