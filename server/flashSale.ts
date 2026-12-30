import { FLASH_SALE, type SaleStatus } from '../src/lib/flashSale.js';
import { stripe, type StripeEnv } from './stripe.js';
import type { ApiResult } from './tenantApi.js';

// GET /api/sale: is the flash sale still on, and how many are left? Stripe
// decides, so the pages never offer a code that has run out: it turns the code
// off when the last shop takes it or the time is up, and the sale goes with it.

type Code = { active?: boolean; expires_at?: number | null; max_redemptions?: number | null; times_redeemed?: number };

export function saleStatus(code: Code | undefined, now = Date.now()): SaleStatus {
  const ends = Math.min(code?.expires_at ? code.expires_at * 1000 : Infinity, Date.parse(FLASH_SALE.ends));
  const left = code?.max_redemptions == null ? null : Math.max(0, code.max_redemptions - (code.times_redeemed ?? 0));
  if (!code?.active || now >= ends || left === 0) return { on: false };
  return { on: true, left, of: code.max_redemptions ?? null, ends: new Date(ends).toISOString() };
}

export async function handleSale(env: StripeEnv): Promise<ApiResult> {
  let body: SaleStatus = { on: false };
  let keep = 60;
  // Past the end there is nothing to ask Stripe.
  if (Date.now() < Date.parse(FLASH_SALE.ends)) {
    try {
      const found = await stripe<{ data?: Code[] }>(env, 'GET', '/v1/promotion_codes', { code: FLASH_SALE.code, active: true, limit: 1 });
      body = saleStatus(found.data?.[0]);
    } catch (error) {
      // No answer: the page shows the regular price, which is always true.
      console.error('sale', error instanceof Error ? error.message : error);
      keep = 10;
    }
  }
  return { status: 200, body, headers: { 'Cache-Control': `public, max-age=0, s-maxage=${keep}` } };
}
