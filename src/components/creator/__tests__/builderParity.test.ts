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
// MAG-208 (Dec 2, 2026): the four shop configs below are the live published
// configs, fetched Dec 2 from https://vvslab.magpollo.com/api/tenant/<slug>
// (Luckey v5, Frost v4, Slum Goddess v3, Nate&Co v2). Each config's PRICING
// is verbatim live; the catalogs stay enriched where the spec needs an
// option the live shop doesn't list (noted per shop) — none of those extras
// moves any total in this file. Expected totals are the parity report's
// pinned values (~/workspace/redesign-sync/full-test/parity/PARITY-REPORT-V2.md
// + PINNED-INPUTS.md), except Slum Goddess: its live config moved v1 → v3
// since the report, adding a $150 mold-kit charge, so S1/S2 are $150 above
// the report's $1,408/$1,584 (the 16×$88 / 18×$88 metal math is unchanged).
// Scope, per the report: 7 of the 9 parity totals rest on config arithmetic,
// not live-site runs — L1 ($1,300) and N1 ($1,260) are the two live-observed
// ones. N3 ($456) is not a pass: both builders agree at $456, $6 over Nate's
// stated $37.50/tooth, a shared-engine per-tooth rounding issue (MAG-208 §4).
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
  // Live v5 pricing, verbatim — NOT inherited from VVSLAB_CONFIG (which now
  // carries Frost's prices, MAG-234): live Luckey has no icedPerTooth table,
  // no fangsPer, no mold prices and no set-price-free display; its inscription
  // is {cut 20, iced 150, engraved 30} and its mosaic setting is $0.
  // Three items below are additions, not live v5: `cuts` (live has no
  // pricing.cuts — deep $0/tooth, permanent $100/order), `gradePerTooth`
  // ($250/$450/$650 — demo MAG-215 prices; Luckey sells no grades live),
  // and `baseLabel: 'Appointment fee'` (absent in live v5).
  // Catalog above stays enriched (fangs, grades, photo, iced inscriptions,
  // kit/own molds, 'Appointment fee' label): live has fangs false, no grades,
  // no photo type, inscription [cut, engraved] and molds [store] only.
  pricing: {
    currency: 'USD',
    source: 'custom',
    display: 'exact',
    base: 50,
    baseLabel: 'Appointment fee',
    metalPerTooth: { yellow: 100, white: 100, rose: 100, silver: 80, platinum: 320 },
    karatMultiplier: { '10k': 1.15, '14k': 1.8, '18k': 2.2, '22k': 2.3 },
    stylePerTooth: { solid: 0, 'open-face': 15, 'diamond-cut': 20, 'diamond-dust': 20, engraving: 30, opals: 60 },
    stonePerTooth: { moissanite: 100, lab: 250, natural: 400 },
    settingPerTooth: { honeycomb: 0, mosaic: 0, prong: 0 },
    extras: { fangs: 150, permanent: 100, photo: 250 },
    inscription: { cut: 20, iced: 150, engraved: 30 },
    minimumOrder: 0,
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

// Mr Frost Jewelry & Co., live v4 pricing verbatim (fetched Dec 2). The most
// expensive live shop (MAG-234): $200 base, $150/tooth metal, deep cut
// $250/order, mold kit $200/order, mosaic $1,950/tooth (unconfirmed with
// Frost — see parity report F4), natural stones $950/tooth. Catalog is live
// verbatim, including the $150 "Rush order 2 weeks" add-on (never set in
// these specs, so it prices nothing here). Display 'from': the $1,550 F1
// total bakes in the default deep cut + mold kit.
const FROST_CONFIG: TenantConfig = {
  ...VVSLAB_CONFIG,
  brand: { ...VVSLAB_CONFIG.brand, name: 'Mr frost jewelry & Co.', instagram: 'frostjewelryco' },
  catalog: {
    metals: ['yellow', 'white', 'rose', 'silver', 'platinum'],
    karats: ['10k', '14k', '18k'],
    types: ['plain', 'iced', 'photo'],
    styles: ['solid', 'open-face', 'diamond-cut', 'diamond-dust', 'engraving', 'opals'],
    settings: ['honeycomb', 'mosaic', 'prong'],
    stones: ['moissanite', 'lab', 'natural'],
    cuts: ['deep', 'permanent'],
    molds: ['kit', 'own', 'store'],
    fangs: true,
    inscription: { enabled: true, styles: ['cut', 'iced', 'engraved'] },
    vision: true,
    addOns: [{ id: 'addon-mwc53pon', label: 'Rush order 2 weeks', per: 'order', price: 150 }],
  },
  pricing: {
    currency: 'USD',
    source: 'custom',
    display: 'from',
    base: 200,
    metalPerTooth: { yellow: 150, white: 150, rose: 150, silver: 85, platinum: 315 },
    karatMultiplier: { '10k': 1, '14k': 1.4, '18k': 1.85, '22k': 2.3 },
    stylePerTooth: { solid: 0, 'open-face': 80, 'diamond-cut': 40, 'diamond-dust': 120, engraving: 45, opals: 150 },
    stonePerTooth: { moissanite: 0, lab: 160, natural: 950 },
    settingPerTooth: { honeycomb: 0, mosaic: 1950, prong: 0 },
    extras: { fangs: 220, permanent: 180, photo: 450 },
    icedPerTooth: {
      lab: { '10k': 310, '14k': 370, '18k': 438, silver: 245, platinum: 475 },
      natural: { '10k': 1100, '14k': 1160, '18k': 1228, silver: 1035, platinum: 1265 },
      moissanite: { '10k': 150, '14k': 210, '18k': 278, silver: 85, platinum: 315 },
    },
    fangsPer: 'fang',
    inscription: { cut: 175, iced: 150, engraved: 150 },
    minimumOrder: 0,
    molds: { kit: 200, own: 200 },
    cuts: { deep: { amount: 250, per: 'order' }, permanent: { amount: 180, per: 'order' } },
  },
};

// Slum Goddess Grillz, live v3 pricing verbatim (fetched Dec 2 — v1 in the
// Dec 1 parity report, v3 now: style prices moved and a $150 mold-kit charge
// was added, so S1/S2 sit $150 above the report). Catalog is live verbatim:
// plain type only, deep cut only, yellow/silver metals, 10K/14K karats.
const SLUM_CONFIG: TenantConfig = {
  ...VVSLAB_CONFIG,
  brand: { ...VVSLAB_CONFIG.brand, name: 'SLUM GODDESS Grillz', instagram: 'SLUMGODDESSgrillz' },
  catalog: {
    metals: ['yellow', 'silver'],
    karats: ['10k', '14k'],
    types: ['plain'],
    styles: ['solid', 'open-face', 'diamond-dust', 'engraving', 'opals'],
    settings: ['honeycomb', 'mosaic', 'prong'],
    stones: ['moissanite', 'lab', 'natural'],
    cuts: ['deep'],
    molds: ['kit', 'own'],
    fangs: true,
    inscription: { enabled: false, styles: ['cut', 'iced', 'engraved'] },
    vision: true,
  },
  pricing: {
    currency: 'USD',
    source: 'custom',
    display: 'exact',
    base: 0,
    metalPerTooth: { yellow: 88, white: 150, rose: 150, silver: 88, platinum: 320 },
    karatMultiplier: { '10k': 1, '14k': 1.125, '18k': 1.85, '22k': 2.3 },
    stylePerTooth: { solid: 0, 'open-face': 44, 'diamond-cut': 35, 'diamond-dust': 33, engraving: 44, opals: 56 },
    stonePerTooth: { moissanite: 75, lab: 160, natural: 320 },
    settingPerTooth: { honeycomb: 0, mosaic: 25, prong: 0 },
    extras: { fangs: 150, permanent: 100, photo: 250 },
    inscription: { cut: 75, iced: 150, engraved: 50 },
    minimumOrder: 0,
    molds: { kit: 150 },
  },
};

// Nate&Co Gulf Coast, live v2 pricing verbatim (fetched Dec 2). Catalog is
// live verbatim: plain/iced types but solid style only, honeycomb only,
// moissanite only, deep cut only, no fangs, no inscriptions, molds own/store
// (no kit — the Nate specs below use mold 'own', which prices $0 here since
// Nate sets no mold prices).
const NATE_CONFIG: TenantConfig = {
  ...VVSLAB_CONFIG,
  brand: { ...VVSLAB_CONFIG.brand, name: 'Nate&Co Gulf Coast', instagram: 'justmotionjewelry' },
  catalog: {
    metals: ['yellow', 'silver'],
    karats: ['10k', '14k', '18k'],
    types: ['plain', 'iced'],
    styles: ['solid'],
    settings: ['honeycomb'],
    stones: ['moissanite'],
    cuts: ['deep'],
    molds: ['own', 'store'],
    fangs: false,
    inscription: { enabled: false, styles: ['cut', 'iced', 'engraved'] },
    vision: true,
  },
  pricing: {
    currency: 'USD',
    source: 'custom',
    display: 'exact',
    base: 0,
    metalPerTooth: { yellow: 105, white: 150, rose: 150, silver: 37.5, platinum: 320 },
    karatMultiplier: { '10k': 1, '14k': 1.2667, '18k': 2.1429, '22k': 2.3 },
    stylePerTooth: { solid: 0, 'open-face': 40, 'diamond-cut': 35, 'diamond-dust': 30, engraving: 45, opals: 90 },
    stonePerTooth: { moissanite: 67, lab: 160, natural: 320 },
    settingPerTooth: { honeycomb: 0, mosaic: 25, prong: 0 },
    extras: { fangs: 150, permanent: 100, photo: 250 },
    inscription: { cut: 75, iced: 150, engraved: 50 },
    minimumOrder: 0,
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
const frost = buildTenant('mr-frost-jewelry-and-co', FROST_CONFIG);
const slum = buildTenant('slum-goddess-grillz', SLUM_CONFIG);
const nate = buildTenant('nate-co-gulf-coast', NATE_CONFIG);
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
  // MAG-208 (d): the breakdown lines are identical too, not just the total —
  // both builders render priceBreakdown().lines (v1 Configurator, v2 YourGrill).
  expect(newPath(shop, s).lines).toEqual(oldPath(shop, s).lines);
  // The round trip must not drop anything the price depends on.
  expect(toSpec(fromSpec(shop, s))).toEqual(s);
};

describe('builder parity (MAG-210 merge)', () => {
  it('all shop configs validate', () => {
    expect(parseTenantConfig(LUCKEY_CONFIG).ok).toBe(true);
    expect(parseTenantConfig(FROST_CONFIG).ok).toBe(true);
    expect(parseTenantConfig(SLUM_CONFIG).ok).toBe(true);
    expect(parseTenantConfig(NATE_CONFIG).ok).toBe(true);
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
  it('Luckey 12 teeth iced moissanite is $2,500 on both builders (Luckey set price beats Frost by $50)', () => {
    // Luckey beats Frost on set-size iced-moissanite builds (12/16/20/24
    // teeth) and some iced-lab sets; this is the 12-tooth instance: set
    // $1,250 + 12 × $100 stones + $50 fee = $2,500 vs Frost's all-in
    // table $2,450 (see Frost below).
    checkParity(luckey, spec(setOf(12, 'yellow', '10k', { type: 'iced' })), 2500);
  });

  // Frost (MAG-208): F1's $1,550 is default-contingent — base $200 + 6 × $150
  // metal + deep cut $250/order + mold kit $200/order — and the v2 UI shows
  // "From $1,550" (display 'from'). The v1 side here is dev-server + config
  // arithmetic, not a live-site walk (still open); the total itself is the
  // live v4 config through the shared engine.
  it('Frost 6 top yellow 10K is $1,550 on both builders', () => {
    checkParity(frost, spec(topSix('yellow', '10k')), 1550);
  });
  it('Frost 6 top yellow 10K with in-store fitting is $1,350 on both builders', () => {
    // Same build, fitting switched to in-store ($0): the "From" total falls $200.
    checkParity(frost, spec(topSix('yellow', '10k'), { mold: 'store' }), 1350);
  });
  it('Frost 12 teeth yellow 10K is $2,450 on both builders', () => {
    checkParity(frost, spec(setOf(12, 'yellow', '10k')), 2450);
  });
  it('Frost 12 teeth yellow 14K is $3,170 on both builders', () => {
    // 12 × $210 metal (150 × 1.4) + $200 fee + $250 deep cut + $200 mold kit.
    checkParity(frost, spec(setOf(12, 'yellow', '14k')), 3170);
  });
  it('Frost 12 teeth silver is $1,670 on both builders', () => {
    // 12 × $85 + $200 fee + $250 deep cut + $200 mold kit.
    checkParity(frost, spec(setOf(12, 'silver', '10k')), 1670);
  });
  it('Frost 6 top white 14K open-face is $2,390 on both builders', () => {
    // 6 × ($210 metal + $80 open-face) + $200 fee + $250 deep cut + $200 mold kit.
    checkParity(frost, spec(topSix('white', '14k', { style: 'open-face' })), 2390);
  });
  it('Frost 12 teeth iced moissanite is $2,450 on both builders', () => {
    // All-in table: 12 × $150 + $200 fee + $250 deep cut + $200 mold kit.
    // $50 under Luckey's set-price + stone stack on the same build (above).
    checkParity(frost, spec(setOf(12, 'yellow', '10k', { type: 'iced' })), 2450);
  });

  // Slum Goddess (MAG-208): live v3, not the parity report's v1 — the $150
  // mold-kit charge is new, so S1/S2 sit $150 above the report's $1,408/$1,584.
  it('Slum Goddess 16 teeth yellow 10K is $1,558 on both builders', () => {
    // 16 × $88 + $150 mold kit (base $0).
    checkParity(slum, spec(setOf(16, 'yellow', '10k')), 1558);
  });
  it('Slum Goddess 18 teeth mixed yellow/silver is $1,734 on both builders', () => {
    // 18 × $88 + $150 mold kit. The split is total-insensitive (both $88),
    // as the parity report notes — the total cannot corroborate the split.
    const mixed: RenderTooth[] = [
      ...Array.from({ length: 9 }, (_, i) => ({ ...tooth('yellow', '10k'), index: 5 + i })),
      ...Array.from({ length: 9 }, (_, i) => ({ ...tooth('silver', '10k'), index: 21 + i })),
    ];
    checkParity(slum, spec(mixed), 1734);
  });

  // Nate&Co (MAG-208): N1 is live-observed; N2 is config arithmetic; N3 is
  // "both builders agree", not a pass — $456 is $6 over Nate's stated price.
  it('Nate 12 teeth yellow 10K is $1,260 on both builders', () => {
    checkParity(nate, spec(setOf(12, 'yellow', '10k'), { mold: 'own' }), 1260);
  });
  it('Nate 12 teeth yellow 14K is $1,596 on both builders', () => {
    // 12 × round(105 × 1.2667) = 12 × $133.
    checkParity(nate, spec(setOf(12, 'yellow', '14k'), { mold: 'own' }), 1596);
  });
  it('Nate 12 teeth silver is $456 on both builders', () => {
    // 12 × round($37.50) = 12 × $38: the shared engine rounds per tooth, so
    // both builders overcharge Nate's stated $450 by $6. Agree, not a pass.
    checkParity(nate, spec(setOf(12, 'silver', '10k'), { mold: 'own' }), 456);
  });

  it('demo iced teeth with a Natural VS1 grade price the same on both builders', () => {
    // 6 × ($1,160 all-in natural 14K + $650 VS1) + $200 fee + $200 mold kit + $250 deep cut.
    // (Demo prices are Frost's now, MAG-234 — the old $7,280 used $320 natural stones.)
    checkParity(demo, spec(topSix('yellow', '14k', { type: 'iced', stone: 'natural', grade: 'natural-vs1' })), 11510);
  });
  it('demo PVD coat is free and survives the round trip on both builders', () => {
    // 6 × $150 metal + $200 fee + $200 mold kit + $250 deep cut.
    const s = spec(topSix('yellow', '10k', { pvd: 'pink' }));
    checkParity(demo, s, 1550);
    expect(toSpec(fromSpec(demo, s))!.teeth[0].pvd).toBe('pink');
  });
  it('demo charms are quoted, not charged, on both builders', () => {
    // 6 × $150 metal + $200 fee + $200 mold kit + $250 deep cut.
    const s = spec(topSix('yellow', '10k'), { charms: [{ id: 'crest', tooth: 7 }] });
    checkParity(demo, s, 1550);
    expect(newPath(demo, s).quoted).toEqual(['Crest charm']);
    expect(oldPath(demo, s).quoted).toEqual(['Crest charm']);
  });
  it('demo fangs price the same on both builders', () => {
    // 6 × $150 metal + $200 fee + $200 mold kit + $250 deep cut + 2 × $220 per
    // fang (MAG-234: Frost prices fangs per fang; the old $1,250 was a $150
    // flat set price and no cut/mold charges).
    checkParity(demo, spec(topSix('yellow', '10k'), { fangs: true }), 1990);
  });
  it('demo letters price the same on both builders', () => {
    // 6 × $150 metal + 2 × $150 engraved letters + $200 fee + $200 mold kit + $250 deep cut.
    const s = spec(topSix('yellow', '10k'), { inscriptions: [{ text: 'HB', style: 'engraved', font: 'block', enamel: null, teeth: [7, 8] }] });
    checkParity(demo, s, 1850);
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
    // 6 × $150 metal + 6 × (−$60) open-face + $200 fee + $200 mold kit + $250 deep cut.
    checkParity(buildTenant('vvslab', belowBase, true), spec(topSix('yellow', '10k', { style: 'open-face' })), 1190);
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
