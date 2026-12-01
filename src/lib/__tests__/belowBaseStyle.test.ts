import { describe, expect, it } from 'vitest';
import { MARKET_DEFAULTS } from '../metalMarket';
import { priceBreakdown, priceHints, patchIcedOpenFace } from '../pricing';
import { DEFAULT_SET, describeSpec, parseRenderSpec, type KaratId, type MetalId, type RenderTooth, type ToothDesign } from '../renderSpec';
import { parseTenantConfig, type TenantPricing } from '../tenant/schema';
import { describeChanges } from '../tenant/diff';
import { VVSLAB_CONFIG } from '../tenant/vvslab';

// A below-base style (MAG-219), on Luckey's real table: silver $80, 10K
// $115, 14K $180, 18K $220 a tooth, and a $50 appointment fee. His cuts are
// deep free, permanent $100 an order. Trax lists Windows at -$60 a tooth in
// its per-tooth price book; vvslab's Windows is open-face (its render text
// already says "open-face windows"), so the demo price here is open-face
// at -$60 against a Solid base of $0.

const LUCKEY: TenantPricing = {
  ...VVSLAB_CONFIG.pricing,
  base: 50,
  baseLabel: 'Appointment fee',
  metalPerTooth: { yellow: 100, white: 100, rose: 100, silver: 80, platinum: 320 },
  karatMultiplier: { '10k': 1.15, '14k': 1.8, '18k': 2.2, '22k': 2.3 },
  stylePerTooth: { solid: 0, 'open-face': 15, 'diamond-cut': 20, 'diamond-dust': 20, engraving: 30, opals: 60 },
  cuts: { deep: { amount: 0, per: 'tooth' }, permanent: { amount: 100, per: 'order' } },
  setPrices: [
    { size: 12, prices: { silver: 400, '10k': 1250, '14k': 1800, '18k': 2640 } },
    { size: 16, prices: { silver: 500, '10k': 1650, '14k': 2400, '18k': 3520 } },
    { size: 20, prices: { silver: 700, '10k': 2050, '14k': 3000, '18k': 4400 } },
    { size: 24, prices: { silver: 900, '10k': 2450, '14k': 3600, '18k': 5280 } },
  ],
  colourSurcharge: { white: 40, rose: 40 },
  extraPerTooth: {
    starburst: 25, pineapple: 25, princess: 20, nugget: 35, 'enamel-fill': 30, '3d': 30,
  },
};

// The same table with open-face priced below the Solid base.
const BELOW: TenantPricing = { ...LUCKEY, stylePerTooth: { ...LUCKEY.stylePerTooth, 'open-face': -60 } };

const tooth = (metal: MetalId, karat: KaratId, extra: Partial<ToothDesign> = {}): ToothDesign => ({
  metal, karat, type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite', ...extra,
});

// Top teeth first, then bottom: 12 = 6/6, 16 = 8/8, 20 = 10/10, 24 = 12/12.
const setOf = (count: number, metal: MetalId, karat: KaratId, extra: Partial<ToothDesign> = {}): RenderTooth[] => {
  const top = Math.min(count, 12);
  const bottom = count - top;
  return [
    ...Array.from({ length: top }, (_, i) => ({ ...tooth(metal, karat, extra), index: i })),
    ...Array.from({ length: bottom }, (_, i) => ({ ...tooth(metal, karat, extra), index: 16 + i })),
  ];
};

const quote = (pricing: TenantPricing, teeth: RenderTooth[]) => priceBreakdown(pricing, teeth, DEFAULT_SET);
const line = (pricing: TenantPricing, teeth: RenderTooth[], startsWith: string) =>
  quote(pricing, teeth).lines.find((item) => item.label.startsWith(startsWith));

