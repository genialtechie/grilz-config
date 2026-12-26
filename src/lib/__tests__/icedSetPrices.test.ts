import { describe, expect, it } from 'vitest';
import { priceBreakdown, priceHints, volumeHints } from '../pricing';
import { DEFAULT_SET, type KaratId, type MetalId, type RenderTooth, type ToothDesign } from '../renderSpec';
import { parseTenantConfig, type TenantPricing } from '../tenant/schema';
import { VVSLAB_CONFIG } from '../tenant/vvslab';

// Iced set tiers (Lawrence / weezy-wit-da-drip, Dec 3). Silver, moissanite: plain $50 a tooth,
// iced $85 a tooth (metal $50 + stones $35), no fee. His iced set prices: 6 = $500 … 20 = $1,250.
const LAWRENCE: TenantPricing = {
  ...VVSLAB_CONFIG.pricing,
  base: 0,
  metalPerTooth: { yellow: 50, white: 50, rose: 50, silver: 50, platinum: 50 },
  stonePerTooth: { moissanite: 35, lab: 0, natural: 0 },
  settingPerTooth: { honeycomb: 0, mosaic: 0, prong: 0 },
  stylePerTooth: { solid: 0, 'open-face': 0, 'diamond-cut': 0, 'diamond-dust': 0, engraving: 0, opals: 0 },
  extras: { fangs: 0, permanent: 0, photo: 0 },
  cuts: { deep: { amount: 0, per: 'order' }, permanent: { amount: 0, per: 'order' } },
  inscription: { cut: 0, iced: 0, engraved: 0 },
  minimumOrder: 0,
  setPrices: [
    { size: 6, type: 'iced', prices: { silver: 500 } },
    { size: 8, type: 'iced', prices: { silver: 650 } },
    { size: 10, type: 'iced', prices: { silver: 800 } },
    { size: 12, type: 'iced', prices: { silver: 900 } },
    { size: 16, type: 'iced', prices: { silver: 1100 } },
    { size: 20, type: 'iced', prices: { silver: 1250 } },
  ],
};

const tooth = (metal: MetalId, karat: KaratId, extra: Partial<ToothDesign> = {}): ToothDesign => ({
  metal, karat, type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite', ...extra,
});

// Top teeth first, then bottom: 12 = 6/6, 16 = 8/8, 20 = 10/10.
const setOf = (count: number, extra: Partial<ToothDesign>, metal: MetalId = 'silver'): RenderTooth[] => {
  const top = Math.min(count, 12);
  const bottom = count - top;
  return [
    ...Array.from({ length: top }, (_, i) => ({ ...tooth(metal, '10k', extra), index: i })),
    ...Array.from({ length: bottom }, (_, i) => ({ ...tooth(metal, '10k', extra), index: 16 + i })),
  ];
};
const total = (pricing: TenantPricing, teeth: RenderTooth[]) => priceBreakdown(pricing, teeth, DEFAULT_SET).total;

