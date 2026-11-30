import { describe, expect, it } from 'vitest';
import { fromSpec, fromSnapshot, price, toSnapshot, toSpec } from '../model';
import { priceBreakdown, priceHints, volumeHints } from '../../../lib/pricing';
import { randomizeDesign, seededRng } from '../../../lib/randomize';
import { DEFAULT_SET, type KaratId, type MetalId, type RenderSpec, type RenderTooth, type SetOptions, type ToothDesign } from '../../../lib/renderSpec';
import { parseTenantConfig, type TenantConfig } from '../../../lib/tenant/schema';
import { buildTenant, type Tenant } from '../../../lib/tenant/tenant';
import { VVSLAB_CONFIG } from '../../../lib/tenant/vvslab';

// Builder parity (MAG-210 merge): the same shop configs priced through BOTH
// builder paths — the old Configurator engine path (priceBreakdown on a
// RenderSpec) and the new CreatorApp engine path (creator/model price() on a
// Design built from that spec) — must give identical totals.
//
// Luckey the Jeweler's table is the live source of truth (Engine, verified
// Nov 30): per tooth silver/plated $80, 10K $115, 14K $180, 18K $220; set
// prices 6/6–12/12 per the table below; white/rose colour $40; open face,
// diamond dust, engraving and opal are styles; starburst $25, pineapple $25,
// princess $20, nugget $35, enamel fill $30 and 3D $30 are named extras;
// permanent look $100 an order; $50 appointment fee on top. (The named menu
// here follows the Nov 30 table, not setPrices.test.ts's older extra prices.)
// The demo shop (vvslab) carries the same shapes with its own prices, plus
// diamond grades + PVD enabled, so those paths stay priced on both builders.

const LUCKEY_CONFIG: TenantConfig = {
  ...VVSLAB_CONFIG,
  brand: { ...VVSLAB_CONFIG.brand, name: 'Luckey the Jeweler', instagram: 'luckeythejeweler' },
  catalog: {
    metals: ['yellow', 'white', 'rose', 'silver'],
    karats: ['10k', '14k', '18k'],
    types: ['plain', 'iced', 'photo'],
    styles: ['solid', 'open-face', 'diamond-cut', 'diamond-dust', 'engraving', 'opals'],
    settings: ['honeycomb', 'mosaic', 'prong'],
    stones: ['moissanite', 'lab', 'natural'],
    cuts: ['deep', 'permanent'],
    molds: ['kit', 'own'],
    fangs: true,
    inscription: { enabled: true, styles: ['cut', 'iced', 'engraved'] },
    vision: true,
    extras: ['starburst', 'pineapple', 'princess', 'nugget', 'enamel-fill', '3d'],
    grades: ['grown-vvs', 'natural-si-vs', 'natural-vs1'],
    pvd: true,
  },
  pricing: {
    ...VVSLAB_CONFIG.pricing,
    base: 50,
    baseLabel: 'Appointment fee',
    metalPerTooth: { yellow: 100, white: 100, rose: 100, silver: 80, platinum: 320 },
    karatMultiplier: { '10k': 1.15, '14k': 1.8, '18k': 2.2, '22k': 2.3 },
    stylePerTooth: { solid: 0, 'open-face': 15, 'diamond-cut': 20, 'diamond-dust': 20, engraving: 30, opals: 60 },
    stonePerTooth: { moissanite: 100, lab: 250, natural: 400 },
    settingPerTooth: { honeycomb: 0, mosaic: 25, prong: 0 },
    cuts: { deep: { amount: 0, per: 'tooth' }, permanent: { amount: 100, per: 'order' } },
    setPrices: [
      { size: 12, prices: { silver: 400, '10k': 1250, '14k': 1800, '18k': 2640 } },
      { size: 16, prices: { silver: 500, '10k': 1650, '14k': 2400, '18k': 3520 } },
      { size: 20, prices: { silver: 700, '10k': 2050, '14k': 3000, '18k': 4400 } },
      { size: 24, prices: { silver: 900, '10k': 2450, '14k': 3600, '18k': 5280 } },
    ],
    colourSurcharge: { white: 40, rose: 40 },
    extraPerTooth: { starburst: 25, pineapple: 25, princess: 20, nugget: 35, 'enamel-fill': 30, '3d': 30 },
    gradePerTooth: { 'grown-vvs': 250, 'natural-si-vs': 450, 'natural-vs1': 650 },
  },
};