describe('a below-base style (MAG-219)', () => {
  it('shows openly as -$60 / tooth on the style card, not "+$-60"', () => {
    expect(priceHints(BELOW).style('open-face')).toBe('-$60 / tooth');
    expect(priceHints(BELOW).style('solid')).toBe('Included');
    expect(priceHints(BELOW).style('diamond-cut')).toBe('+$20 / tooth');
  });

  it('makes a set cheaper than the same set in the base style, with the saving shown', () => {
    const teeth = setOf(6, 'yellow', '10k', { style: 'open-face' });
    // 6 × $115 metal − 6 × $60 finish + $50 fee.
    expect(line(BELOW, teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: -360 });
    expect(quote(BELOW, teeth).total).toBe(380);
    expect(quote(LUCKEY, setOf(6, 'yellow', '10k')).total).toBe(740);
  });

  it('stacks on a set price — the saving comes off the set-priced total too', () => {
    const teeth = setOf(12, 'yellow', '10k', { style: 'open-face' });
    // Set price $1,250 + 12 × -$60 finish + $50 fee; the Set price line
    // still shows the -$130 saving off the per-tooth metal total.
    expect(line(BELOW, teeth, 'Metal')).toEqual({ label: 'Metal · 12 teeth', amount: 1380 });
    expect(line(BELOW, teeth, 'Set price')).toEqual({ label: 'Set price · 10K · 12 teeth', amount: -130 });
    expect(line(BELOW, teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: -720 });
    expect(quote(BELOW, teeth).total).toBe(580);
    expect(quote(LUCKEY, setOf(12, 'yellow', '10k')).total).toBe(1300);
  });

  it('still reduces a market-quoted total — a style finish is labour, not a metal price', () => {
    // A market quote of $140 a tooth for 10K gold, forged the same way the
    // metal-market tests forge one (the server rebuilds the real quote).
    const quoted: TenantPricing = {
      ...BELOW,
      market: {
        ...MARKET_DEFAULTS,
        enabled: true,
        quote: { asOf: '2026-11-25T00:00:00.000Z', gold: 4000, silver: 50, platinum: 1600, perTooth: { 'yellow:10k': 140 } },
      },
    };
    const teeth = setOf(6, 'yellow', '10k', { style: 'open-face' });
    expect(line(quoted, teeth, 'Set price')).toBeUndefined();
    expect(quote(quoted, teeth).total).toBe(50 + 840 - 360);
    expect(quote(quoted, teeth).market).toEqual({ asOf: '2026-11-25T00:00:00.000Z', gold: 4000, silver: 50, platinum: 1600 });
    // The same quoted set in Solid costs the full $890 — the -$360 is the
    // finish, not a phantom metal saving (contrast the colour surcharge,
    // which returns $0 on a quote because it IS a metal price).
    expect(quote(quoted, setOf(6, 'yellow', '10k')).total).toBe(890);
  });

  it('shrinks the % volume-discount base — the discount is a % of what is actually charged', () => {
    // No set prices here, so the 10% tier applies to the whole per-tooth
    // total: ($1,380 metal − $720 finish) × 10% = $66 off.
    const priced: TenantPricing = { ...BELOW, setPrices: undefined, volume: [{ minTeeth: 12, percentOff: 10 }] };
    const teeth = setOf(12, 'yellow', '10k', { style: 'open-face' });
    expect(line(priced, teeth, 'Set discount')).toEqual({ label: 'Set discount · 12 teeth, 10% off', amount: -66 });
    expect(quote(priced, teeth).total).toBe(1380 - 720 - 66 + 50);
    expect(quote({ ...priced, stylePerTooth: { ...priced.stylePerTooth, 'open-face': 0 } }, teeth).total).toBe(1380 - 138 + 50);
  });

  it('never lets the % discount flip into a surcharge on set-priced teeth (re-review F2)', () => {
    // Set-priced 12× 10K open-face + a 10% volume tier: the % base is just
    // the -$720 finish (set-priced metal is 0 in the base), so without the
    // clamp the "discount" line would be +$72 — a surcharge labelled as a
    // discount. The discount is clamped to ≤ 0, so the tier simply gives
    // nothing here and the total is the same $580 as without the tier.
    const priced: TenantPricing = { ...BELOW, volume: [{ minTeeth: 12, percentOff: 10 }] };
    const teeth = setOf(12, 'yellow', '10k', { style: 'open-face' });
    expect(line(priced, teeth, 'Set discount')).toBeUndefined();
    expect(quote(priced, teeth).total).toBe(580);
  });

  it('counts in the back-teeth delta — a cheaper back tooth saves less on the back-teeth share', () => {
    // 3 front teeth + 2 molars at 50%: each back tooth is (metal $115 +
    // finish -$60) × (0.5 − 1) = -$27.50, so -$55 over the two.
    const priced: TenantPricing = { ...BELOW, positions: { premolar: 50, molar: 50 } };
    const teeth = [5, 6, 7, 0, 1].map((index) => ({ ...tooth('yellow', '10k', { style: 'open-face' }), index }));
    expect(line(priced, teeth, 'Back teeth')).toEqual({ label: 'Back teeth · 2 teeth', amount: -55 });
    expect(quote(priced, teeth).total).toBe(50 + 575 - 300 - 55);
    // The same set in Solid: back teeth save the full $57.50 each.
    expect(quote(priced, teeth.map((item) => ({ ...item, style: 'solid' as const }))).total).toBe(50 + 575 - 115);
  });

  it('does not discount iced open-face teeth by default — a below-base style is plain-only (MAG-225)', () => {
    // 6 iced open-face 10K teeth, moissanite $75 a tooth, honeycomb $0:
    // metal $690 + stones $450 + finish $0 + fee $50. The -$60 style price
    // is plain-only unless the shop opts in (applyBelowBase), so an iced
    // open-face set costs the same as with the style at $0.
    const teeth = setOf(6, 'yellow', '10k', { type: 'iced', style: 'open-face' });
    expect(line(BELOW, teeth, 'Style & finish')).toBeUndefined();
    expect(quote(BELOW, teeth).total).toBe(1190);
    expect(quote({ ...BELOW, stylePerTooth: { ...BELOW.stylePerTooth, 'open-face': 0 } }, teeth).total).toBe(1190);
    // At Luckey's +$15 open-face price the same set is $1,280 — a positive
    // style price still falls back to iced open-face teeth.
    expect(quote(LUCKEY, teeth).total).toBe(1280);
  });

  it('applies to iced open-face teeth when the shop opts in (MAG-225)', () => {
    // The same set with applyBelowBase: the -$60 style price flows through
    // to iced open-face teeth, as it did before MAG-225.
    const optedIn: TenantPricing = { ...BELOW, icedOpenFace: { stoneShare: 100, applyBelowBase: true } };
    const teeth = setOf(6, 'yellow', '10k', { type: 'iced', style: 'open-face' });
    expect(line(optedIn, teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: -360 });
    expect(quote(optedIn, teeth).total).toBe(830);
  });

  it('does not leak onto full-face iced teeth — they take no finish at all', () => {
    // Even with diamond-cut priced at -$60, an iced tooth's finish is $0:
    // stones cover the whole face, so there is no finish to discount.
    const priced: TenantPricing = { ...BELOW, stylePerTooth: { ...BELOW.stylePerTooth, 'diamond-cut': -60 } };
    const teeth = setOf(6, 'yellow', '10k', { type: 'iced', style: 'diamond-cut' });
    expect(line(priced, teeth, 'Style & finish')).toBeUndefined();
    expect(quote(priced, teeth).total).toBe(6 * 115 + 6 * 75 + 50);
  });

  it('composes per tooth — a mixed set saves only on the below-base teeth', () => {
    const teeth = [
      ...[5, 6].map((index) => ({ ...tooth('yellow', '10k'), index })),
      ...[7, 8, 9, 10].map((index) => ({ ...tooth('yellow', '10k', { style: 'open-face' }), index })),
    ];
    expect(line(BELOW, teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: -240 });
    expect(quote(BELOW, teeth).total).toBe(6 * 115 - 240 + 50);
  });

  it('is still named in the render prompt — a cheap style is not dropped from the design', () => {
    const spec = parseRenderSpec({
      teeth: setOf(6, 'yellow', '10k', { style: 'open-face' }),
      cut: 'deep', fangs: false, vision: '', inscriptions: [],
    });
    expect(spec).not.toBeNull();
    expect(describeSpec(spec!)).toContain('open-face windows');
  });
});