describe('iced set tiers — Lawrence’s list', () => {
  it.each([
    [1, 85],
    [6, 500],
    [8, 650],
    [10, 800],
    [12, 900],
    [16, 1100],
    [20, 1250],
  ])('%i iced silver teeth total $%i', (count, expected) => {
    expect(total(LAWRENCE, setOf(count, { type: 'iced' }))).toBe(expected);
  });

  it.each([1, 6, 12, 20])('%i plain silver teeth are $50 a tooth, with no set price', (count) => {
    expect(total(LAWRENCE, setOf(count, { type: 'plain' }))).toBe(50 * count);
  });

  it('never shows an iced set price on a metal card, whatever the order of the tiers', () => {
    expect(total(LAWRENCE, setOf(6, { type: 'plain' }))).toBe(300);
    expect(priceHints(LAWRENCE).metal('silver', '10k')).toBe('$50 / tooth');
    // Plain and iced tiers of the same size: the plain one is shown, even stored second.
    const both: TenantPricing = { ...LAWRENCE, setPrices: [...LAWRENCE.setPrices!, { size: 6, prices: { silver: 270 } }] };
    expect(priceHints(both).metal('silver', '10k')).toBe('$50 / tooth · 6 teeth $270');
  });

  it('shows the iced set saving as its own line', () => {
    const lines = priceBreakdown(LAWRENCE, setOf(12, { type: 'iced' }), DEFAULT_SET).lines;
    expect(lines).toContainEqual({ label: 'Iced set price · Silver · 12 teeth', amount: -120 });
  });

  it('keeps plain and iced teeth of the same metal apart', () => {
    // 6 iced ($500, tier) + 6 plain ($50 each, no set price) = $800.
    const teeth = [...setOf(6, { type: 'iced' }).slice(0, 6), ...setOf(6, { type: 'plain' }).map((t, i) => ({ ...t, index: 16 + i }))];
    expect(total(LAWRENCE, teeth)).toBe(800);
  });

  it('an untyped tier still prices plain teeth, and iced teeth keep their iced tier', () => {
    // An untyped 12-tooth tier at $480 applies to the plain 12; the iced 12 takes its $900 iced tier.
    const pricing: TenantPricing = { ...LAWRENCE, setPrices: [...(LAWRENCE.setPrices ?? []), { size: 12, prices: { silver: 480 } }] };
    expect(total(pricing, setOf(12, { type: 'plain' }))).toBe(480);
    expect(total(pricing, setOf(12, { type: 'iced' }))).toBe(900);
  });

  it('an iced tier leaves untyped totals alone (Nate and Luckey have no iced tiers)', () => {
    const untyped: TenantPricing = { ...LAWRENCE, setPrices: [{ size: 12, prices: { silver: 480 } }] };
    const withIced: TenantPricing = { ...untyped, setPrices: [...(untyped.setPrices ?? []), { size: 6, type: 'iced', prices: { silver: 500 } }] };
    expect(total(withIced, setOf(12, { type: 'plain' }))).toBe(480);
    expect(total(withIced, setOf(12, { type: 'plain' }))).toBe(total(untyped, setOf(12, { type: 'plain' })));
  });
});

describe('iced set tiers — hints', () => {
  it('names the next iced tier when the saving is worth a line', () => {
    const pricing: TenantPricing = { ...LAWRENCE, setPrices: [{ size: 10, type: 'iced', prices: { silver: 700 } }] };
    expect(volumeHints(pricing, setOf(1, { type: 'iced' }))).toEqual([{ key: 'silver', label: 'Silver iced', more: 9, saving: 15 }]);
  });
});

describe('set-price tiers — schema', () => {
  const base = { ...VVSLAB_CONFIG };
  const withSetPrices = (setPrices: unknown) => parseTenantConfig({ ...base, pricing: { ...base.pricing, setPrices } });

  it('accepts eight tiers', () => {
    const tiers = [2, 4, 6, 8, 10, 12, 16, 20].map((size) => ({ size, prices: { silver: 100 } }));
    expect(withSetPrices(tiers).ok).toBe(true);
  });

  it('refuses nine tiers', () => {
    const tiers = [2, 4, 6, 8, 10, 12, 16, 20, 24].map((size) => ({ size, prices: { silver: 100 } }));
    expect(withSetPrices(tiers).ok).toBe(false);
  });

  it('allows the same size once plain and once iced', () => {
    expect(withSetPrices([{ size: 12, prices: { silver: 400 } }, { size: 12, type: 'iced', prices: { silver: 900 } }]).ok).toBe(true);
  });

  it('refuses a duplicate size of the same type', () => {
    expect(withSetPrices([{ size: 12, type: 'iced', prices: { silver: 900 } }, { size: 12, type: 'iced', prices: { silver: 950 } }]).ok).toBe(false);
    expect(withSetPrices([{ size: 12, prices: { silver: 400 } }, { size: 12, prices: { silver: 450 } }]).ok).toBe(false);
  });
});