// The demo shop, with the diamond-grade tiers (MAG-215 prices) and the PVD
// coat (MAG-214, free) switched on, so the demo keeps both pricing paths.
const DEMO_CONFIG: TenantConfig = {
  ...VVSLAB_CONFIG,
  catalog: { ...VVSLAB_CONFIG.catalog, grades: ['grown-vvs', 'natural-si-vs', 'natural-vs1'], pvd: true },
  pricing: { ...VVSLAB_CONFIG.pricing, gradePerTooth: { 'grown-vvs': 250, 'natural-si-vs': 450, 'natural-vs1': 650 } },
};

const luckey = buildTenant('luckey-the-jeweler', LUCKEY_CONFIG);
const demo = buildTenant('vvslab', DEMO_CONFIG, true);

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
// Six top teeth, centred (5–10, the upper canines included).
const topSix = (metal: MetalId, karat: KaratId, extra: Partial<ToothDesign> = {}): RenderTooth[] =>
  Array.from({ length: 6 }, (_, i) => ({ ...tooth(metal, karat, extra), index: 5 + i }));

const spec = (teeth: RenderTooth[], set: Partial<SetOptions> = {}): RenderSpec => ({ ...DEFAULT_SET, mold: 'kit', ...set, teeth });

// The old builder's path: priceBreakdown on the spec, as Configurator does.
const oldPath = (shop: Tenant, s: RenderSpec) =>
  priceBreakdown(shop.config.pricing, s.teeth, s, shop.config.catalog.addOns ?? []);
// The new builder's path: the spec into a creator Design, then model price().
const newPath = (shop: Tenant, s: RenderSpec) => price(shop, fromSpec(shop, s));

const checkParity = (shop: Tenant, s: RenderSpec, expected?: number) => {
  const oldTotal = oldPath(shop, s).total;
  const newTotal = newPath(shop, s).total;
  expect(newTotal).toBe(oldTotal);
  if (expected !== undefined) {
    expect(oldTotal).toBe(expected);
    expect(newTotal).toBe(expected);
  }
  // The round trip must not drop anything the price depends on.
  expect(toSpec(fromSpec(shop, s))).toEqual(s);
};