describe('a below-base style in the config (MAG-219)', () => {
  const belowConfig = {
    ...VVSLAB_CONFIG,
    pricing: { ...VVSLAB_CONFIG.pricing, stylePerTooth: { ...VVSLAB_CONFIG.pricing.stylePerTooth, 'open-face': -60 } },
  };

  it('saves: the schema allows a negative style price', () => {
    expect(parseTenantConfig(belowConfig).ok).toBe(true);
  });

  it('still rejects negative prices everywhere else — only styles can go below base', () => {
    expect(parseTenantConfig({ ...belowConfig, pricing: { ...belowConfig.pricing, metalPerTooth: { ...belowConfig.pricing.metalPerTooth, yellow: -10 } } }).ok).toBe(false);
    expect(parseTenantConfig({ ...belowConfig, pricing: { ...belowConfig.pricing, base: -50 } }).ok).toBe(false);
    expect(parseTenantConfig({ ...belowConfig, pricing: { ...belowConfig.pricing, stonePerTooth: { ...belowConfig.pricing.stonePerTooth, moissanite: -75 } } }).ok).toBe(false);
  });

  it('still requires a price for every style the shop sells', () => {
    const { 'open-face': _dropped, ...rest } = belowConfig.pricing.stylePerTooth;
    expect(parseTenantConfig({ ...belowConfig, pricing: { ...belowConfig.pricing, stylePerTooth: rest } }).ok).toBe(false);
  });

  it('reads honestly in the publish diff', () => {
    const changes = describeChanges(VVSLAB_CONFIG, belowConfig);
    expect(changes.map((change) => change.text)).toContain('Open-face: $40 → -$60 per tooth');
    // The iced open-face line shows what iced teeth actually cost: by
    // default the -$60 does not reach them (MAG-225), so it reads $0.
    expect(changes.map((change) => change.text)).toContain('Iced open face: 100% of stones + $40 → 100% of stones + $0');
  });

  it('reads honestly in the publish diff when the shop opts in (MAG-225)', () => {
    const optedIn = {
      ...belowConfig,
      pricing: { ...belowConfig.pricing, icedOpenFace: { stoneShare: 100, applyBelowBase: true } },
    };
    const changes = describeChanges(VVSLAB_CONFIG, optedIn);
    expect(changes.map((change) => change.text)).toContain('Iced open face: 100% of stones + $40 → 100% of stones + -$60');
  });
});

