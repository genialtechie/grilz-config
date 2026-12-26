import { waitUntil } from '@vercel/functions';
import { handleLeadExtra } from '../server/leadExtra.js';
import { handleLead } from '../server/leads.js';
import { handlePromo } from '../server/promos.js';
import { shopOnHost } from '../server/shopHost.js';

// Vercel function: POST /api/leads. A customer sends their design to the shop.
// Also POST /api/promo (rewritten to ?route=promo): the builder checks a promo
// code. And POST /api/lead-extra (?route=extra): what the shopper adds after
// sending (their fitting, Instagram, an email for a copy). Shares this function because the plan allows 12.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (required); RESEND_API_KEY,
// TURNSTILE_SECRET_KEY, PLATFORM_LEADS_EMAIL, LEAD_TOKEN_SECRET (optional).
// waitUntil keeps the fallback email alive after the response is sent.

export async function POST(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: 'Invalid request.', code: 'invalid' }, { status: 400 });
  }
  const ip = (request.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  const route = new URL(request.url).searchParams.get('route');
  // On a shop's own domain the request can only be for that shop (MAG-243).
  const named = (payload as { tenant?: unknown } | null)?.tenant;
  const onHost = typeof named === 'string' ? await shopOnHost(request.headers.get('host'), named, process.env) : 'yes';
  if (onHost === 'unavailable') {
    return Response.json({ error: 'Something went wrong. Please try again.', code: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  if (onHost === 'no') {
    return Response.json({ error: 'Invalid request.', code: 'wrong_shop' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const { status, body } =
    route === 'extra' ? await handleLeadExtra(payload, process.env, waitUntil) : route === 'promo' ? await handlePromo(payload, ip, process.env) : await handleLead(payload, ip, process.env, waitUntil);
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