describe('builder parity (MAG-210 merge)', () => {
  it('both shop configs validate', () => {
    expect(parseTenantConfig(LUCKEY_CONFIG).ok).toBe(true);
    expect(parseTenantConfig(DEMO_CONFIG).ok).toBe(true);
  });

  // Luckey's three parity targets: the redesign gave $1,430 / $2,210 /
  // $1,220 (set price ignored; colour surcharge dropped).
  it("Luckey 12 teeth yellow 10K is $1,300 on both builders", () => {
    checkParity(luckey, spec(setOf(12, 'yellow', '10k')), 1300);
  });
  it("Luckey 12 teeth 14K is $1,850 on both builders", () => {
    checkParity(luckey, spec(setOf(12, 'yellow', '14k')), 1850);
  });
  it("Luckey 6 teeth white 14K open face is $1,460 on both builders", () => {
    checkParity(luckey, spec(topSix('white', '14k', { style: 'open-face' })), 1460);
  });

  it("Luckey 8/8 yellow 18K is $3,570 on both builders", () => {
    checkParity(luckey, spec(setOf(16, 'yellow', '18k')), 3570);
  });
  it("Luckey 10/10 yellow 14K with the permanent look is $3,150 on both builders", () => {
    checkParity(luckey, spec(setOf(20, 'yellow', '14k'), { cut: 'permanent' }), 3150);
  });
  it('Luckey named extras price the same on both builders', () => {
    // 6 × $115 metal + 6 × ($25 starburst + $35 nugget) + $50 fee.
    checkParity(luckey, spec(topSix('yellow', '10k', { extras: ['starburst', 'nugget'] })), 1100);
  });
  it('Luckey iced teeth keep the set price, stones and diamond grade on both builders', () => {
    // 6/6 set $1,250 + 12 × $250 lab stones + 12 × $250 grown-VVS grade + $50 fee.
    checkParity(luckey, spec(setOf(12, 'yellow', '10k', { type: 'iced', stone: 'lab', grade: 'grown-vvs' })), 7300);
  });
  it('Luckey rose gold takes the colour surcharge on both builders', () => {
    // 6 × $115 metal + 6 × $40 rose colour + $50 fee (no set price under 12 teeth).
    checkParity(luckey, spec(topSix('rose', '10k')), 980);
  });

  it('demo iced teeth with a Natural VS1 grade price the same on both builders', () => {
    // 6 × ($210 metal 14K + $320 natural + $650 VS1) + $200 fee.
    checkParity(demo, spec(topSix('yellow', '14k', { type: 'iced', stone: 'natural', grade: 'natural-vs1' })), 7280);
  });
  it('demo PVD coat is free and survives the round trip on both builders', () => {
    const s = spec(topSix('yellow', '10k', { pvd: 'pink' }));
    checkParity(demo, s, 1100);
    expect(toSpec(fromSpec(demo, s))!.teeth[0].pvd).toBe('pink');
  });
  it('demo charms are quoted, not charged, on both builders', () => {
    const s = spec(topSix('yellow', '10k'), { charms: [{ id: 'crest', tooth: 7 }] });
    checkParity(demo, s, 1100);
    expect(newPath(demo, s).quoted).toEqual(['Crest charm']);
    expect(oldPath(demo, s).quoted).toEqual(['Crest charm']);
  });
  it('demo fangs price the same on both builders', () => {
    checkParity(demo, spec(topSix('yellow', '10k'), { fangs: true }), 1250);
  });
  it('demo letters price the same on both builders', () => {
    // 6 × $150 metal + 2 × $50 engraved letters + $200 fee.
    const s = spec(topSix('yellow', '10k'), { inscriptions: [{ text: 'HB', style: 'engraved', font: 'block', enamel: null, teeth: [7, 8] }] });
    checkParity(demo, s, 1200);
  });

  it('a below-base style prices as an open discount on both builders (MAG-219)', () => {
    // Open-face at −$60/tooth against Solid at $0: the saving is in the total,
    // and the hint names it as a saving, not as a charge.
    const belowBase: TenantConfig = {
      ...DEMO_CONFIG,
      pricing: { ...DEMO_CONFIG.pricing, stylePerTooth: { ...DEMO_CONFIG.pricing.stylePerTooth, 'open-face': -60 } },
    };
    expect(parseTenantConfig(belowBase).ok).toBe(true);
    expect(priceHints(belowBase.pricing).style('open-face')).toBe('-$60 / tooth');
    // 6 × $150 metal + 6 × (−$60) open-face + $200 fee.
    checkParity(buildTenant('vvslab', belowBase, true), spec(topSix('yellow', '10k', { style: 'open-face' })), 740);
  });

  it('a seeded roll in budget prices the same as the rolled set (MAG-217)', () => {
    const keep = toSnapshot(fromSpec(luckey, spec([])));
    const result = randomizeDesign(luckey, 1500, keep, seededRng(7));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.total).toBeLessThanOrEqual(1500);
    const rolled = fromSnapshot(luckey, result.snapshot);
    expect(price(luckey, rolled).total).toBe(result.total);
    // The rolled set round-trips through the spec, so the price is real.
    expect(toSpec(rolled)).toEqual(toSpec(fromSpec(luckey, toSpec(rolled)!)));
  });

  it('volume hints name the next set-price tier on Luckey (MAG-216)', () => {
    // 6 teeth of 10K at $115: 6 more teeth reach the 12-teeth set at $1,250
    // ($104.17/tooth), saving $11/tooth — $66 on the jump, over the $20 bar.
    const hints = volumeHints(LUCKEY_CONFIG.pricing, setOf(6, 'yellow', '10k'));
    expect(hints).toEqual([{ key: '10k', label: '10K', more: 6, saving: 11 }]);
    // A full 12-teeth set is already at the tier: no hint.
    expect(volumeHints(LUCKEY_CONFIG.pricing, setOf(12, 'yellow', '10k'))).toEqual([]);
  });

  it('PVD + named extras + a diamond grade round-trip together (MAG-210)', () => {
    // Six plain top teeth with a pink coat and two decorations, six iced
    // bottom teeth with lab stones and a grown-VVS grade. The 12 teeth take
    // the 12-teeth set price ($1,250 covers the metal for all of them).
    const mixed: RenderTooth[] = [
      ...topSix('yellow', '10k', { pvd: 'pink', extras: ['starburst', 'nugget'] }),
      ...Array.from({ length: 6 }, (_, i) => ({ ...tooth('yellow', '10k', { type: 'iced', stone: 'lab', grade: 'grown-vvs' }), index: 16 + i })),
    ];
    // $1,250 set + 6 × ($25 + $35) extras + 6 × $250 lab + 6 × $250 grade + $50 fee.
    checkParity(luckey, spec(mixed), 4660);
  });
});