describe('a below-base style on iced open-face teeth (MAG-225)', () => {
  // Haleem's demo numbers (Nov 25 live test, 12 iced moissanite open-face
  // teeth, 10K yellow, honeycomb, $200 fee): style +$40 -> $3,380, style
  // -$60 -> $2,180 (old behaviour), full iced -> $2,900. The demo shop
  // stores no open-face labour, so the style price was the whole finish.
  const DEMO = VVSLAB_CONFIG.pricing;
  const icedOpen = (count: number) => setOf(count, 'yellow', '10k', { type: 'iced', style: 'open-face' });

  it('keeps the +$40 case: a positive style price still falls back to iced open-face teeth', () => {
    const teeth = icedOpen(12);
    expect(line(DEMO, teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: 480 });
    expect(quote(DEMO, teeth).total).toBe(3380);
  });

  it('is plain-only by default: a -$60 style gives iced open-face teeth no discount', () => {
    const priced: TenantPricing = { ...DEMO, stylePerTooth: { ...DEMO.stylePerTooth, 'open-face': -60 } };
    const teeth = icedOpen(12);
    expect(line(priced, teeth, 'Style & finish')).toBeUndefined();
    // The same as a full iced set ($2,900): metal $1,800 + stones $900 +
    // finish $0 + fee $200. The old behaviour was $2,180.
    expect(quote(priced, teeth).total).toBe(2900);
    expect(quote(priced, setOf(12, 'yellow', '10k', { type: 'iced', style: 'solid' })).total).toBe(2900);
  });

  it('applies to iced open-face teeth when the shop opts in', () => {
    const priced: TenantPricing = {
      ...DEMO,
      stylePerTooth: { ...DEMO.stylePerTooth, 'open-face': -60 },
      icedOpenFace: { stoneShare: 100, applyBelowBase: true },
    };
    const teeth = icedOpen(12);
    expect(line(priced, teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: -720 });
    expect(quote(priced, teeth).total).toBe(2180);
  });

  it('a set labour beats the style price — it is the shop explicit iced price (trace)', () => {
    // Labour $40 + style -$60: the finish is $40, not -$60 and not $80.
    // The labour takes precedence; the style price is only the fallback
    // when no labour is stored. This is why Haleem's $40 labour "didn't
    // seem to add anything": no labour was stored on the demo shop, so the
    // $40 he saw in the admin was the style price itself.
    const priced: TenantPricing = {
      ...DEMO,
      stylePerTooth: { ...DEMO.stylePerTooth, 'open-face': -60 },
      icedOpenFace: { stoneShare: 100, perTooth: 40 },
    };
    const teeth = icedOpen(12);
    expect(line(priced, teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: 480 });
    expect(quote(priced, teeth).total).toBe(3380);
  });

  it('an explicit $0 labour is used, not the style fallback (trace)', () => {
    const priced: TenantPricing = {
      ...DEMO,
      stylePerTooth: { ...DEMO.stylePerTooth, 'open-face': -60 },
      icedOpenFace: { stoneShare: 100, perTooth: 0 },
    };
    const teeth = icedOpen(12);
    expect(line(priced, teeth, 'Style & finish')).toBeUndefined();
    expect(quote(priced, teeth).total).toBe(2900);
  });

  it('the setting is optional in the schema — absent means plain-only', () => {
    const config = { ...VVSLAB_CONFIG, pricing: { ...VVSLAB_CONFIG.pricing, icedOpenFace: { stoneShare: 100 } } };
    expect(parseTenantConfig(config).ok).toBe(true);
    const optedIn = { ...VVSLAB_CONFIG, pricing: { ...VVSLAB_CONFIG.pricing, icedOpenFace: { stoneShare: 100, applyBelowBase: true } } };
    expect(parseTenantConfig(optedIn).ok).toBe(true);
  });
});

