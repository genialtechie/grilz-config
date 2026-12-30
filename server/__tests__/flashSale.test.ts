import { afterEach, describe, expect, it, vi } from 'vitest';
import { FLASH_SALE, saleLeft } from '../../src/lib/flashSale';
import { handleSale, saleStatus } from '../flashSale';

const DURING = Date.parse('2027-01-02T12:00:00Z');
const END = Date.parse(FLASH_SALE.ends);
const code = { active: true, expires_at: END / 1000, max_redemptions: 5, times_redeemed: 1 };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the flash sale', () => {
  it('is on with what Stripe has left', () => {
    const sale = saleStatus(code, DURING);
    expect(sale).toEqual({ on: true, left: 4, of: 5, ends: new Date(END).toISOString() });
    expect(sale.on && saleLeft(sale)).toBe('4 of 5 left');
  });

  it('is off once it’s taken, turned off, missing or over', () => {
    expect(saleStatus({ ...code, times_redeemed: 5 }, DURING)).toEqual({ on: false });
    expect(saleStatus({ ...code, active: false }, DURING)).toEqual({ on: false });
    expect(saleStatus(undefined, DURING)).toEqual({ on: false });
    expect(saleStatus(code, END)).toEqual({ on: false });
    expect(saleStatus({ ...code, expires_at: null }, END)).toEqual({ on: false });
  });

  it('shows the regular price when Stripe doesn’t answer', async () => {
    vi.useFakeTimers({ now: DURING });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    expect((await handleSale({ STRIPE_SECRET_KEY: 'sk_test' })).body).toEqual({ on: false });
  });

  it('doesn’t ask Stripe after the end', async () => {
    vi.useFakeTimers({ now: END + 1 });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect((await handleSale({ STRIPE_SECRET_KEY: 'sk_test' })).body).toEqual({ on: false });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is worded so the sums are true', () => {
    // "A third of the price" and "3 months for the price of 1".
    expect(FLASH_SALE.price * 3).toBeLessThanOrEqual(FLASH_SALE.regular);
    expect(FLASH_SALE.price * FLASH_SALE.months).toBeLessThanOrEqual(FLASH_SALE.regular);
  });
});
