import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FLASH_SALE } from '../../../lib/flashSale';
import { PRICING } from '../../../lib/sitePages';

describe('the flash sale on /pricing', () => {
  it('says the same prices as the sale and the plan', () => {
    expect(PRICING.sale.lede).toContain(`$${FLASH_SALE.price} a month for your first ${FLASH_SALE.months} months`);
    expect(PRICING.plan.amount).toBe(`$${FLASH_SALE.regular}`);
  });

  it('asks through a route the site has', () => {
    const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] };
    expect(rewrites).toContainEqual({ source: '/api/sale', destination: '/api/deposit?route=sale' });
  });
});