describe('an unchecked opt-in locks the labour (MAG-225 follow-up)', () => {
  // Haleem, Dec 1: unchecked means unchecked. The labour field is greyed
  // out while the box is off, and a negative labour typed in while it is
  // off must not discount iced teeth — the number must not silently win.
  // The stored value is kept, so checking the box again restores it.
  const DEMO = VVSLAB_CONFIG.pricing;
  const icedOpen = (count: number) => setOf(count, 'yellow', '10k', { type: 'iced', style: 'open-face' });
  const labour = (perTooth: number, applyBelowBase?: true): TenantPricing => ({
    ...DEMO,
    stylePerTooth: { ...DEMO.stylePerTooth, 'open-face': -60 },
    icedOpenFace: { stoneShare: 100, perTooth, ...(applyBelowBase ? { applyBelowBase } : {}) },
  });

  it('unchecked + a negative labour: no iced discount — the stored number does not win', () => {
    const teeth = icedOpen(12);
    expect(line(labour(-30), teeth, 'Style & finish')).toBeUndefined();
    // Metal $1,800 + stones $900 + finish $0 + fee $200. Before this fix
    // the -$30 labour applied as stored: finish -$360, total $2,540.
    expect(quote(labour(-30), teeth).total).toBe(2900);
  });

  it('checked + the same negative labour: the discount applies', () => {
    const teeth = icedOpen(12);
    expect(line(labour(-30, true), teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: -360 });
    expect(quote(labour(-30, true), teeth).total).toBe(2540);
  });

  it('unchecked + a positive labour: it still applies — a charge is not a discount', () => {
    // Deliberate: the box gates below-base only, per its own label. A
    // positive labour is the shop's explicit iced price, as the earlier
    // "a set labour beats the style price" test pins.
    const teeth = icedOpen(12);
    expect(line(labour(40), teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: 480 });
    expect(quote(labour(40), teeth).total).toBe(3380);
  });

  it('unchecked + a negative labour with a positive style: the finish is the style price, not $0', () => {
    // The labour overrides the style price, so a disallowed override is
    // void and the fallback applies — the shop must not give the $40
    // finish away free (12 teeth × $40 = $480).
    const priced: TenantPricing = {
      ...DEMO,
      icedOpenFace: { stoneShare: 100, perTooth: -30 },
    };
    const teeth = icedOpen(12);
    expect(line(priced, teeth, 'Style & finish')).toEqual({ label: 'Style & finish', amount: 480 });
    expect(quote(priced, teeth).total).toBe(3380);
  });

  it('a negative iced labour parses — the clamp, not the schema, governs the quote', () => {
    // MAG-225, Opus review: icedOpenFace.perTooth is signed money, so a
    // shop that opts in can save a negative labour at all. The quote still
    // gates it behind the box (see the tests above).
    const parsed = parseTenantConfig({ ...VVSLAB_CONFIG, pricing: { ...VVSLAB_CONFIG.pricing, icedOpenFace: { stoneShare: 100, perTooth: -30, applyBelowBase: true } } });
    expect(parsed.ok).toBe(true);
  });

  it('reads honestly in the publish diff — unchecking drops the discount', () => {
    const changes = describeChanges(
      { ...VVSLAB_CONFIG, pricing: labour(-30, true) },
      { ...VVSLAB_CONFIG, pricing: labour(-30) },
    );
    expect(changes.map((change) => change.text)).toContain('Iced open face: 100% of stones + -$30 → 100% of stones + $0');
  });
});

