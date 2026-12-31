import { describe, expect, it } from 'vitest';
import { hasMarketPrice, MARKET_DEFAULTS, withMarketQuote } from '../metalMarket';
import { priceBreakdown, priceHints, setPriceKeyLabel } from '../pricing';
import { DEFAULT_SET, summarizeDesign, type RenderTooth, type ToothDesign } from '../renderSpec';
import { parseTenantConfig, type TenantConfig, type TenantPricing } from '../tenant/schema';
import { VVSLAB_CONFIG } from '../tenant/vvslab';
import { toggleOption } from '../../admin/toggleOption';

// Dental gold (one grade, no karat), and iced sets that follow the shop's set prices.

const SIZES = [4, 6, 8, 10, 12];
const SETS = { silver: [475, 625, 750, 875, 995], dental: [480, 680, 860, 1040, 1220], '10k': [660, 960, 1250, 1540, 1830], '14k': [880, 1300, 1700, 2100, 2480] } as const;
const STONES = { moissanite: { silver: 40, dental: 40, '10k': 80, '14k': 120 }, lab: { silver: 100, '10k': 200, '14k': 300 } } as const;
const PLAIN = { silver: 100, dental: 125, '10k': 165, '14k': 220 } as const;
type Key = keyof typeof PLAIN;

const pricing: TenantPricing = {
  ...VVSLAB_CONFIG.pricing,
  display: 'exact',
  base: 0,
  minimumOrder: 0,
  volume: undefined,
  positions: undefined,
  colourSurcharge: undefined,
  metalPerTooth: { yellow: 165, white: 165, rose: 165, dental: 125, silver: 100 },
  karatMultiplier: { '10k': 1, '14k': 1.33334 },
  settingPerTooth: { honeycomb: 0 },
  setPrices: SIZES.map((size, at) => ({ size, prices: Object.fromEntries(Object.entries(SETS).map(([key, row]) => [key, row[at]])) })),
  icedPerTooth: Object.fromEntries(Object.entries(STONES).map(([stone, row]) => [stone, Object.fromEntries(Object.entries(row).map(([key, add]) => [key, PLAIN[key as Key] + add]))])),
  icedUsesSetPrices: true,
};
const design = (key: Key): Pick<ToothDesign, 'metal' | 'karat'> => (key === 'silver' || key === 'dental' ? { metal: key, karat: '10k' } : { metal: 'yellow', karat: key });
const teeth = (count: number, key: Key, patch: Partial<ToothDesign> = {}): RenderTooth[] =>
  Array.from({ length: count }, (_, index) => ({ index: index < 8 ? index + 4 : index + 12, type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite', ...design(key), ...patch }));
const total = (list: RenderTooth[], shop = pricing) => priceBreakdown(shop, list, DEFAULT_SET).total;

describe('dental gold', () => {
  it('is priced per tooth, then by set', () => {
    expect([1, 2, 3].map((count) => total(teeth(count, 'dental')))).toEqual([125, 250, 375]);
    expect(SIZES.map((size) => total(teeth(size, 'dental')))).toEqual([...SETS.dental]);
  });

  it('has a name everywhere and no karat', () => {
    expect(setPriceKeyLabel('dental')).toBe('Dental gold');
    expect(priceHints(pricing).metal('dental', '14k')).toBe('$125 / tooth · 4 teeth $480');
    expect(summarizeDesign({ ...DEFAULT_SET, teeth: teeth(6, 'dental') }).join(' ')).toMatch(/Dental gold(?! \d+K)/);
  });

  it('never follows the market price', () => {
    expect(hasMarketPrice('dental')).toBe(false);
    const market = { ...MARKET_DEFAULTS, gramsPerTooth: { ...MARKET_DEFAULTS.gramsPerTooth, dental: 2 } };
    const quoted = withMarketQuote({ ...pricing, market }, { gold: 4000, silver: 50, platinum: 1600, asOf: '2026-12-31', source: 'test' });
    expect(quoted.market!.quote!.perTooth.dental).toBeUndefined();
  });

  it('is off until a shop turns it on, and never starts out free', () => {
    expect(VVSLAB_CONFIG.catalog.metals).not.toContain('dental');
    const draft: TenantConfig = structuredClone(VVSLAB_CONFIG);
    toggleOption(draft, 'metals', 'dental', true);
    expect(draft.pricing.metalPerTooth.dental).toBeGreaterThan(0);
    expect(parseTenantConfig(draft).ok).toBe(true);
  });
});

describe('iced sets that follow set prices', () => {
  it('is the set price plus the stones, at every size and metal', () => {
    for (const [stone, row] of Object.entries(STONES)) {
      for (const [key, add] of Object.entries(row)) {
        const ice = { type: 'iced', stone: stone as ToothDesign['stone'] } as const;
        [1, 2, 3].forEach((count) => expect(total(teeth(count, key as Key, ice))).toBe(count * (PLAIN[key as Key] + add)));
        SIZES.forEach((size, at) => expect(total(teeth(size, key as Key, ice))).toBe(SETS[key as Key][at] + size * add));
      }
    }
  });

  it('counts plain and iced teeth of one metal together', () => {
    const mixed = teeth(8, '10k').map((tooth, at) => (at < 4 ? { ...tooth, type: 'iced' as const } : tooth));
    expect(total(mixed)).toBe(1250 + 4 * 80);
  });

  it('adds no colour surcharge to an all-in price', () => {
    const shop = { ...pricing, colourSurcharge: { white: 40 } };
    expect(total(teeth(2, '10k', { type: 'iced', metal: 'white' }), shop)).toBe(2 * 245);
  });

  it('changes nothing for a shop without the switch', () => {
    expect(total(teeth(8, '10k', { type: 'iced' }), { ...pricing, icedUsesSetPrices: undefined })).toBe(8 * 245);
  });
});
