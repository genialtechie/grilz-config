import { analyticsContext } from './analytics';
import type { Promo } from './promo';
import type { MoldId, RenderSpec } from './renderSpec';

// Browser side of POST /api/leads.

export type LeadSubmission = {
  tenant: string;
  configVersion: number;
  name: string;
  contact: string;
  email?: string;
  note?: string;
  spec: RenderSpec;
  preview: string;
  /** Whether a studio photo will be requested for this lead. */
  photo: boolean;
  turnstile?: string;
  /** A promo code the builder checked; the server checks it again and counts the use. */
  promo?: string;
  /** Honeypot: always empty for people. */
  website?: string;
  elapsedMs: number;
  /** Proof the contact phone was verified with a text code (lib/phoneAuth); the server checks it. */
  phoneToken?: string;
};

export type LeadReceipt = { leadId: string; token: string };

export type LeadOutcome = { ok: true; receipt: LeadReceipt } | { ok: false; error: string; code: string };

/** UTM tags, the landing path and the referring site (host only), never personal data. */
export function leadSource(): Record<string, string> {
  const source: Record<string, string> = { path: window.location.pathname };
  const params = new URLSearchParams(window.location.search);
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    const value = params.get(key);
    if (value) source[key] = value.slice(0, 120);
  }
  // The builder is often reached a page or two after the tagged link: fall back to this visit's attribution,
  // and keep where the shopper first came from (an earlier visit) alongside it.
  const context = analyticsContext();
  for (const [key, value] of Object.entries(context.utm)) if (!source[key]) source[key] = value.slice(0, 120);
  for (const [key, value] of Object.entries(context.first_touch)) source[key] = value.slice(0, 120);
  // Embedded on the shop's own website: embed.js passes the site's hostname.
  const embed = params.get('embed');
  if (embed && /^[a-z0-9.-]{1,253}$/i.test(embed)) source.embed = embed.toLowerCase();
  // On the shop's own domain (build.theirshop.com).
  if (document.querySelector('meta[name="vvs-shop"]')) source.domain = window.location.host.toLowerCase();
  try {
    if (document.referrer) source.ref = new URL(document.referrer).host;
  } catch {
    // ignore malformed referrers
  }
  return source;
}

export async function submitLead(submission: LeadSubmission): Promise<LeadOutcome> {
  try {
    const response = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...submission, source: leadSource(), analytics: analyticsContext() }),
    });
    const body = (await response.json().catch(() => ({}))) as { leadId?: string; token?: string; error?: string; code?: string };
    if (!response.ok || !body.leadId) {
      return { ok: false, error: body.error ?? 'Something went wrong. Please try again.', code: body.code ?? `http_${response.status}` };
    }
    return { ok: true, receipt: { leadId: body.leadId, token: body.token ?? '' } };
  } catch {
    return { ok: false, error: 'Could not send your design. Check your connection and try again.', code: 'network' };
  }
}

/** Checks a promo code with the shop: its terms, or why it doesn't apply (in the customer's words). */
export async function checkPromo(tenant: string, code: string): Promise<{ ok: true; promo: Promo } | { ok: false; error: string }> {
  try {
    const response = await fetch('/api/promo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tenant, code }) });
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; promo?: Promo; error?: string };
    if (body.ok && body.promo) return { ok: true, promo: body.promo };
    return { ok: false, error: body.error ?? "Couldn't check that code. Try again." };
  } catch {
    return { ok: false, error: "Couldn't check that code. Check your connection and try again." };
  }
}

/**
 * Adds what the shopper gives on the Sent screen, after the design went: how the shop gets the shape of their
 * teeth, their Instagram (shown to the shop as typed) or an email for a copy. The server reprices a new fitting.
 * POST /api/lead-extra { leadId, token, mold?, instagram?, email? }.
 */
export async function addToLead(receipt: LeadReceipt, extra: { mold?: MoldId; instagram?: string; email?: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch('/api/lead-extra', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadId: receipt.leadId, token: receipt.token, ...extra }),
    });
    if (response.ok) return { ok: true };
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: body.error ?? "Couldn't add that. Try again." };
  } catch {
    return { ok: false, error: "Couldn't add that. Check your connection and try again." };
  }
}