describe('patchIcedOpenFace — the editor helper (MAG-225, Opus review)', () => {
  // The F2 fix: a labour edit in the admin used to rebuild the iced
  // open-face object without applyBelowBase, silently dropping the opt-in.
  // Every editor write now goes through this helper, so a patch keeps every
  // field it does not touch.
  const optedIn = { stoneShare: 100, applyBelowBase: true } as const;

  it('a labour edit keeps the opt-in', () => {
    expect(patchIcedOpenFace(optedIn, { perTooth: 40 })).toEqual({ stoneShare: 100, perTooth: 40, applyBelowBase: true });
  });

  it('clearing the labour (0) keeps the opt-in', () => {
    expect(patchIcedOpenFace(optedIn, { perTooth: 0 })).toEqual({ stoneShare: 100, perTooth: 0, applyBelowBase: true });
  });

  it('unchecking drops the opt-in while keeping perTooth and stoneShare', () => {
    const result = patchIcedOpenFace({ ...optedIn, perTooth: 40 }, { applyBelowBase: undefined });
    expect(result).toEqual({ stoneShare: 100, perTooth: 40 });
    expect(result.applyBelowBase).toBeUndefined();
  });

  it('defaults the stone share to 100 when nothing is stored yet', () => {
    expect(patchIcedOpenFace(undefined, { perTooth: 40 })).toEqual({ stoneShare: 100, perTooth: 40 });
  });
});
